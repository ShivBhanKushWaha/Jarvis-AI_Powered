import { readdir } from 'fs/promises'
import { basename, join } from 'path'
import { bestMatch } from '../nlu/similar'

export interface Found {
  path: string
  name: string
  folder: boolean
  depth: number
}

const SKIP =
  /^(node_modules|dist|out|build|target|vendor|venv|__pycache__|Pods|AppData|Library|\$RECYCLE\.BIN|System Volume Information)$|^\./i
const MAX_DEPTH = 4
const MAX_ITEMS = 40_000
const TTL = 5 * 60_000
let cache: { key: string; at: number; list: Promise<Found[]> } | null = null

const scan = async (roots: string[]): Promise<Found[]> => {
  const found: Found[] = []
  let level = roots.map((path) => ({ path, depth: 0 }))
  for (const r of roots) found.push({ path: r, name: basename(r), folder: true, depth: 0 })
  while (level.length && found.length < MAX_ITEMS) {
    const next: typeof level = []
    // A few folders at a time keeps the disk and the event loop free.
    for (let i = 0; i < level.length && found.length < MAX_ITEMS; i += 24)
      await Promise.all(
        level.slice(i, i + 24).map(async (dir) => {
          for (const e of await readdir(dir.path, { withFileTypes: true }).catch(() => [])) {
            if (SKIP.test(e.name)) continue
            const path = join(dir.path, e.name)
            const folder = e.isDirectory()
            if (!folder && !e.isFile()) continue
            found.push({ path, name: e.name, folder, depth: dir.depth + 1 })
            if (folder && dir.depth + 1 < MAX_DEPTH) next.push({ path, depth: dir.depth + 1 })
          }
        })
      )
    level = next
  }
  return found
}

export const findPath = async (
  said: string,
  kind: 'any' | 'folder' | 'file',
  roots: string[]
): Promise<Found | null> => {
  const key = roots.join('|')
  if (!cache || cache.key !== key || Date.now() - cache.at > TTL)
    cache = { key, at: Date.now(), list: scan(roots) }
  const list = (await cache.list)
    .filter((f) => kind === 'any' || f.folder === (kind === 'folder'))
    .sort((a, b) => a.depth - b.depth || Number(b.folder) - Number(a.folder))
  // Files are named without their ending: "readme" for readme.md.
  return bestMatch(said, list, (f) => (f.folder ? f.name : f.name.replace(/\.[^.]+$/, '')), 0.78)
}
