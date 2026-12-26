import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { app } from 'electron'
import { existsSync } from 'fs'
import { readdir, readFile, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import type { TicketRef } from './nlu/parse'
import { MAIN } from './nlu/projects'
import { similar } from './nlu/similar'
import { isMac, isWindows } from './run'
import { loadSettings } from './settings'

/** Jarvis talks to the installed Tikora app over MCP. No AI and no key are involved. */
export interface Ticket {
  key: string
  title: string
  status: string
  priority: string
  type: string
  project: string
  /** VELOCITYX, JIRA_CLOUD, ... */
  system?: string
  /** YYYY-MM-DD */
  due: string | null
  updated: string
}

export const tikoraCommand = async (): Promise<{ command: string; args: string[] }> => {
  const own = (await loadSettings()).tikoraPath.trim()
  if (own && existsSync(own)) {
    const at = isMac && own.endsWith('.app') ? join(own, 'Contents', 'MacOS', 'Tikora') : own
    if ((await stat(at)).isFile()) return { command: at, args: ['--mcp'] }
    // The source folder: run it with its own Electron.
    const electron = join(own, 'node_modules', 'electron')
    const program = await readFile(join(electron, 'path.txt'), 'utf8').catch(() => '')
    if (program && existsSync(join(own, 'out', 'main', 'index.js')))
      return { command: join(electron, 'dist', program.trim()), args: [own, '--mcp'] }
    const inside = (await readdir(own)).find((n) => /^tikora(\.exe)?$/i.test(n))
    if (inside) return { command: join(own, inside), args: ['--mcp'] }
  }
  const local = process.env.LOCALAPPDATA ?? ''
  const places = isWindows
    ? ['tikora_desktop', 'Tikora'].flatMap((d) => [
        join(local, 'Programs', d, 'Tikora.exe'),
        join(process.env.ProgramFiles ?? '', d, 'Tikora.exe')
      ])
    : isMac
      ? ['/Applications', join(homedir(), 'Applications')].map((d) =>
          join(d, 'Tikora.app', 'Contents', 'MacOS', 'Tikora')
        )
      : ['/opt/Tikora/tikora', '/usr/bin/tikora']
  const found = places.find((p) => existsSync(p))
  if (!found) throw new Error('Tikora is not installed')
  return { command: found, args: ['--mcp'] }
}

let client: Promise<Client> | null = null

const connect = async (): Promise<Client> => {
  const c = new Client({ name: 'Jarvis', version: app.getVersion() })
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (e): e is [string, string] => e[1] !== undefined && !e[0].startsWith('ELECTRON_')
    )
  )
  const transport = new StdioClientTransport({ ...(await tikoraCommand()), env, stderr: 'ignore' })
  c.onclose = () => (client = null)
  await c.connect(transport, { timeout: 45_000 })
  return c
}

export const disconnectTikora = async (): Promise<void> => {
  const c = client
  client = null
  await (await c?.catch(() => null))?.close()
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Data = any

const callOnce = async (
  name: string,
  args: Record<string, unknown> = {},
  timeout = 120_000
): Promise<Data> => {
  client ??= connect()
  const c = await client.catch((e) => {
    client = null
    throw e
  })
  const r = await c.callTool({ name, arguments: args }, undefined, { timeout })
  const text = (r.content as { type: string; text?: string }[]).find((x) => x.type === 'text')?.text
  let data: Data = text
  try {
    data = JSON.parse(text ?? 'null')
  } catch {
    /* plain text */
  }
  if (r.isError) throw new Error(String(data?.error ?? text ?? 'Tikora error'))
  return data
}

/** Profile of a ticket whose key is in two systems (SMA-002): VelocityX counts. */
const homes = new Map<string, string>()
let mainProfile = ''
export const setMainProfile = (name: string): void => {
  mainProfile = name
}

export const callTikora = async (
  name: string,
  args: Record<string, unknown> = {},
  timeout = 120_000
): Promise<Data> => {
  try {
    return await callOnce(name, args, timeout)
  } catch (e) {
    const profile = homes.get(String(args.key ?? '')) ?? mainProfile
    if (args.profile || !profile || !/more than one system/.test((e as Error).message)) throw e
    return callOnce(name, { ...args, profile }, timeout)
  }
}

let tickets: { at: number; list: Ticket[] } | null = null

export const forgetTickets = (): void => {
  tickets = null
}

export const myTickets = async (fresh = false): Promise<Ticket[]> => {
  if (!fresh && tickets && Date.now() - tickets.at < 5 * 60_000) return tickets.list
  // An older Tikora does not know "details" and gives one line per ticket.
  const data = await callTikora('my_work', { details: true }).catch(() => callTikora('my_work'))
  type System = { company?: string; system?: string; profile?: string; tickets?: (string | Data)[] }
  const systems = (data?.systems ?? []) as System[]
  const list = systems.flatMap((s) =>
    (s.tickets ?? []).flatMap((t): Ticket[] => {
      const m = typeof t === 'string' ? t.match(/^(\S+) \[(.*?)\] \[(.*?)\] ([\s\S]*)$/) : null
      if (typeof t === 'string' && !m) return []
      const x = m ? { key: m[1], status: m[2], priority: m[3], title: m[4] } : t
      return [
        {
          key: String(x.key),
          title: String(x.title ?? ''),
          status: String(x.status ?? '').replace(/_/g, ' '),
          priority: String(x.priority ?? ''),
          type: String(x.type ?? ''),
          project: String(s.company ?? ''),
          system: s.system,
          due: x.due ?? null,
          updated: String(x.updated ?? '')
        }
      ]
    })
  )
  for (const s of systems)
    for (const t of list)
      if (s.profile && t.system === s.system && t.project === s.company)
        if (!homes.has(t.key) || s.system === MAIN) homes.set(t.key, s.profile)
  if (!list.length && data?.errors?.length) throw new Error(JSON.stringify(data.errors[0]))
  tickets = { at: Date.now(), list }
  return list
}

/** The tickets a spoken name can mean: one = sure, more = ask, none = unknown. */
export const matchTickets = (ref: TicketRef, list: Ticket[]): Ticket[] => {
  if (ref.number !== undefined) {
    const same = list.filter((t) => Number(t.key.match(/(\d+)$/)?.[1]) === ref.number)
    if (!ref.prefix) return same
    const scored = same
      .map((t) => ({ t, s: similar(ref.prefix ?? '', t.key.replace(/[-#]?\d+$/, '')) }))
      .filter((x) => x.s >= 0.6)
      .sort((a, b) => b.s - a.s)
    return scored.filter((x) => x.s === scored[0].s).map((x) => x.t)
  }
  const words = (ref.words ?? '').split(' ').filter((w) => w.length > 2)
  if (!words.length) return []
  const scored = list
    .map((t) => {
      const title = t.title.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
      const hits = words.map((w) => Math.max(0, ...title.map((x) => similar(w, x))))
      return { t, s: hits.reduce((a, b) => a + b, 0) / hits.length }
    })
    .filter((x) => x.s >= 0.78)
    .sort((a, b) => b.s - a.s)
  return scored.filter((x) => x.s >= scored[0].s - 0.05).map((x) => x.t)
}
