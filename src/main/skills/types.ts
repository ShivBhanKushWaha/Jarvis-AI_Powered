import type { Settings } from '../../shared/types'
import type { Answer } from '../core'
import type { TicketRef, Token } from '../nlu/parse'

export interface Said {
  text: string
  tokens: Token[]
  /** Ideas in the sentence. */
  has: (...c: string[]) => boolean
  /** Words that are neither a command nor a filler: usually names. */
  names: string
  /** The ticket that was meant; words of its title when there is no number. */
  ticket: TicketRef
  settings: Settings
}
export type Skill = (s: Said) => Promise<Answer>
