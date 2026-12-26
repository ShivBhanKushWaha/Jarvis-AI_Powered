import { shell } from 'electron'
import type { Contact } from '../../shared/types'
import { bestMatch } from '../nlu/similar'
import { sleep } from '../run'
import { findApp, openApp } from './apps'
import { paste, press, waitForFront } from './keys'

export type ChatApp = 'slack' | 'whatsapp'

export const contactFor = (said: string, contacts: Contact[]): Contact | null =>
  bestMatch(said, contacts, (c) => c.name)

const toFront = async (app: ChatApp): Promise<void> => {
  const found = await findApp(app)
  if (!found) throw new Error(`${app} is not installed`)
  await openApp(found)
  if (!(await waitForFront(app))) throw new Error(`${app} did not open`)
}

/**
 * Writes the message into the chat WITHOUT sending it, so that the person can see on the
 * screen who it goes to. sendDraft() sends it after a yes.
 */
export const draft = async (app: ChatApp, to: Contact, text: string): Promise<void> => {
  if (app === 'whatsapp') {
    const phone = (to.phone ?? '').replace(/\D/g, '')
    if (!phone) throw new Error('NO_PHONE')
    await shell.openExternal(`whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`)
    if (!(await waitForFront('whatsapp'))) throw new Error('whatsapp did not open')
    await sleep(1500)
    return
  }
  await toFront('slack')
  await sleep(500)
  await press('slack', 'quickSwitch')
  await sleep(600)
  await paste('slack', to.slack || to.name)
  await sleep(1500)
  await press('slack', 'enter')
  await sleep(1200)
  await paste('slack', text)
}

export const sendDraft = async (app: ChatApp): Promise<void> => {
  await toFront(app)
  await sleep(400)
  await press(app, 'enter')
}
