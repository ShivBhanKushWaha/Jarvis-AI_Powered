import type { Phase } from '../voice/engine'

const LABELS: Record<Phase, string> = {
  LOADING: 'Getting ready…',
  IDLE: 'Tap to speak',
  READY: 'Just speak, I am listening',
  LISTENING: 'Listening…',
  HEARING: 'Listening…',
  THINKING: 'One moment…',
  SPEAKING: 'Tap to stop'
}

const Orb = (p: {
  phase: Phase
  level: number
  wake: boolean
  onPress: () => void
}): React.JSX.Element => {
  const label = p.phase === 'IDLE' && p.wake ? 'Say "Jarvis" or tap' : LABELS[p.phase]
  return (
    <div className="orb-area">
      <button
        className={`orb ${p.phase.toLowerCase()}`}
        style={{ '--level': p.level } as React.CSSProperties}
        onClick={p.onPress}
        aria-label={label}
      >
        <span className="ring outer" />
        <span className="ring inner" />
        <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
        </svg>
      </button>
      <p className="orb-label">{label}</p>
    </div>
  )
}

export default Orb
