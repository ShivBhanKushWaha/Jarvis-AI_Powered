# Jarvis

Offline voice assistant for Windows, macOS and Linux. Speak Hindi, English or Hinglish. No
AI, account or key is needed: speech recognition (Vosk) and the voice check run on your
computer.

- CodeSentinel (through Tikora): "Logora ka scan karo", "scan ka result batao".
- Computer: "Slack kholo", "Logora folder VS Code me kholo", "Google par ... search karo",
  "10 minute baad yaad dilana ki ...", volume, screenshot, screen lock.
- Messages: "Rahul ko Slack par message karo ki ...". Jarvis writes it and sends it after a yes.
- Notifications of other apps are announced, and read after a yes.
- Security: save your voice and only you can give commands. "Main ja raha hu" (or 1 to 10 idle
  minutes) starts guard mode: whoever touches the computer is asked who they are. A strange
  voice has 1 to 5 attempts, no answer or a key press locks the screen at once. The voice
  check is a convenience, not a lock: a good recording can fool it.
- "Shut off my system" locks the screen at once. "Shut down my system" counts down 5 seconds
  ("ruko" stops it), saves open work (VS Code, JetBrains, Office and others) and switches the
  computer off, never by force. Files are saved where they already are; for a new file Jarvis
  asks where ("Downloads me", "D drive ke projects folder me") and under which name. When
  something cannot be saved he asks first. "Sab kaam save karo" saves without the shutdown.
- With [Tikora](https://github.com/ShivBhanKushWaha/Sk-Store/releases) installed, everything
  its MCP server can do: ticket details, comments, new tickets, assign, priority, due dates,
  overdue / high / bug lists, tickets per project, a review of the account, timesheet,
  overtime, leave, attendance, sprints, merge requests, and approvals for managers. VelocityX
  decides what an account may do. Every change is asked first (yes / no).

While his window is in front, Jarvis listens without a tap. *Listen for "Jarvis" everywhere*
in Settings does it in every app; `Ctrl+Shift+Space` works always. "Heard wrong? Correct it"
under a sentence teaches him the right words.

Permissions: macOS needs Microphone, Accessibility (Slack messages) and Full Disk Access
(notifications). On Linux, typing into Slack and saving open work need xdotool and an X11 session.

## Develop / build

```
npm install
npm run dev
npm test
npm run build:win | build:mac | build:linux
```

`npm run models` fetches the speech models (110 MB, not in git); dev and build run it.
Tikora Desktop has the same assistant built in (`src/main/jarvis` there): fixes in `nlu`,
`actions`, `skills`, `brain.ts` and `voice` belong in both. New commands also go into
`voice/phrases.ts`: the speech engine expects those words.
