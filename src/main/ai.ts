import { app } from 'electron'
import { existsSync } from 'fs'
import { mkdir, readdir, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { delimiter, join } from 'path'
import { isWindows, run } from './run'
import { tikoraCommand } from './tikora'

/**
 * Optional (off by default): open questions go to the Claude Code or Codex that the person
 * has installed and signed in to. It may only READ tickets; every change stays with
 * Jarvis' own commands, which ask first.
 */
const READ_TOOLS = [
  'my_work',
  'get_my_tickets',
  'get_ticket',
  'search_tickets',
  'my_timesheet',
  'my_attendance',
  'my_tasks',
  'my_leave',
  'attendance_history'
]

const inPath = (names: string[]): string | null =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .flatMap((d) => names.map((n) => join(d, n)))
    .find((p) => existsSync(p)) ?? null

const claudePath = async (): Promise<string | null> => {
  const exe = isWindows ? 'claude.exe' : 'claude'
  const direct =
    inPath(isWindows ? ['claude.exe', 'claude.cmd'] : ['claude']) ??
    [
      join(homedir(), '.local', 'bin', exe),
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude'
    ].find((p) => existsSync(p))
  if (direct) return direct
  const dir = join(homedir(), '.vscode', 'extensions')
  const found = (await readdir(dir).catch(() => [] as string[]))
    .filter((n) => n.startsWith('anthropic.claude-code-'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((n) => join(dir, n, 'resources', 'native-binary', exe))
    .filter((p) => existsSync(p))
  return found.pop() ?? null
}

const execute = (program: string, args: string[], input: string, cwd: string): Promise<string> => {
  const o = { input, timeout: 120_000, cwd }
  // .cmd files need cmd.exe; the arguments are fixed, the question goes in through stdin.
  return program.endsWith('.cmd')
    ? run('cmd.exe', ['/d', '/c', program, ...args], o)
    : run(program, args, o)
}

export const askAi = async (
  which: 'CLAUDE' | 'CODEX',
  question: string,
  english: boolean
): Promise<string> => {
  const dir = join(app.getPath('userData'), 'ai')
  await mkdir(dir, { recursive: true })
  const prompt = `You are the voice assistant Jarvis. Answer in at most three short spoken sentences, without markdown, in ${english ? 'English' : 'simple Hindi in Devanagari script'}. The question comes from speech recognition and may contain mistakes.\n\nQuestion: ${question}`
  if (which === 'CODEX') {
    const codex = inPath(isWindows ? ['codex.exe', 'codex.cmd'] : ['codex'])
    if (!codex) throw new Error('Codex is not installed')
    const args = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '-']
    return (await execute(codex, args, prompt, dir)).trim()
  }
  const claude = await claudePath()
  if (!claude) throw new Error('Claude Code is not installed')
  const config = join(dir, 'mcp.json')
  const tikora = await tikoraCommand().catch(() => null)
  await writeFile(config, JSON.stringify({ mcpServers: tikora ? { tikora } : {} }))
  const args = [
    '-p',
    '--output-format',
    'json',
    '--strict-mcp-config',
    '--mcp-config',
    config,
    '--allowedTools',
    READ_TOOLS.map((t) => `mcp__tikora__${t}`).join(',')
  ]
  const out = JSON.parse(await execute(claude, args, prompt, dir)) as {
    result?: string
    is_error?: boolean
  }
  if (out.is_error || !out.result) throw new Error(out.result ?? 'No answer')
  return out.result
}
