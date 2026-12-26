import { app, desktopCapturer, screen } from 'electron'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { readdir, readFile } from 'fs/promises'
import { isMac, isWindows, powershell, run } from '../run'

export const lockScreen = async (): Promise<void> => {
  if (isWindows) return void (await run('rundll32.exe', ['user32.dll,LockWorkStation']))
  if (isMac) {
    // Needs the Accessibility permission; without it the display sleeps, which also locks.
    await run('osascript', [
      '-e',
      'tell application "System Events" to keystroke "q" using {control down, command down}'
    ]).catch(() => run('pmset', ['displaysleepnow']))
    return
  }
  await run('loginctl', ['lock-session']).catch(() => run('xdg-screensaver', ['lock']))
}

const WIN_KEY = { up: 0xaf, down: 0xae, mute: 0xad, play: 0xb3, next: 0xb0, previous: 0xb1 }

const tapWindows = (code: number, times: number): Promise<string> =>
  powershell(
    `Add-Type -Namespace J -Name K -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'
     1..([int]$env:JARVIS_N) | ForEach-Object { [J.K]::keybd_event([byte]$env:JARVIS_K,0,0,[UIntPtr]::Zero); [J.K]::keybd_event([byte]$env:JARVIS_K,0,2,[UIntPtr]::Zero) }`,
    { JARVIS_N: String(times), JARVIS_K: String(code) }
  )

export const volume = async (to: 'up' | 'down' | 'mute'): Promise<void> => {
  if (isWindows) await tapWindows(WIN_KEY[to], to === 'mute' ? 1 : 5)
  else if (isMac)
    await run('osascript', [
      '-e',
      to === 'mute'
        ? 'set volume output muted (not (output muted of (get volume settings)))'
        : `set volume output volume ((output volume of (get volume settings)) ${to === 'up' ? '+' : '-'} 10)`
    ])
  else if (to === 'mute') await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', 'toggle'])
  else await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', to === 'up' ? '+10%' : '-10%'])
}

export const media = async (key: 'play' | 'next' | 'previous'): Promise<void> => {
  if (isWindows) return void (await tapWindows(WIN_KEY[key], 1))
  if (isMac) {
    const word = { play: 'playpause', next: 'next track', previous: 'previous track' }[key]
    for (const player of ['Spotify', 'Music']) {
      const on = await run('osascript', ['-e', `application "${player}" is running`]).catch(
        () => ''
      )
      if (on.trim() !== 'true') continue
      await run('osascript', ['-e', `tell application "${player}" to ${word}`])
      return
    }
    throw new Error('No player is running')
  }
  await run('playerctl', [key === 'play' ? 'play-pause' : key])
}

/** Percent, or null on a computer without a battery. */
export const battery = async (): Promise<{ percent: number; charging: boolean } | null> => {
  if (isWindows) {
    const out = await powershell(
      'Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress'
    )
    if (!out.trim()) return null
    const b = JSON.parse(out) as { EstimatedChargeRemaining: number; BatteryStatus: number }
    return { percent: b.EstimatedChargeRemaining, charging: b.BatteryStatus !== 1 }
  }
  if (isMac) {
    const out = await run('pmset', ['-g', 'batt'])
    const percent = out.match(/(\d+)%/)?.[1]
    return percent ? { percent: Number(percent), charging: out.includes('AC Power') } : null
  }
  const dir = '/sys/class/power_supply'
  const name = (await readdir(dir).catch(() => [] as string[])).find((n) => n.startsWith('BAT'))
  if (!name) return null
  const [percent, state] = await Promise.all(
    ['capacity', 'status'].map((f) => readFile(join(dir, name, f), 'utf8'))
  )
  return { percent: Number(percent), charging: state.trim() !== 'Discharging' }
}

export const screenshot = async (): Promise<string> => {
  const display = screen.getPrimaryDisplay()
  const { width, height } = display.size
  const size = { width: width * display.scaleFactor, height: height * display.scaleFactor }
  const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  if (!source || source.thumbnail.isEmpty()) throw new Error('The screen could not be read')
  const dir = join(app.getPath('pictures'), 'Jarvis')
  await mkdir(dir, { recursive: true })
  const now = new Date()
  const two = (n: number): string => String(n).padStart(2, '0')
  const month = now.toLocaleString('en-GB', { month: 'short' })
  const path = join(
    dir,
    `Screenshot ${now.getDate()} ${month} ${now.getFullYear()} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}.png`
  )
  await writeFile(path, source.thumbnail.toPNG())
  return path
}
