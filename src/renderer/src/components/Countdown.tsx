import { useEffect, useState } from 'react'

/** Shown before the computer is switched off; stays at 5 while Jarvis is still talking. */
const Countdown = (p: { title: string; message: string; until: number }): React.JSX.Element => {
  const left = (): number => Math.min(5, Math.max(0, Math.ceil((p.until - Date.now()) / 1000)))
  const [n, setN] = useState(left)
  useEffect(() => {
    const t = setInterval(() => setN(left()), 200)
    return () => clearInterval(t)
  })
  return (
    <div className="countdown-back">
      <div className="countdown" role="dialog" aria-modal="true" aria-label={p.message}>
        <h2>{p.message}</h2>
        <p>Your open work is saved first.</p>
        <strong role="timer">{n}</strong>
        <div className="buttons">
          <button onClick={() => window.jarvis.countdown(true)}>{p.title} now</button>
          <button className="primary" onClick={() => window.jarvis.countdown(false)}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

export default Countdown
