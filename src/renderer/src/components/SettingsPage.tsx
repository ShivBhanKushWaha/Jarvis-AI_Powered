import { useState } from 'react'
import type { Settings, Status } from '../../../shared/types'
import type { Engine } from '../voice/engine'
import PairList from './PairList'
import { Row, Toggle } from './Row'
import ThemeSwitch from './ThemeSwitch'
import VoiceSetup from './VoiceSetup'

const TIKORA: Record<Status['tikora'], string> = {
  UNKNOWN: 'Checking…',
  OK: 'Connected',
  MISSING: 'Not found. Choose its program or source folder.',
  ERROR: 'Could not connect'
}

const ACCESS_HINT: Record<string, string> = {
  win32: 'Turn on notification access in Windows Settings.',
  darwin: 'Turn on Jarvis under System Settings > Full Disk Access, then open Jarvis again.',
  linux: 'dbus-monitor was not found. Install the package "dbus".'
}

const SettingsPage = (p: {
  settings: Settings
  status: Status
  engine: Engine
}): React.JSX.Element => {
  const s = p.settings
  const save = (change: Partial<Settings>): void => void window.jarvis.saveSettings(change)
  const [name, setName] = useState(s.ownerName)
  const [keys, setKeys] = useState(s.shortcut)
  const [muted, setMuted] = useState(s.mutedApps.join(', '))
  const noVoice = !p.status.voiceSaved

  return (
    <main className="settings">
      <section>
        <h2>You</h2>
        <Row title="Name" hint="Jarvis uses this name in guard mode">
          <input
            aria-label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && save({ ownerName: name.trim() })}
          />
        </Row>
        <Row title="Reply language">
          <div className="segments">
            {(['HINGLISH', 'ENGLISH'] as const).map((l) => (
              <button
                key={l}
                className={s.language === l ? 'on' : ''}
                onClick={() => save({ language: l })}
              >
                {l === 'HINGLISH' ? 'Hindi' : 'English'}
              </button>
            ))}
          </div>
        </Row>
        <Row title="Theme">
          <ThemeSwitch />
        </Row>
      </section>

      <section>
        <h2>Listening</h2>
        <Toggle
          title="Listen without tapping"
          hint="While this window is in front, just speak. Tap the microphone to pause it."
          value={s.handsFree}
          onChange={(v) => save({ handsFree: v })}
        />
        <Toggle
          title='Listen for "Jarvis" everywhere'
          hint='Say "Jarvis" first, also while you work in other apps. The microphone stays open; your voice never leaves this computer.'
          value={s.wakeWord}
          onChange={(v) => save({ wakeWord: v })}
        />
        <Row
          title="Shortcut"
          hint={
            p.status.shortcutOk
              ? 'Press it anywhere and speak'
              : 'Another app uses this shortcut. Please type a different one.'
          }
        >
          <input
            aria-label="Shortcut"
            value={keys}
            onChange={(e) => setKeys(e.target.value)}
            onBlur={() => save({ shortcut: keys.trim() })}
          />
        </Row>
        <h3>My words</h3>
        <p className="hint">Correct names that Jarvis keeps hearing wrong.</p>
        <PairList
          items={s.corrections}
          fields={[
            { key: 'heard', label: 'Jarvis heard', need: true },
            { key: 'meant', label: 'You meant', need: true }
          ]}
          onChange={(corrections) => save({ corrections })}
        />
      </section>

      <section>
        <h2>Security</h2>
        <VoiceSetup engine={p.engine} status={p.status} />
        <Toggle
          title="Only my voice"
          hint="Commands in any other voice are refused"
          value={s.voiceLock && !noVoice}
          disabled={noVoice}
          onChange={(v) => save({ voiceLock: v })}
        />
        <Row
          title="Voice match strictness"
          hint="Lower it if Jarvis refuses you, raise it if he accepts others"
        >
          <input
            type="range"
            aria-label="Voice match strictness"
            min={0.35}
            max={0.75}
            step={0.05}
            value={s.voiceMatch}
            disabled={noVoice}
            onChange={(e) => save({ voiceMatch: Number(e.target.value) })}
          />
        </Row>
        <Row
          title="Attempts for an unknown voice"
          hint="Then the screen locks. Guard mode uses the same number (3 when this is off)."
        >
          <select
            aria-label="Attempts for an unknown voice"
            value={s.lockAfterStrangers}
            disabled={noVoice}
            onChange={(e) => save({ lockAfterStrangers: Number(e.target.value) })}
          >
            <option value={0}>Never lock</option>
            <option value={1}>1 attempt</option>
            <option value={2}>2 attempts</option>
            <option value={3}>3 attempts</option>
            <option value={5}>5 attempts</option>
          </select>
        </Row>
        <Row
          title="Automatic guard mode"
          hint='Or say "main ja raha hu". If somebody touches the computer, Jarvis asks who it is. Your own voice ends guard mode.'
        >
          <select
            aria-label="Automatic guard mode"
            value={s.autoGuardMinutes}
            disabled={noVoice}
            onChange={(e) => save({ autoGuardMinutes: Number(e.target.value) })}
          >
            <option value={0}>Off</option>
            <option value={1}>After 1 minute</option>
            <option value={2}>After 2 minutes</option>
            <option value={5}>After 5 minutes</option>
            <option value={10}>After 10 minutes</option>
          </select>
        </Row>
        <Toggle
          title="Lock at the first key in guard mode"
          hint="If somebody types or clicks instead of answering who they are, the screen locks at once."
          value={s.guardLockOnKey}
          disabled={noVoice}
          onChange={(v) => save({ guardLockOnKey: v })}
        />
      </section>

      <section>
        <h2>Tikora</h2>
        <Row
          title={TIKORA[p.status.tikora]}
          hint={p.status.tikoraText || 'For tickets, timesheet and attendance'}
        >
          <button onClick={() => void window.jarvis.checkTikora()}>Check</button>
          <button
            onClick={() =>
              void window.jarvis.pickTikora().then(async (path) => {
                if (!path) return
                await window.jarvis.saveSettings({ tikoraPath: path })
                await window.jarvis.checkTikora()
              })
            }
          >
            Choose
          </button>
        </Row>
      </section>

      <section>
        <h2>Notifications and messages</h2>
        <Toggle
          title="Announce new notifications"
          hint="Says only the app and the name; reads the text after you say yes"
          value={s.announceNotifications}
          onChange={(v) => save({ announceNotifications: v })}
        />
        {p.status.notifications === 'NO_ACCESS' && (
          <Row title="Permission needed" hint={ACCESS_HINT[p.status.platform]}>
            {p.status.platform !== 'linux' && (
              <button onClick={() => void window.jarvis.openNotificationAccess()}>Open</button>
            )}
          </Row>
        )}
        <Row title="Except these apps" hint="Separate with commas">
          <input
            aria-label="Except these apps"
            value={muted}
            onChange={(e) => setMuted(e.target.value)}
            onBlur={() =>
              save({
                mutedApps: muted
                  .split(',')
                  .map((a) => a.trim())
                  .filter(Boolean)
              })
            }
          />
        </Row>
        <h3>Contacts</h3>
        <p className="hint">
          WhatsApp needs the number with country code (91...). Slack only when the name differs.
        </p>
        <PairList
          items={s.contacts}
          fields={[
            { key: 'name', label: 'Name', need: true },
            { key: 'slack', label: 'Slack name' },
            { key: 'phone', label: 'Phone' }
          ]}
          onChange={(contacts) => save({ contacts })}
        />
      </section>

      <section>
        <h2>Folders</h2>
        <p className="hint">Jarvis looks for files and folders in these places.</p>
        {s.roots.map((r) => (
          <div className="pair" key={r}>
            <span>{r}</span>
            <button
              className="link"
              onClick={() => save({ roots: s.roots.filter((x) => x !== r) })}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          onClick={() =>
            void window.jarvis
              .pickFolder()
              .then((f) => f && !s.roots.includes(f) && save({ roots: [...s.roots, f] }))
          }
        >
          Add folder
        </button>
      </section>

      <section>
        <h2>More</h2>
        {p.status.platform !== 'linux' && (
          <Toggle
            title="Start with the computer"
            value={s.startWithComputer}
            onChange={(v) => save({ startWithComputer: v })}
          />
        )}
        <Row
          title="Ask AI for open questions"
          hint="Uses your own Claude Code or Codex login. The question is sent to that company."
        >
          <select
            aria-label="Ask AI for open questions"
            value={s.ai}
            onChange={(e) => save({ ai: e.target.value as Settings['ai'] })}
          >
            <option value="OFF">Off</option>
            <option value="CLAUDE">Claude Code</option>
            <option value="CODEX">Codex</option>
          </select>
        </Row>
      </section>
    </main>
  )
}

export default SettingsPage
