import { contextBridge, ipcRenderer } from 'electron'
import type { JarvisApi } from '../shared/types'

const on =
  <T>(channel: string) =>
  (cb: (value: T) => void): (() => void) => {
    const listener = (_: unknown, value: T): void => cb(value)
    ipcRenderer.on(channel, listener)
    return () => void ipcRenderer.removeListener(channel, listener)
  }

const api: JarvisApi = {
  settings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (change) => ipcRenderer.invoke('settings:save', change),
  status: () => ipcRenderer.invoke('status:get'),
  heard: (h) => ipcRenderer.invoke('heard', h),
  names: () => ipcRenderer.invoke('names'),
  silence: () => ipcRenderer.invoke('silence'),
  enroll: (prints) => ipcRenderer.invoke('voice:save', prints),
  forgetVoice: () => ipcRenderer.invoke('voice:forget'),
  checkTikora: () => ipcRenderer.invoke('tikora:check'),
  pickFolder: () => ipcRenderer.invoke('pick:folder'),
  pickTikora: () => ipcRenderer.invoke('pick:tikora'),
  openNotificationAccess: () => ipcRenderer.invoke('notifications:access'),
  systemSpeak: (text, lang) => ipcRenderer.invoke('speak', text, lang),
  busy: (value) => ipcRenderer.send('busy', value),
  onReply: on('reply'),
  onListen: on('listen'),
  onStatus: on('status'),
  onSettings: on('settings'),
  onPlace: on('where'),
  place: () => ipcRenderer.invoke('where:get'),
  countdown: (now) => ipcRenderer.send('countdown', now),
  onLocked: on('locked')
}

contextBridge.exposeInMainWorld('jarvis', api)
