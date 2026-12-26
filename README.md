# Jarvis

Offline voice assistant for Windows, macOS and Linux. Speak Hindi, English or Hinglish. No
AI, account or key is needed: speech recognition (Vosk) and the voice check run on your
computer.

- Computer: "Slack kholo", "Logora folder VS Code me kholo", "Google par ... search karo",
  "10 minute baad yaad dilana ki ...", volume, screenshot, screen lock.
- Messages: "Rahul ko Slack par message karo ki ...". Jarvis writes it and sends it after a yes.
- Notifications of other apps are announced, and read after a yes.
- Security: save your voice and only you can give commands. "Main ja raha hu" starts guard
  mode: a touch of the computer is questioned, then the screen locks. The voice check is a
  convenience, not a lock: a good recording can fool it.
- With [Tikora](https://github.com/ShivBhanKushWaha/Sk-Store/releases) installed: tickets,
  timesheet and attendance by voice. Every change is asked first (yes / no).

Press the microphone or `Ctrl+Shift+Space`, or switch on *Listen for "Jarvis"* in Settings.

Permissions: macOS needs Microphone, Accessibility (Slack messages) and Full Disk Access
(notifications). On Linux, typing into Slack needs an X11 session.

## Develop / build

```
npm install
npm run dev
npm test
npm run build:win | build:mac | build:linux
```

`npm run models` fetches the speech models (110 MB, not in git); dev and build run it.
Tikora Desktop has the same assistant built in (`src/main/jarvis` there): fixes in `nlu`,
`actions`, `brain.ts` and `voice` belong in both.
