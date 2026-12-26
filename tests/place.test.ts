import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { normalise } from '../src/main/nlu/parse'
import { saidFolder } from '../src/main/actions/place'

vi.mock('electron', () => ({ app: { getPath: (n: string) => `/home/me/${n}` } }))

const root = mkdtempSync(join(tmpdir(), 'jarvis-place-'))
for (const d of ['Invoices', 'Projects/Logora', 'Jarvis'])
  mkdirSync(join(root, d), { recursive: true })
afterAll(() => rmSync(root, { recursive: true, force: true }))

const at = (text: string): Promise<string | null> => saidFolder(normalise(text), [root])

describe('where to save', () => {
  it.each([
    ['documents me save karo', '/home/me/documents'],
    ['डॉक्यूमेंट में सेव करो', '/home/me/documents'],
    ['डाउनलोड में रख दो', '/home/me/downloads'],
    ['save in downloads', '/home/me/downloads'],
    ['डेस्कटॉप पर सेव कर दो', '/home/me/desktop'],
    ['invoices folder me save kar do', join(root, 'Invoices')],
    ['जार्विस फोल्डर में सेव करो', join(root, 'Jarvis')],
    ['hey jarvis downloads me save karo', '/home/me/downloads'],
    ['logora wale folder me rakh do', join(root, 'Projects', 'Logora')]
  ])('%s', async (text, path) => expect(await at(text)).toBe(path))
  it('never guesses a folder', async () => {
    expect(await at('hanuman folder me save karo')).toBeNull()
    expect(await at('sab kaam save karo')).toBeNull()
  })
})
