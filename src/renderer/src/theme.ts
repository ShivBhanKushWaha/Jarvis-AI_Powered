export type Mode = 'SYSTEM' | 'LIGHT' | 'DARK'
export const THEME_KEY = 'jarvis-theme'

export const savedMode = (): Mode => {
  const saved = localStorage.getItem(THEME_KEY)
  return saved === 'LIGHT' || saved === 'DARK' ? saved : 'SYSTEM'
}

export const applyTheme = (mode: Mode = savedMode()): void => {
  const dark =
    mode === 'DARK' ||
    (mode === 'SYSTEM' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
