import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  net,
  powerMonitor,
  protocol,
  session,
  shell,
  systemPreferences,
  Tray
} from 'electron'
import { userInfo } from 'os'
import { join, normalize, sep } from 'path'
import { pathToFileURL } from 'url'
import icon from '../../resources/icon.png?asset'
import trayIcon from '../../resources/tray.png?asset'
import type { Heard, Place, Reply, Settings, Status } from '../shared/types'
import { installedApps } from './actions/apps'
import {
  addNotice,
  announceNotices,
  greetOwner,
  guardQuestion,
  isBusy,
  nextNews,
  onHeard,
  onSilence,
  tell
} from './brain'
import { hooks, learnProjects } from './core'
import { spokenNames } from './nlu/projects'
import {
  guardOn,
  guardScreenLocked,
  setAutoGuard,
  setGuard,
  setGuardRules,
  startGuard
} from './guard'
import { watchNotifications, type Notice } from './notifications'
import { startReminders } from './reminders'
import { isMac, isWindows, run } from './run'
import { line, reply } from './say'
import { changeSettings, deleteVoice, loadSettings, loadVoice, saveVoice } from './settings'
import { callTikora, disconnectTikora } from './tikora'

const SCHEME = 'jarvis'
const MODELS = app.isPackaged
  ? join(process.resourcesPath, 'models')
  : join(app.getAppPath(), 'resources', 'models')
const RENDERER = join(__dirname, '../renderer')
const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL

// The speech engine needs a real web origin for its cache, which file:// does not have.
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])
// Linux: voices of the system (speech-dispatcher).
app.commandLine.appendSwitch('enable-speech-dispatcher')
// Jarvis may speak without a click first (notifications, guard mode).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

// Development and tests can use their own data folder.
if (!app.isPackaged && process.env.JARVIS_DATA) app.setPath('userData', process.env.JARVIS_DATA)

let window: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let locked = false
/** Somebody talks to Jarvis, or his page is not ready yet. */
let talking = true
let stopNotifications: (() => void) | null = null
let fresh: Notice[] = []

const status: Status = {
  tikora: 'UNKNOWN',
  tikoraText: '',
  notifications: 'OFF',
  voiceSaved: false,
  guard: false,
  shortcutOk: true,
  platform: process.platform
}

const send = (channel: string, value?: unknown): void => window?.webContents.send(channel, value)
const setStatus = (change: Partial<Status>): Status => {
  Object.assign(status, change)
  send('status', status)
  return status
}
const announce = (r: Reply | null): void => {
  if (r) send('reply', r)
}

const serveFiles = (): void => {
  protocol.handle(SCHEME, async (request) => {
    const path = decodeURIComponent(new URL(request.url).pathname)
    const isModel = path.startsWith('/models/')
    const base = isModel ? MODELS : RENDERER
    const file = normalize(join(base, isModel ? path.slice('/models/'.length) : path))
    if (!file.startsWith(base + sep)) return new Response('', { status: 403 })
    const res = await net.fetch(pathToFileURL(file).href)
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    return new Response(res.body, { status: res.status, headers })
  })
}

/** Without a tap Jarvis only listens while somebody is really looking at his window. */
const placeNow = (): Place => {
  if (!window?.isVisible() || window.isMinimized()) return 'HIDDEN'
  return window.isFocused() ? 'FRONT' : 'SHOWN'
}

const createWindow = (hidden: boolean): void => {
  window = new BrowserWindow({
    width: 440,
    height: 700,
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: 'Jarvis',
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      // The microphone and the speech engine work on while the window is in the tray.
      backgroundThrottling: false
    }
  })
  window.once('ready-to-show', () => {
    if (!hidden) window?.show()
  })
  window.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    window?.hide()
  })
  const later = (): NodeJS.Timeout => setTimeout(() => send('where', placeNow()), 100)
  window.on('focus', later)
  window.on('blur', later)
  window.on('hide', later)
  window.on('show', later)
  window.on('minimize', later)
  window.on('restore', later)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  void window.loadURL(DEV_URL ?? `${SCHEME}://app/index.html`)
}

