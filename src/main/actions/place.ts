import { app } from 'electron'
import { existsSync } from 'fs'
import { similar } from '../nlu/similar'
import { isWindows } from '../run'
import { findPath } from './files'

type Known = 'documents' | 'downloads' | 'desktop'
const KNOWN: [Known, RegExp][] = [
  ['documents', /^(documents?|dokyument\w*|dokument\w*|dakyument\w*|docs)$/],
  ['downloads', /^(downloads?|daunalod\w*|daunlod\w*|dawnalod\w*|daaunalod\w*)$/],
  ['desktop', /^(desktop|deskatap|deskatop|desktap)$/]
]
const DRIVE = /\b([a-z]|di|dee|si|see|sea|ee|ef) (?:drive|draiv|draaiv)\b/
const LETTER: Record<string, string> = {
  di: 'd',
  dee: 'd',
  si: 'c',
  see: 'c',
  sea: 'c',
  ee: 'e',
  ef: 'f'
}
const LITTLE =
  /^(me|mein|main|mai|par|pe|ke|ki|ka|ko|andar|vale|wale|wala|vala|jo|hai|is|iss|us|usme|isme|in|the|to|on|folder|foldar|pholdar|save|sev|seiv|karo|kar|kr|do|kardo|krdo|dena|rakho|rakh|rkh|put|it|sab|sabhi|all|file|files|fail|phail|kaam|sara|saara|new|nayi|naya|my|mere|mera|meri|everything|work|please|aur|and|wahan|vahan)$/

export const knownFolders = (): { name: string; path: string }[] =>
  KNOWN.map(([k]) => ({ name: k[0].toUpperCase() + k.slice(1), path: app.getPath(k) }))

/**
 * "Downloads me", "D drive ke projects folder me", "invoices folder": a folder that exists.
 * null: no place was said, or it was not found.
 */
export const saidFolder = async (text: string, roots: string[]): Promise<string | null> => {
  const drive = isWindows ? text.match(DRIVE)?.[1] : undefined
  const root = drive ? `${(LETTER[drive] ?? drive).toUpperCase()}:\\` : null
  if (root && !existsSync(root)) return null
  const words = text
    // His name at the start calls him; later in the sentence it is a folder.
    .replace(/^(hey |he )?jarvis\b(?! (folder|foldar|pholdar|fold))/, ' ')
    .replace(DRIVE, ' ')
    .split(' ')
    .filter((w) => w && !LITTLE.test(w))
  const known = KNOWN.find(([, re]) => words.some((w) => re.test(w)))
  const start = root ?? (known ? app.getPath(known[0]) : null)
  const rest = words.filter((w) => !known?.[1].test(w)).join(' ')
  if (!rest) return start
  const found = await findPath(rest, 'folder', start ? [start] : roots)
  // The wrong folder is worse than asking again.
  return found && similar(rest, found.name) >= 0.8 ? found.path : null
}
