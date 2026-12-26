import type { Settings } from '../../shared/types'
import type { Answer } from '../core'
import { names, ticketRef, tokenise } from '../nlu/parse'
import { line } from '../say'
import { ticketSkills } from './tickets'
import type { Skill } from './types'
import { workSkills } from './work'

const SKILLS: Record<string, Skill> = { ...ticketSkills, ...workSkills }

export const runSkill = async (id: string, text: string, settings: Settings): Promise<Answer> => {
  const tokens = tokenise(text)
  const set = new Set(tokens.map((t) => t.c))
  const said = names(tokens)
  const skill = SKILLS[id]
  if (!skill)
    return { line: line('Ye abhi nahi aata.', 'यह अभी नहीं आता।', 'I cannot do that yet.') }
  return skill({
    text,
    tokens,
    has: (...c) => c.every((x) => set.has(x)),
    names: said,
    // Without a number or a name, "ticket ki details" means the one of before.
    ticket: ticketRef(tokens) ?? (said ? { words: said } : { last: true }),
    settings
  })
}
