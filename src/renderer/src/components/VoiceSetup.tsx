import { useState } from 'react'
import type { Status } from '../../../shared/types'
import type { Engine } from '../voice/engine'
import { voicePrint } from '../voice/speakerId'

const SENTENCES = [
  'Jarvis, main is laptop ka maalik hu aur roz isi par kaam karta hu.',
  'Aaj mujhe kaun kaun se ticket par kaam karna hai, zara batao.',
  'Meri attendance laga do aur Slack khol kar mera message bhej do.',
  'Please open my project folder and show me the timesheet for today.'
]

const VoiceSetup = (p: { engine: Engine; status: Status }): React.JSX.Element => {
  const [step, setStep] = useState(-1)
  const [note, setNote] = useState('')

  const run = async (): Promise<void> => {
    const prints: number[][] = []
    setNote('')
    let misses = 0
    while (prints.length < SENTENCES.length) {
      setStep(prints.length)
      const audio = await p.engine.record()
      const print = audio && (await voicePrint(audio).catch(() => null))
      if (print) {
        prints.push(print)
        setNote('')
      } else if (++misses < 3)
        setNote('I could not hear that well. Please say the same sentence again.')
      else {
        setStep(-1)
        setNote('Your voice was not saved. Check the microphone and try again.')
        return
      }
    }
    await window.jarvis.enroll(prints)
    setStep(-1)
    setNote('Your voice is saved. Jarvis now works only for you.')
  }

  if (step >= 0)
    return (
      <div className="card voice">
        <small>
          {step + 1} / {SENTENCES.length}: read this in your normal voice
        </small>
        <p className="sentence">{SENTENCES[step]}</p>
        {note && <p className="note">{note}</p>}
      </div>
    )
  return (
    <div className="card voice">
      <p>
        {p.status.voiceSaved
          ? 'Your voice is saved.'
          : 'Save your voice, so that nobody else can give Jarvis commands.'}
      </p>
      {note && <p className="note">{note}</p>}
      <div className="buttons">
        <button className="primary" onClick={() => void run()}>
          {p.status.voiceSaved ? 'Record again' : 'Save my voice'}
        </button>
        {p.status.voiceSaved && (
          <button onClick={() => void window.jarvis.forgetVoice()}>Delete</button>
        )}
      </div>
    </div>
  )
}

export default VoiceSetup
