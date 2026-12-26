import { useEffect, useRef, useState } from 'react'
import type { Place, Reply, Settings, Status } from '../../shared/types'
import Countdown from './components/Countdown'
import Orb from './components/Orb'
import SettingsPage from './components/SettingsPage'
import { createEngine, type Engine, type Phase } from './voice/engine'
import { beep } from './voice/beep'
import { loadModels } from './voice/recogniser'
import { applyTheme } from './theme'

interface Entry {
  id: number
  mine: boolean
  /** Heard, not typed: it can be corrected. */
  spoken?: boolean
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
  const [place, setPlace] = useState<Place>('HIDDEN')
  /** A sentence that was heard wrong and is being corrected. */
  const [fixing, setFixing] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const nextId = useRef(1)
  const typed = useRef(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const add = (e: Omit<Entry, 'id'>): void =>
      setEntries((all) => [...all, { ...e, id: nextId.current++ }].slice(-KEEP))
    const made = createEngine({
      onPhase: (p) => {
        setPhase(p)
        window.jarvis.busy(p !== 'IDLE' && p !== 'READY')
      },
      onLevel: setLevel,
      onPartial: setPartial,
      onHeard: (t) => {
        setPartial('')
        setQuestion(false)
        setError('')
        add({ mine: true, text: t, spoken: !typed.current })
        typed.current = false
      },
      onReply: (r: Reply) => {
        add({ mine: false, text: r.show, list: r.list })
        setQuestion(!!r.yesNo)
      },
      onError: setError
    })
    const showSettings = (s: Settings): void => {
      setSettings(s)
      made.setNeedPrint(s.voiceLock)
    }
    const showStatus = (s: Status): void => {
      setStatus({ ...s })
      // Guard mode has to recognise the owner even when the voice lock is off.
      if (s.guard) made.setNeedPrint(true)
      else void window.jarvis.settings().then((x) => made.setNeedPrint(x.voiceLock))
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const themeChanged = (): void => applyTheme()
    applyTheme()
    media.addEventListener('change', themeChanged)
    const off = [
      window.jarvis.onSettings(showSettings),
      window.jarvis.onStatus(showStatus),
      window.jarvis.onReply((r) => void made.announce(r)),
      window.jarvis.onListen(() => {
        beep()
        made.listen()
      }),
      window.jarvis.onPlace(setPlace),
      window.jarvis.onLocked((v) => made.setLocked(v))
    ]
    void window.jarvis.settings().then((s) => {
      showSettings(s)
      setEngine(made)
      window.jarvis.busy(false)
    })
    void window.jarvis.status().then(showStatus)
    void window.jarvis.place().then(setPlace)
    // Load the speech models ahead, so that the first command is quick.
    loadModels().catch((e) => setError(`The speech model did not load: ${e?.message ?? e}`))
    return () => {
      off.forEach((f) => f())
      media.removeEventListener('change', themeChanged)
      made.stop()
    }
  }, [])

  const handsFree = settings?.handsFree
  const wakeWord = settings?.wakeWord
  useEffect(() => {
    if (!engine) return
    const here = !!handsFree && place !== 'HIDDEN' && page === 'TALK'
    engine.setOpen(here && place === 'FRONT' ? 'ALL' : here || wakeWord ? 'NAME' : 'NO')
  }, [engine, handsFree, wakeWord, place, page])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [entries, partial, page])

  if (!settings || !status || !engine) return <div className="app" />

  const say = (t: string): void => {
    setQuestion(false)
    typed.current = true
    void engine.type(t)
  }
  const press = (): void => {
    if (phase === 'IDLE') engine.listen()
    else if (phase === 'READY') engine.pause()
    else engine.stop()
  }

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
      {status.countdown && <Countdown {...status.countdown} />}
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
                {e.spoken && (
                  <button
                    className="link fix"
                    onClick={() => {
                      setFixing(e.text)
                      setText(e.text)
                      input.current?.focus()
                    }}
                  >
                    Heard wrong? Correct it
                  </button>
                )}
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
            <Orb
              phase={phase}
              level={level}
              wake={settings.wakeWord || (settings.handsFree && place === 'SHOWN')}
              onPress={press}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const meant = text.trim()
                if (!meant) return
                // Remembered: the same mishearing means the right thing next time.
                if (fixing && fixing !== meant)
                  void window.jarvis.saveSettings({
                    corrections: [
                      ...settings.corrections.filter((c) => c.heard !== fixing),
                      { heard: fixing, meant }
                    ]
                  })
                setFixing('')
                say(meant)
                setText('')
              }}
            >
              <input
                aria-label="Type a command"
                ref={input}
                placeholder={fixing ? 'Type what you really said' : 'Type here'}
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
