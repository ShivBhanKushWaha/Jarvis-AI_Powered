import { join } from 'path'
import { isMac, isWindows, powershell, run, sleep } from '../run'

/** What was saved, and what still has unsaved work (the computer must not go off then). */
export interface Saved {
  saved: string[]
  open: string[]
  /** New files without a name: they can be saved when somebody says where. */
  unnamed: string[]
}

/** Where new files go. Without it nothing new is ever created. */
export interface Place {
  folder: string
  name: string
}

/*
 * Windows has no "save everything". Editors get their own Save All keys, Office is asked
 * directly, and any other window whose title shows a change mark gets Ctrl+S. Keys are only
 * sent when the right window is really in front. Files are only saved where they already are:
 * a file without a name is only reported, or goes to the folder that the person said.
 */
const WINDOWS = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static string Text(IntPtr h) { var s = new StringBuilder(600); GetWindowText(h, s, 600); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static List<IntPtr> All() { var l = new List<IntPtr>(); EnumWindows((h, p) => { if (IsWindowVisible(h) && Text(h) != "") l.Add(h); return true; }, IntPtr.Zero); return l; }
  public static bool Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    // Windows only lets the program in front give the place away: share its input for a moment.
    for (int n = 0; n < 3 && GetForegroundWindow() != h; n++) {
      uint p; uint front = GetWindowThreadProcessId(GetForegroundWindow(), out p), me = GetCurrentThreadId();
      bool joined = front != 0 && front != me && AttachThreadInput(me, front, true);
      BringWindowToTop(h); SetForegroundWindow(h);
      if (joined) AttachThreadInput(me, front, false);
      if (GetForegroundWindow() != h) { keybd_event(0x87, 0, 0, UIntPtr.Zero); keybd_event(0x87, 0, 2, UIntPtr.Zero); SetForegroundWindow(h); }
      for (int i = 0; i < 8 && GetForegroundWindow() != h; i++) System.Threading.Thread.Sleep(50);
    }
    System.Threading.Thread.Sleep(150);
    return GetForegroundWindow() == h;
  }
}
'@
$saved = New-Object Collections.ArrayList
$open = New-Object Collections.ArrayList
$new = New-Object Collections.ArrayList
$dot = [string][char]0x25CF
$mark = "^\\s*(\\*|$dot)|\\*\\s*$|\\*\\s+[-(]"
$all = '^(Code|Code - Insiders|VSCodium|Cursor|Windsurf)$'
$shiftS = '^(devenv|notepad\\+\\+)$'
$plainS = '^(idea64|pycharm64|webstorm64|phpstorm64|rider64|clion64|goland64|studio64|rustrover64|datagrip64|rubymine64)$'
$never = '^(chrome|msedge|firefox|brave|opera|vivaldi|slack|ms-teams|Teams|Discord|WhatsApp|explorer|Tikora|electron|Jarvis|WINWORD|EXCEL|POWERPNT|WindowsTerminal|SearchHost|TextInputHost)$'
# These bring unsaved work back by themselves after a restart.
$keeps = '^(Code|Code - Insiders|VSCodium|Cursor|Windsurf|sublime_text)$'
function Name-Window($h) { try { (Get-Process -Id ([W]::Pid($h)) -ErrorAction Stop).ProcessName } catch { '' } }
# The folder and name that the person said; never on top of a file that is there already.
function Free-Path {
  $n = 1
  do {
    $path = Join-Path $env:JARVIS_FOLDER ($env:JARVIS_NAME + $(if ($n -gt 1) { " $n" } else { '' }))
    $n++
  } while (Test-Path ($path + '*'))
  $path
}
# A file without a name opens a save window: it gets the place that was said, or is closed
# again. True when a file is still without a name.
function Close-SaveWindow($owner) {
  $seen = $false
  foreach ($i in 1..10) {
    foreach ($w in 1..6) {
      Start-Sleep -Milliseconds 200
      $f = [W]::GetForegroundWindow()
      if ([W]::Class($f) -eq '#32770') { break }
    }
    if ([W]::Class($f) -ne '#32770' -or [W]::Pid($f) -ne [W]::Pid($owner)) { return $seen }
    if ($env:JARVIS_FOLDER) {
      $path = (Free-Path) -replace '([+^%~(){}\\[\\]])', '{$1}'
      [Windows.Forms.SendKeys]::SendWait('^a' + $path + '{ENTER}')
      foreach ($w in 1..10) {
        Start-Sleep -Milliseconds 200
        if ([W]::GetForegroundWindow() -ne $f) { break }
      }
      if ([W]::GetForegroundWindow() -ne $f) { continue }
    }
    $seen = $true
    [Windows.Forms.SendKeys]::SendWait('{ESC}')
    Start-Sleep -Milliseconds 300
  }
  $seen
}
foreach ($h in [W]::All()) {
  $name = Name-Window $h
  $title = [W]::Text($h)
  if (-not $name -or $name -match $never) { continue }
  $keys = if ($name -match $all) { '^k', 's' } elseif ($name -match $shiftS) { '^+s' } elseif ($name -match $plainS) { '^s' } elseif ($title -match $mark) { '^s' } else { $null }
  if (-not $keys) { continue }
  $unnamed = $false
  if ([W]::Front($h)) {
    foreach ($k in $keys) { [Windows.Forms.SendKeys]::SendWait($k); Start-Sleep -Milliseconds 150 }
    $unnamed = Close-SaveWindow $h
    Start-Sleep -Milliseconds 300
  }
  $now = [W]::Text($h)
  if ($unnamed) { [void]$new.Add($title) } elseif ($now -match $mark -and $name -notmatch $keeps) { [void]$open.Add($title) } else { [void]$saved.Add($title) }
}
foreach ($o in @(@('Word.Application','Documents'), @('Excel.Application','Workbooks'), @('PowerPoint.Application','Presentations'))) {
  try { $office = [Runtime.InteropServices.Marshal]::GetActiveObject($o[0]) } catch { continue }
  foreach ($d in @($office.($o[1]))) {
    try {
      if ([bool]$d.Saved) { continue }
      if ($d.Path) { $d.Save(); [void]$saved.Add([string]$d.Name) }
      elseif ($env:JARVIS_FOLDER) { $d.SaveAs((Free-Path)); [void]$saved.Add([string]$d.Name) }
      else { [void]$new.Add([string]$d.Name) }
    } catch { [void]$open.Add([string]$d.Name) }
  }
}
ConvertTo-Json -Compress @{ saved = @($saved); open = @($open); unnamed = @($new) }
`

/* Save All is Option+Command+S in VS Code and Xcode; the others save everything with Command+S. */
const MAC = `
set folder_ to system attribute "JARVIS_FOLDER"
set name_ to system attribute "JARVIS_NAME"
set done to {}
tell application "System Events" to set apps_ to name of every process whose background only is false
repeat with a in {"Code", "Code - Insiders", "Cursor", "Windsurf", "VSCodium", "Xcode", "idea", "pycharm", "webstorm", "phpstorm", "studio", "rider", "goland", "clion"}
  set n to a as text
  if apps_ contains n then
    tell application "System Events"
      set frontmost of process n to true
      delay 0.4
      if frontmost of process n then
        if n is in {"Code", "Code - Insiders", "Cursor", "Windsurf", "VSCodium", "Xcode"} then
          keystroke "s" using {command down, option down}
        else
          keystroke "s" using {command down}
        end if
        delay 0.7
        if (count of windows of process n) > 0 and (exists sheet 1 of window 1 of process n) then
          if folder_ is not "" then
            keystroke "a" using {command down}
            keystroke name_
            keystroke "g" using {command down, shift down}
            delay 0.6
            keystroke folder_
            key code 36
            delay 0.6
            key code 36
            delay 0.8
          end if
          if exists sheet 1 of window 1 of process n then
            key code 53
            set end of done to "OPEN:" & n
          else
            set end of done to n
          end if
        else
          set end of done to n
        end if
      end if
    end tell
  end if
