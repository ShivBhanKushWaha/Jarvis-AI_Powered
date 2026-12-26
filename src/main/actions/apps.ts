import { shell } from 'electron'
import { existsSync } from 'fs'
import { readdir, readFile } from 'fs/promises'
import { homedir } from 'os'
import { basename, join } from 'path'
import { bestMatch } from '../nlu/similar'
import { isMac, isWindows, powershell, run, start } from '../run'

export interface InstalledApp {
  name: string
  /** Windows: AppUserModelID. macOS: path of the .app. Linux: desktop file id. */
  id: string
}

const TTL = 10 * 60_000
let cache: { at: number; list: Promise<InstalledApp[]> } | null = null

const windowsApps = async (): Promise<InstalledApp[]> => {
  const out = await powershell(
    'Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'
  )
  const list = JSON.parse(out) as { Name: string; AppID: string }[]
  return list.map((a) => ({ name: a.Name, id: a.AppID }))
}

const macApps = async (): Promise<InstalledApp[]> => {
  const dirs = [
    '/Applications',
    '/Applications/Utilities',
    '/System/Applications',
    '/System/Applications/Utilities',
    join(homedir(), 'Applications')
  ]
  const lists = await Promise.all(dirs.map((d) => readdir(d).catch(() => [] as string[])))
  return lists.flatMap((names, i) =>
    names
      .filter((n) => n.endsWith('.app'))
      .map((n) => ({ name: basename(n, '.app'), id: join(dirs[i], n) }))
  )
}

const linuxApps = async (): Promise<InstalledApp[]> => {
  const dirs = [
    join(homedir(), '.local/share/applications'),
    '/usr/share/applications',
    '/var/lib/snapd/desktop/applications',
    '/var/lib/flatpak/exports/share/applications',
    join(homedir(), '.local/share/flatpak/exports/share/applications')
  ]
  const found = new Map<string, InstalledApp>()
  for (const dir of dirs)
    for (const f of await readdir(dir).catch(() => [] as string[])) {
      if (!f.endsWith('.desktop') || found.has(f)) continue
      const text = await readFile(join(dir, f), 'utf8').catch(() => '')
      const name = text.match(/^Name=(.+)$/m)?.[1]
      if (name && !/^(NoDisplay|Hidden)=true$/m.test(text))
        found.set(f, { name, id: basename(f, '.desktop') })
    }
  return [...found.values()]
}

export const installedApps = (): Promise<InstalledApp[]> => {
  if (cache && Date.now() - cache.at < TTL) return cache.list
  const list = (isWindows ? windowsApps() : isMac ? macApps() : linuxApps()).then((l) =>
    // Uninstallers and help pages are never what somebody asks for.
    l.filter((a) => !/uninstall|readme|release notes|documentation|website/i.test(a.name))
  )
  list.catch(() => (cache = null))
  cache = { at: Date.now(), list }
  return list
}

export const findApp = async (said: string): Promise<InstalledApp | null> =>
  bestMatch(said, await installedApps(), (a) => a.name)

export const openApp = async (a: InstalledApp): Promise<void> => {
  if (isWindows) return start('explorer.exe', [`shell:AppsFolder\\${a.id}`])
  if (isMac) return void (await run('open', ['-a', a.id]))
  return start('gtk-launch', [a.id])
}

/** Asks the app to close itself, so it can still save the work. */
export const closeApp = async (a: InstalledApp): Promise<boolean> => {
  if (isWindows) {
    const out = await powershell(
      `$n=$env:JARVIS_APP.ToLower(); $c=$n -replace '[^a-z0-9]',''; $k=0
       Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
         $p=$_.ProcessName.ToLower() -replace '[^a-z0-9]',''; $d=''; try { $d=[string]$_.MainModule.FileVersionInfo.FileDescription } catch {}
         if ($p -eq $c -or $d.ToLower() -eq $n) { if ($_.CloseMainWindow()) { $k++ } } }
       $k`,
      { JARVIS_APP: a.name }
    )
    return Number(out.trim()) > 0
  }
  if (isMac) {
    const name = basename(a.id, '.app')
    await run('osascript', [
      '-e',
      'on run a',
      '-e',
      'tell application (item 1 of a) to quit',
      '-e',
      'end run',
      name
    ])
    return true
  }
  await run('wmctrl', ['-c', a.name])
  return true
}

/** Sites people ask for by name; opened when there is no such app. */
const SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  github: 'https://github.com',
  gitlab: 'https://gitlab.com',
  whatsapp: 'https://web.whatsapp.com',
  linkedin: 'https://www.linkedin.com',
  facebook: 'https://www.facebook.com',
  instagram: 'https://www.instagram.com',
  twitter: 'https://x.com',
  slack: 'https://app.slack.com/client',
  jira: 'https://www.atlassian.com/software/jira',
  figma: 'https://www.figma.com',
  chatgpt: 'https://chatgpt.com',
  claude: 'https://claude.ai',
  gemini: 'https://gemini.google.com',
  drive: 'https://drive.google.com',
  calendar: 'https://calendar.google.com',
  meet: 'https://meet.google.com',
  amazon: 'https://www.amazon.in',
  flipkart: 'https://www.flipkart.com',
  netflix: 'https://www.netflix.com'
}

export const findSite = (said: string): { name: string; url: string } | null => {
  const name = bestMatch(said, Object.keys(SITES), (x) => x, 0.8)
  return name ? { name, url: SITES[name] } : null
}

export const openSite = (url: string): Promise<void> => shell.openExternal(url)

export const search = (where: 'google' | 'youtube', what: string): Promise<void> => {
  const q = encodeURIComponent(what)
  return shell.openExternal(
    where === 'youtube'
      ? `https://www.youtube.com/results?search_query=${q}`
      : `https://www.google.com/search?q=${q}`
  )
}

/** The real program of VS Code: its `code` script needs a shell on Windows. */
export const openInCode = async (path: string): Promise<void> => {
  if (isMac) return void (await run('open', ['-a', 'Visual Studio Code', path]))
  if (!isWindows) return start('code', [path])
  const exe = [
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    join(process.env.ProgramFiles ?? '', 'Microsoft VS Code', 'Code.exe')
  ].find((p) => existsSync(p))
  if (exe) return start(exe, [path])
  return shell.openExternal(`vscode://file/${encodeURI(path.replace(/\\/g, '/'))}`)
}
