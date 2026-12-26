import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { isMac, isWindows, powershellArgs, run } from './run'

/** Notifications of other apps, on each system in its own way. */
export interface Notice {
  app: string
  title: string
  body: string
}

export type Access = 'ON' | 'NO_ACCESS'

/** Windows: the notification centre, asked every 3 seconds by one small helper process. */
const WINDOWS = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications.Management,ContentType=WindowsRuntime]
$as=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Wait-Op($op,$t){ $k=$as.MakeGenericMethod($t).Invoke($null,@($op)); [void]$k.Wait(15000); $k.Result }
$l=[Windows.UI.Notifications.Management.UserNotificationListener]::Current
if ("$($l.GetAccessStatus())" -ne 'Allowed') { try { [void](Wait-Op ($l.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])) } catch {} }
if ("$($l.GetAccessStatus())" -ne 'Allowed') { '{"access":false}'; exit }
'{"access":true}'
$seen=@{}; $first=$true
while ($true) {
  if (-not (Get-Process -Id $env:JARVIS_PID -ErrorAction SilentlyContinue)) { exit }
  try {
    $now=@{}
    foreach ($n in (Wait-Op ($l.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]]))) {
      $now[$n.Id]=1
      if ($first -or $seen.ContainsKey($n.Id)) { continue }
      $t=@($n.Notification.Visual.Bindings | % { $_.GetTextElements() } | % { $_.Text })
      $o=@{ app="$($n.AppInfo.DisplayInfo.DisplayName)"; title="$($t[0])"; body="$(($t | Select-Object -Skip 1) -join ' ')" }
      ConvertTo-Json $o -Compress
    }
    $seen=$now; $first=$false
  } catch {}
  Start-Sleep -Seconds 3
}`

/** One "Notify" call in dbus-monitor's text output. */
export const parseDbus = (block: string): Notice | null => {
  if (!/member=Notify\b/.test(block)) return null
  // app name, icon, title and body are the first four strings, in this order.
  const texts = [...block.matchAll(/^ {3}string "([\s\S]*?)"(?=\n {3}\S|\s*$)/gm)].map((m) => m[1])
  if (texts.length < 4) return null
  return { app: texts[0], title: texts[2], body: texts[3].replace(/<[^>]+>/g, '') }
}

const xmlText = (xml: string, key: string): string => {
  const m = xml.match(new RegExp(`<key>${key}</key>\\s*<string>([\\s\\S]*?)</string>`))
  return (m?.[1] ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
}

/** One saved macOS notification (property list as XML). */
export const parseMac = (xml: string): Notice => {
  const id = xmlText(xml, 'app')
  const known: Record<string, string> = {
    'com.tinyspeck.slackmacgap': 'Slack',
    'net.whatsapp.whatsapp': 'WhatsApp',
    'com.apple.mobilesms': 'Messages',
    'com.apple.mail': 'Mail'
  }
  return {
    app: known[id.toLowerCase()] ?? id.split('.').pop() ?? id,
    title: xmlText(xml, 'titl'),
    body: [xmlText(xml, 'subt'), xmlText(xml, 'body')].filter(Boolean).join(' ')
  }
}

const lines = (child: ChildProcess, onLine: (l: string) => void): void => {
  let rest = ''
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (d: string) => {
    const all = (rest + d).split(/\r?\n/)
    rest = all.pop() ?? ''
    all.forEach(onLine)
  })
}

const watchWindows = (
  onNotice: (n: Notice) => void,
  onAccess: (a: Access) => void
): (() => void) => {
  const child = spawn('powershell.exe', powershellArgs(WINDOWS), {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, JARVIS_PID: String(process.pid) }
  })
  child.on('error', () => onAccess('NO_ACCESS'))
  lines(child, (l) => {
    if (!l.startsWith('{')) return
    const o = JSON.parse(l) as Notice & { access?: boolean }
    if (o.access === undefined) onNotice(o)
    else onAccess(o.access ? 'ON' : 'NO_ACCESS')
  })
  return () => void child.kill()
}

const watchLinux = (onNotice: (n: Notice) => void, onAccess: (a: Access) => void): (() => void) => {
  const child = spawn(
    'dbus-monitor',
    ['--session', "interface='org.freedesktop.Notifications',member='Notify'"],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  )
  child.on('error', () => onAccess('NO_ACCESS'))
  child.on('spawn', () => onAccess('ON'))
  let block = ''
  let timer: NodeJS.Timeout | null = null
  const flush = (): void => {
    const n = parseDbus(block)
    block = ''
    if (n) onNotice(n)
  }
  lines(child, (l) => {
    if (/^(method call|signal|method return|error) /.test(l)) flush()
    block += `${l}\n`
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, 300)
  })
  return () => void child.kill()
}

/** macOS has no interface for this: Jarvis reads the saved list (needs Full Disk Access). */
const watchMac = (onNotice: (n: Notice) => void, onAccess: (a: Access) => void): (() => void) => {
  let last = -1
  let stopped = false
  let timer: NodeJS.Timeout | null = null
  let access: Access | null = null
  const tell = (a: Access): void => {
    if (a !== access) onAccess(a)
    access = a
  }
  const tick = async (): Promise<void> => {
    try {
      const now = join(homedir(), 'Library/Group Containers/group.com.apple.usernoted/db2/db')
      const db = existsSync(now)
        ? now
        : join(
            (await run('getconf', ['DARWIN_USER_DIR'])).trim(),
            'com.apple.notificationcenter/db2/db'
          )
      const sql = (q: string): Promise<string> => run('sqlite3', ['-readonly', db, q])
      if (last < 0) last = Number((await sql('select coalesce(max(rec_id),0) from record')).trim())
      const rows = await sql(
        `select rec_id || '|' || hex(data) from record where rec_id > ${last} order by rec_id limit 20`
      )
      tell('ON')
      for (const row of rows.split('\n').filter(Boolean)) {
        const [id, hex] = row.split('|')
        last = Number(id)
        const plist = Buffer.from(hex, 'hex')
        onNotice(parseMac(await toXml(plist)))
      }
    } catch {
      tell('NO_ACCESS')
    }
    if (!stopped) timer = setTimeout(() => void tick(), access === 'ON' ? 4000 : 60_000)
  }
  void tick()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}

const toXml = (plist: Buffer): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn('plutil', ['-convert', 'xml1', '-o', '-', '-'])
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.on('error', reject)
    child.on('close', () => resolve(out))
    child.stdin.end(plist)
  })

export const watchNotifications = (
  onNotice: (n: Notice) => void,
  onAccess: (a: Access) => void
): (() => void) => {
  const own = (n: Notice): void => {
    if (!/^(jarvis|electron)$/i.test(n.app) && (n.title || n.body)) onNotice(n)
  }
  return (isWindows ? watchWindows : isMac ? watchMac : watchLinux)(own, onAccess)
}
