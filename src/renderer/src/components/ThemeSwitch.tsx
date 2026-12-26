import { useEffect, useState } from 'react'

import { applyTheme, savedMode, THEME_KEY, type Mode } from '../theme'

const NAMES: Record<Mode, string> = { SYSTEM: 'System', LIGHT: 'Light', DARK: 'Dark' }

const ThemeSwitch = (): React.JSX.Element => {
  const [mode, setMode] = useState<Mode>(savedMode)
  useEffect(() => {
    localStorage.setItem(THEME_KEY, mode)
    applyTheme(mode)
  }, [mode])
  return (
    <div className="segments">
      {(Object.keys(NAMES) as Mode[]).map((m) => (
        <button key={m} className={m === mode ? 'on' : ''} onClick={() => setMode(m)}>
          {NAMES[m]}
        </button>
      ))}
    </div>
  )
}

export default ThemeSwitch
