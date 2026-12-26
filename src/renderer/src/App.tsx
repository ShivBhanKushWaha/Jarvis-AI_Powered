import { useEffect, useRef, useState } from 'react'
import type { Reply, Settings, Status } from '../../shared/types'
import Orb from './components/Orb'
import SettingsPage from './components/SettingsPage'
import { applyTheme } from './theme'
import { createEngine, type Engine, type Phase } from './voice/engine'
import { beep } from './voice/beep'
import { loadModels } from './voice/recogniser'

interface Entry {
  id: number
  mine: boolean
  text: string
  list?: string[]
}

const SUGGESTIONS = ['Aaj kya kaam karna hai', 'Timesheet me kya hai', 'Slack kholo', 'Help']
const KEEP = 60

const App = (): React.JSX.Element => {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [phase, setPhase] = useState<Phase>('IDLE')
  const [level, setLevel] = useState(0)
  const [partial, setPartial] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [question, setQuestion] = useState(false)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [page, setPage] = useState<'TALK' | 'SETTINGS'>('TALK')
  const nextId = useRef(1)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const add = (e: Omit<Entry, 'id'>): void =>
      setEntries((all) => [...all, { ...e, id: nextId.current++ }].slice(-KEEP))
    const made = createEngine({
      onPhase: setPhase,
      onLevel: setLevel,
      onPartial: setPartial,
      onHeard: (t) => {
        setPartial('')
        setQuestion(false)
        setError('')
        add({ mine: true, text: t })
      },
      onReply: (r: Reply) => {
        add({ mine: false, text: r.show, list: r.list })
        setQuestion(!!r.yesNo)
      },
      onError: setError
    })
    const showSettings = (s: Settings): void => {
      setSettings(s)
      made.setWakeWord(s.wakeWord)
      made.setNeedPrint(s.voiceLock)
    }
    const showStatus = (s: Status): void => {
      setStatus({ ...s })
      // Guard mode has to recognise the owner even when the voice lock is off.
      if (s.guard) made.setNeedPrint(true)
      else void window.jarvis.settings().then((x) => made.setNeedPrint(x.voiceLock))
    }
    const off = [
      window.jarvis.onSettings(showSettings),
      window.jarvis.onStatus(showStatus),
      window.jarvis.onReply((r) => void made.announce(r)),
      window.jarvis.onListen(() => {
        beep()
        made.listen()
      }),
      window.jarvis.onLocked((v) => made.setLocked(v))
    ]
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const themeChanged = (): void => applyTheme()
    applyTheme()
    media.addEventListener('change', themeChanged)
    void window.jarvis.settings().then((s) => {
      showSettings(s)
      setEngine(made)
    })
    void window.jarvis.status().then(showStatus)
    // Load the speech models ahead, so that the first command is quick.
    loadModels().catch((e) => setError(`The speech model did not load: ${e?.message ?? e}`))
    return () => {
      off.forEach((f) => f())
      media.removeEventListener('change', themeChanged)
      made.stop()
    }
  }, [])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [entries, partial, page])

  if (!settings || !status || !engine) return <div className="app" />

  const say = (t: string): void => {
    setQuestion(false)
    void engine.type(t)
  }
  const press = (): void => (phase === 'IDLE' ? engine.listen() : engine.stop())

  return (
    <div className="app">
      <header>
        <h1>Jarvis</h1>
        {status.guard && <span className="badge">Guard mode</span>}
        <button
          className="link"
          onClick={() => {
            engine.stop()
            setPage(page === 'TALK' ? 'SETTINGS' : 'TALK')
          }}
        >
          {page === 'TALK' ? 'Settings' : 'Back'}
        </button>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {page === 'SETTINGS' ? (
        <SettingsPage settings={settings} status={status} engine={engine} />
      ) : (
        <>
          <main className="talk" aria-live="polite">
            {!entries.length && (
              <div className="empty">
                <p>Speak in Hindi, English or Hinglish. For example:</p>
                {SUGGESTIONS.map((x) => (
                  <button key={x} onClick={() => say(x)}>
                    {x}
                  </button>
                ))}
              </div>
            )}
            {entries.map((e) => (
              <div key={e.id} className={`entry ${e.mine ? 'mine' : ''}`}>
                <p>{e.text}</p>
                {!!e.list?.length && (
                  <ul>
                    {e.list.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {question && (
              <div className="buttons">
                <button className="primary" onClick={() => say('haan')}>
                  Yes
                </button>
                <button onClick={() => say('nahi')}>No</button>
              </div>
            )}
            {partial && <div className="entry mine partial">{partial}</div>}
            <div ref={end} />
          </main>
          <footer>
            <Orb phase={phase} level={level} wake={settings.wakeWord} onPress={press} />
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!text.trim()) return
                say(text.trim())
                setText('')
              }}
            >
              <input
                aria-label="Type a command"
                placeholder="Type here"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button className="primary" disabled={!text.trim()}>
                Send
              </button>
            </form>
          </footer>
        </>
      )}
    </div>
  )
}

export default App
