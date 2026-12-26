import { clipboard } from 'electron'
import { isMac, isWindows, powershell, run, sleep } from '../run'

/**
 * Types into the app in front. Everything here first makes sure that the RIGHT app is in
 * front: a message must never be typed into some other window.
 */
export type Key = 'enter' | 'paste' | 'quickSwitch'

const FRONT = `Add-Type -Namespace J -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'
function Get-Front { $p=0; [void][J.W]::GetWindowThreadProcessId([J.W]::GetForegroundWindow(),[ref]$p); (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName }
`

export const frontApp = async (): Promise<string> => {
  if (isWindows) return (await powershell(`${FRONT}Get-Front`)).trim()
  if (isMac)
    return (
      await run('osascript', [
        '-e',
        'tell application "System Events" to get name of first process whose frontmost is true'
      ])
    ).trim()
  const id = (await run('xdotool', ['getactivewindow'])).trim()
  return (await run('xprop', ['-id', id, 'WM_CLASS'])).trim()
}

const isFront = async (name: string): Promise<boolean> =>
  (await frontApp()).toLowerCase().includes(name.toLowerCase())

export const waitForFront = async (name: string, ms = 12_000): Promise<boolean> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await isFront(name).catch(() => false)) return true
    await sleep(400)
  }
  return false
}

const WIN_KEYS: Record<Key, string> = { enter: '{ENTER}', paste: '^v', quickSwitch: '^k' }
const MAC_KEYS: Record<Key, string> = {
  enter: 'key code 36',
  paste: 'keystroke "v" using command down',
  quickSwitch: 'keystroke "k" using command down'
}
const X_KEYS: Record<Key, string> = { enter: 'Return', paste: 'ctrl+v', quickSwitch: 'ctrl+k' }

/** Presses a key only while `name` is the app in front. */
export const press = async (name: string, key: Key): Promise<void> => {
  if (isWindows) {
    const out = await powershell(
      `${FRONT}if ((Get-Front) -like "*$($env:JARVIS_APP)*") { (New-Object -ComObject WScript.Shell).SendKeys($env:JARVIS_KEY); 'ok' }`,
      { JARVIS_APP: name, JARVIS_KEY: WIN_KEYS[key] }
    )
    if (out.trim() !== 'ok') throw new Error(`${name} is not in front`)
    return
  }
  if (!(await isFront(name))) throw new Error(`${name} is not in front`)
  if (isMac) await run('osascript', ['-e', `tell application "System Events" to ${MAC_KEYS[key]}`])
  else await run('xdotool', ['key', '--clearmodifiers', X_KEYS[key]])
}

/** Pastes text (works for every script) and puts the old clipboard text back. */
export const paste = async (name: string, text: string): Promise<void> => {
  const before = await clipboard.readText()
  await clipboard.writeText(text)
  try {
    await press(name, 'paste')
    await sleep(300)
  } finally {
    await clipboard.writeText(before)
  }
}