end repeat
if apps_ contains "Microsoft Word" then
  tell application "Microsoft Word"
    repeat with d in documents
      if not (saved of d) then
        if (path of d as text) is "" then
          set end of done to "OPEN:" & (name of d as text)
        else
          save d
        end if
      end if
    end repeat
  end tell
  set end of done to "Microsoft Word"
end if
if apps_ contains "Microsoft Excel" then
  tell application "Microsoft Excel"
    repeat with d in workbooks
      if not (saved of d) then
        if (path of d as text) is "" then
          set end of done to "OPEN:" & (name of d as text)
        else
          save d
        end if
      end if
    end repeat
  end tell
  set end of done to "Microsoft Excel"
end if
set AppleScript's text item delimiters to linefeed
return done as text
`

const LINUX_EDITORS: [string, string[]][] = [
  ['code', ['ctrl+k', 's']],
  ['cursor', ['ctrl+k', 's']],
  ['codium', ['ctrl+k', 's']],
  ['jetbrains', ['ctrl+s']],
  ['gedit', ['ctrl+shift+l']],
  ['sublime_text', ['ctrl+s']]
]
const linux = async (place?: Place): Promise<Saved> => {
  const saved: string[] = []
  const unnamed: string[] = []
  for (const [name, keys] of LINUX_EDITORS) {
    if (!(await run('pgrep', ['-f', `(^|/)${name}`]).catch(() => '')).trim()) continue
    const ids = await run('xdotool', ['search', '--onlyvisible', '--class', name]).catch((e) => {
      // Without xdotool nothing can be saved for the person: say so before anything else.
      if (/ENOENT/.test(String(e))) throw new Error(`${name} (install xdotool)`)
      return ''
    })
    for (const id of ids.split('\n').filter(Boolean)) {
      await run('xdotool', ['windowactivate', '--sync', id])
      for (const k of keys) await run('xdotool', ['key', '--clearmodifiers', k])
      await sleep(800)
      const asks = async (): Promise<boolean> =>
        (await run('xdotool', ['getactivewindow'])).trim() !== id.trim()
      // Another window in front now: it asks for a name.
      if (place && (await asks())) {
        await run('xdotool', ['key', 'ctrl+a'])
        await run('xdotool', ['type', '--', join(place.folder, place.name)])
        await run('xdotool', ['key', 'Return'])
        await sleep(800)
      }
      const still = await asks()
      if (still) await run('xdotool', ['key', 'Escape'])
      ;(still ? unnamed : saved).push(name)
    }
  }
  return { saved: [...new Set(saved)], open: [], unnamed: [...new Set(unnamed)] }
}

/** Saves what is open; new files only when a place was said. */
export const saveAll = async (place?: Place): Promise<Saved> => {
  const env: Record<string, string> = {
    JARVIS_FOLDER: place?.folder ?? '',
    JARVIS_NAME: place?.name ?? ''
  }
  try {
    if (isWindows) {
      const out = JSON.parse(await powershell(WINDOWS, env, 120_000)) as Saved
      return {
        saved: [out.saved].flat(),
        open: [out.open].flat(),
        unnamed: [out.unnamed].flat()
      }
    }
    if (isMac) {
      const out = await run('osascript', ['-e', MAC], { env, timeout: 60_000 })
      const lines = out.split('\n').filter((l) => l.trim())
      return {
        saved: lines.filter((l) => !l.startsWith('OPEN:')),
        open: [],
        unnamed: lines.filter((l) => l.startsWith('OPEN:')).map((l) => l.slice(5))
      }
    }
    return await linux(place)
  } catch (e) {
    return { saved: [], unnamed: [], open: [(e as Error).message.split('\n')[0].slice(0, 200)] }
  }
}

/** Never by force: an app that still asks something stops it. */
export const turnOff = async (restart: boolean): Promise<void> => {
  if (isWindows) await run('shutdown.exe', [restart ? '/r' : '/s', '/t', '0'])
  else if (isMac)
    await run('osascript', [
      '-e',
      `tell application "System Events" to ${restart ? 'restart' : 'shut down'}`
    ])
  else await run('systemctl', [restart ? 'reboot' : 'poweroff'])
}