const showWindow = (): void => {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

const listen = (): void => {
  // Shown without the focus: "message karo" types into the app in front.
  window?.showInactive()
  send('listen')
}

const updateTray = (): void => {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Jarvis', click: showWindow },
      { label: 'Listen now', click: listen },
      { type: 'separator' },
      {
        label: 'Guard mode',
        type: 'checkbox',
        checked: guardOn(),
        enabled: status.voiceSaved,
        click: (item) => (item.checked ? setGuard(true) : void greetOwner().then(announce))
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
}

const setShortcut = (keys: string): void => {
  globalShortcut.unregisterAll()
  let ok = false
  try {
    ok = !keys || globalShortcut.register(keys, listen)
  } catch {
    /* not a valid key combination */
  }
  setStatus({ shortcutOk: ok })
}

const setNotifications = (on: boolean): void => {
  if (on === !!stopNotifications) return
  stopNotifications?.()
  stopNotifications = null
  fresh = []
  setStatus({ notifications: 'OFF' })
  if (!on) return
  stopNotifications = watchNotifications(
    (n) =>
      void loadSettings().then((s) => {
        if (s.mutedApps.some((a) => a.trim().toLowerCase() === n.app.toLowerCase())) return
        addNotice(n)
        fresh.push(n)
      }),
    (access) => setStatus({ notifications: access })
  )
}

/** One number for both: guard mode always ends in a lock, also when the other one is off. */
const guardRules = (s: Settings): void => setGuardRules(s.lockAfterStrangers || 3, s.guardLockOnKey)

let endCountdown: ((now: boolean) => void) | null = null

const applySettings = (s: Settings, change: Partial<Settings>): void => {
  guardRules(s)
  if ('shortcut' in change) setShortcut(s.shortcut)
  if ('announceNotifications' in change) setNotifications(s.announceNotifications)
  if ('autoGuardMinutes' in change || 'voiceLock' in change)
    setAutoGuard(status.voiceSaved ? s.autoGuardMinutes : 0)
  if ('startWithComputer' in change && app.isPackaged && process.platform !== 'linux')
    app.setLoginItemSettings({ openAtLogin: s.startWithComputer, args: ['--hidden'] })
  if ('tikoraPath' in change) void disconnectTikora()
}

const saveSettings = async (change: Partial<Settings>): Promise<Settings> => {
  const s = await changeSettings(change)
  applySettings(s, change)
  send('settings', s)
  return s
}

const checkTikora = async (): Promise<Status> => {
  try {
    const c = await callTikora('connection_status')
    // "Shivbhan" says more than the computer's account name.
    const name = String(c?.user?.name ?? '').split(' ')[0]
    if (name && (await loadSettings()).ownerName === userInfo().username)
      await saveSettings({ ownerName: name })
    return setStatus({
      tikora: 'OK',
      tikoraText: `${c?.user?.name ?? c?.user ?? ''} (${c?.system ?? ''})`
    })
  } catch (e) {
    return setStatus({
      tikora: /not installed/.test((e as Error).message) ? 'MISSING' : 'ERROR',
      tikoraText: (e as Error).message.slice(0, 200)
    })
  }
}

const registerIpc = (): void => {
  ipcMain.handle('settings:get', () => loadSettings())
  ipcMain.handle('settings:save', (_, change: Partial<Settings>) => saveSettings(change))
  ipcMain.handle('status:get', () => status)
  ipcMain.handle('where:get', () => placeNow())
  ipcMain.on('countdown', (_, now: boolean) => endCountdown?.(now))
  ipcMain.handle('heard', (_, h: Heard) => onHeard(h))
  ipcMain.handle('names', async () => {
    await learnProjects()
    return spokenNames()
  })
  ipcMain.handle('silence', () => onSilence())
  ipcMain.handle('voice:save', async (_, prints: number[][]) => {
    await saveVoice(prints)
    setStatus({ voiceSaved: true })
    updateTray()
    await saveSettings({ voiceLock: true })
    return status
  })
  ipcMain.handle('voice:forget', async () => {
    await deleteVoice()
    setGuard(false)
    setStatus({ voiceSaved: false })
    updateTray()
    await saveSettings({ voiceLock: false })
    return status
  })
  ipcMain.handle('tikora:check', () => checkTikora())
  ipcMain.on('busy', (_, value: boolean) => (talking = value))
  ipcMain.handle('pick:folder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return r.filePaths[0] ?? null
  })
  ipcMain.handle('pick:tikora', async () => {
    // Windows and Linux cannot pick a file and a folder in one dialog.
    const { response } = await dialog.showMessageBox({
      message: 'Where is Tikora?',
      buttons: ['Program', 'Source folder', 'Cancel'],
      cancelId: 2
    })
    if (response === 2) return null
    const r = await dialog.showOpenDialog({
      properties: [response === 0 ? 'openFile' : 'openDirectory']
    })
    return r.filePaths[0] ?? null
  })
  ipcMain.handle('notifications:access', () =>
    shell.openExternal(
      isWindows
        ? 'ms-settings:privacy-notifications'
        : 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'
    )
  )
  ipcMain.handle('speak', async (_, text: string, lang: 'hi' | 'en') => {
    if (process.platform === 'linux')
      await run('spd-say', ['-w', '-l', lang, '--', text], { timeout: 60_000 }).catch(() =>
        run('espeak-ng', ['-v', lang, '--', text], { timeout: 60_000 })
      )
  })
}

/** Says what is waiting as soon as Jarvis is not in the middle of something. */
const speakUp = async (): Promise<void> => {
  if (talking || locked || guardOn() || isBusy()) return
  const next = await nextNews()
  if (next) return announce(next)
  if (!fresh.length) return
  const list = fresh
  fresh = []
  announce(await announceNotices(list))
}

const setLocked = (value: boolean): void => {
  locked = value
  guardScreenLocked(value)
  send('locked', value)
  // Unlocking needs the password: the owner is back.
  if (!value && guardOn()) setTimeout(() => void greetOwner().then(announce), 2500)
}

const start = async (): Promise<void> => {
  const s = await loadSettings()
  serveFiles()
  session.defaultSession.setPermissionRequestHandler((_, permission, allow, details) =>
    allow(
      permission === 'media' &&
        !(details as { mediaTypes?: string[] }).mediaTypes?.includes('video')
    )
  )
  session.defaultSession.setPermissionCheckHandler((_, permission) => permission === 'media')
  if (isMac) void systemPreferences.askForMediaAccess('microphone')
  registerIpc()
  hooks.settings = saveSettings
  hooks.say = announce
  hooks.countdown = (o) => {
    const hide = (): void => {
      endCountdown = null
      setStatus({ countdown: null })
    }
    endCountdown = (now) => {
      hide()
      if (now) o.now()
      else o.cancel()
    }
    setStatus({ countdown: { title: o.title, message: o.message, until: o.until } })
    window?.showInactive()
    return hide
  }
  status.voiceSaved = (await loadVoice()).length > 0

  createWindow(process.argv.includes('--hidden'))
  tray = new Tray(trayIcon)
  tray.setToolTip('Jarvis')
  tray.on('click', showWindow)
  updateTray()

  setShortcut(s.shortcut)
  setNotifications(s.announceNotifications)
  setAutoGuard(status.voiceSaved ? s.autoGuardMinutes : 0)
  guardRules(s)
  setInterval(() => void speakUp(), 1000)
  startGuard({
    onTouch: () => {
      window?.show()
      void guardQuestion().then(announce)
    },
    onChange: () => {
      setStatus({ guard: guardOn() })
      updateTray()
    },
    onUnsupported: () =>
      announce(
        reply(
          line(
            'Is system par guard mode kaam nahi karta. Screen lock kar lijiye.',
            'इस सिस्टम पर गार्ड मोड काम नहीं करता। स्क्रीन लॉक कर लीजिए।',
            'Guard mode does not work on this system. Please lock the screen instead.'
          ),
          s.language
        )
      )
  })
  powerMonitor.on('lock-screen', () => setLocked(true))
  powerMonitor.on('unlock-screen', () => setLocked(false))
  await startReminders((r) =>
    tell({
      line: line(`Yaad dila raha hu: ${r.text}`, `याद दिला रहा हूँ: ${r.text}`, `Reminder: ${r.text}`)
    })
  )
  // Ready for the first "kholo".
  void installedApps().catch(() => undefined)
  void checkTikora()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.setAppUserModelId('com.sktailorenza.jarvis')
  app.on('second-instance', showWindow)
  app.on('activate', showWindow)
  app.on('before-quit', () => (quitting = true))
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    stopNotifications?.()
    void disconnectTikora()
  })
  app.on('window-all-closed', () => undefined)
  void app.whenReady().then(start)
}
