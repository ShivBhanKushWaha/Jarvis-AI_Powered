/**
 * Puts the offline models into resources/models (they are too big for git):
 *   en.tar.gz    Vosk small Indian English   (Apache 2.0)
 *   hi.tar.gz    Vosk small Hindi            (Apache 2.0)
 *   speaker.onnx 3D-Speaker CAM++ voice id   (Apache 2.0)
 * Runs before dev and build; does nothing when the files are already there.
 * Every download is checked against a fixed SHA-256. No extra packages: works the same on
 * Windows, macOS and Linux. JARVIS_MODEL_CACHE=<folder> uses files already on the disk.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, inflateRawSync } from 'node:zlib'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'models')

const MODELS = [
  {
    file: 'en.tar.gz',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip',
    sha256: '20663dcac4d5cb783a579c54d98339344a688e4ec6e1b4a4b059fd1235454cc7'
  },
  {
    file: 'hi.tar.gz',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip',
    sha256: '7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48'
  },
  {
    file: 'speaker.onnx',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    sha256: '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5'
  }
]

/** Reads a zip: [{ name, data }] for every file in it. */
const unzip = (buf) => {
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip file')
  const files = []
  let at = buf.readUInt32LE(end + 16)
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(at + 10)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen)
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
    if (name.endsWith('/')) continue
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + size)
    files.push({ name, data: method === 0 ? raw : inflateRawSync(raw) })
  }
  return files
}

const tarHeader = (name, size, type) => {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100)
  h.write(type === '5' ? '0000755\0' : '0000644\0', 100)
  h.write('0000000\0', 108)
  h.write('0000000\0', 116)
  h.write(size.toString(8).padStart(11, '0') + '\0', 124)
  h.write('00000000000\0', 136)
  h.write('        ', 148)
  h.write(type, 156)
  h.write('ustar\x0000', 257)
  const sum = h.reduce((a, b) => a + b, 0)
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
  return h
}

/** The speech engine wants a .tar.gz with one folder in it, called "model". */
const toTarGz = (files) => {
  const parts = []
  const dirs = new Set()
  for (const f of files) {
    const path = ['model', ...f.name.split('/').slice(1)].join('/')
    const steps = path.split('/').slice(0, -1)
    steps.forEach((_, i) => {
      const dir = steps.slice(0, i + 1).join('/') + '/'
      if (!dirs.has(dir)) parts.push(tarHeader(dir, 0, '5'))
      dirs.add(dir)
    })
    parts.push(tarHeader(path, f.data.length, '0'), f.data)
    parts.push(Buffer.alloc((512 - (f.data.length % 512)) % 512))
  }
  parts.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(parts))
}

const download = async (url) => {
  const cached =
    process.env.JARVIS_MODEL_CACHE && join(process.env.JARVIS_MODEL_CACHE, basename(url))
  if (cached && existsSync(cached)) return readFileSync(cached)
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e.message}`, { cause: e })
    }
  }
}

const prepare = async (m) => {
  const target = join(OUT, m.file)
  if (existsSync(target)) return
  console.log(`Fetching ${basename(m.url)}`)
  const data = await download(m.url)
  const sum = createHash('sha256').update(data).digest('hex')
  if (sum !== m.sha256) throw new Error(`${m.file}: checksum is ${sum}, expected ${m.sha256}`)
  writeFileSync(`${target}.part`, m.file.endsWith('.tar.gz') ? toTarGz(unzip(data)) : data)
  renameSync(`${target}.part`, target)
}

mkdirSync(OUT, { recursive: true })
await Promise.all(MODELS.map(prepare))
