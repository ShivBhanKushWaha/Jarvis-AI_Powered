import { execFile, spawn } from 'child_process'

export const isWindows = process.platform === 'win32'
export const isMac = process.platform === 'darwin'

/** Runs a program (no shell: spoken text can never become a command) and returns its output. */
export const run = (
  file: string,
  args: string[],
  o: { env?: Record<string, string>; timeout?: number; input?: string; cwd?: string } = {}
): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        env: { ...process.env, ...o.env },
        timeout: o.timeout ?? 20_000,
        cwd: o.cwd,
        windowsHide: true,
        maxBuffer: 20 * 1024 * 1024
      },
      (e, out, err) => (e ? reject(new Error(err.trim() || e.message)) : resolve(out))
    )
    if (o.input !== undefined) child.stdin?.end(o.input)
  })

const encode = (script: string): string =>
  Buffer.from(
    `$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;${script}`,
    'utf16le'
  ).toString('base64')

export const powershellArgs = (script: string): string[] => [
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-EncodedCommand',
  encode(script)
]

/** Values go in through the environment ($env:NAME), never into the script text. */
export const powershell = (
  script: string,
  env: Record<string, string> = {},
  timeout?: number
): Promise<string> => run('powershell.exe', powershellArgs(script), { env, timeout })

export const start = (file: string, args: string[]): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
