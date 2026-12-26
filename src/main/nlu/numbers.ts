import { knownProject } from './projects'
import { roman } from './roman'

const HI_LETTERS: Record<string, string> = {
  ए: 'a',
  बी: 'b',
  सी: 'c',
  डी: 'd',
  ई: 'e',
  एफ: 'f',
  जी: 'g',
  एच: 'h',
  आई: 'i',
  जे: 'j',
  के: 'k',
  एल: 'l',
  एम: 'm',
  एन: 'n',
  ओ: 'o',
  पी: 'p',
  क्यू: 'q',
  आर: 'r',
  एस: 's',
  टी: 't',
  यू: 'u',
  वी: 'v',
  डब्ल्यू: 'w',
  डब्लू: 'w',
  एक्स: 'x',
  वाई: 'y',
  जेड: 'z',
  ज़ेड: 'z'
}

/** 0 to 99, one word each. */
const HI_NUMBERS =
  'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(
    ' '
  )
const EN_SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  )
const EN_TENS: Record<string, number> = Object.fromEntries(
  'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, i * 10 + 20])
)
const HI_TENS: Record<string, number> = {
  ट्वेंटी: 20,
  थर्टी: 30,
  फोर्टी: 40,
  फिफ्टी: 50,
  सिक्सटी: 60,
  सेवेंटी: 70,
  एट्टी: 80,
  नाइंटी: 90
}
/** Typed Hinglish numbers. "do", "ek" and "saath" are also other words. */
const ROMAN_NUMBERS: Record<string, number> = {
  ...Object.fromEntries(
    HI_NUMBERS.map((w, i): [string, number] => [roman(w), i]).filter(
      ([w, i]) => i > 10 && w !== 'sath'
    )
  ),
  shunya: 0,
  jiro: 0,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  pandrah: 15,
  bees: 20,
  tees: 30,
  chalis: 40,
  pachas: 50,
  sattar: 70,
  assi: 80,
  nabbe: 90
}
const NUMBERS = new Map<string, number>([
  ...Object.entries(ROMAN_NUMBERS),
  ...HI_NUMBERS.map((w, i): [string, number] => [w, i]),
  ...EN_SMALL.map((w, i): [string, number] => [w, i]),
  ...Object.entries({
    पाँच: 5,
    छः: 6,
    छे: 6,
    पन्द्रह: 15,
    जीरो: 0,
    ज़ीरो: 0,
    वन: 1,
    थ्री: 3,
    फाइव: 5,
    सिक्स: 6,
    सेवन: 7,
    एट: 8,
    नाइन: 9,
    टेन: 10,
    इलेवन: 11,
    ट्वेल्व: 12
  })
])
NUMBERS.delete('ek')
NUMBERS.delete('एक')
NUMBERS.delete('दो')

const HUNDRED = /^(hundred|hundreds|sau|सौ|हंड्रेड|हन्ड्रेड)$/
const THOUSAND = /^(thousand|hazaar|hazar|hajar|हज़ार|हजार|थाउजेंड)$/
const DOUBLE = /^(double|dabal|डबल)$/
const UNIT = /^(minute|minutes|min|minat|मिनट|hour|hours|ghante|ghanta|घंटे|घंटा|घंटों|baje|बजे)$/i

/** Number words that are also normal words ("kar do", "move to"): only in the right place. */
const HALF_SURE: Record<string, number> = { दो: 2, एक: 1, do: 2, ek: 1, टू: 2, फोर: 4 }
const RARELY: Record<string, number> = { to: 2, too: 2, for: 4, oh: 0, o: 0, ओ: 0 }
const NUMBER_WORD = /^(ticket|टिकट|number|nambar|नंबर)$/
/** After "to" or "for" one of these follows, or nothing, when a number was said. */
const AFTER_NUMBER = /^(ticket|टिकट|number|नंबर|ka|ki|ke|ko|par|pe|का|की|के|को|पर|status|स्टेटस)$/
/** "Kar do", "bata do": this "do" belongs to the verb. */
const VERB =
  /^(kar|kr|bata|laga|khol|dikha|daal|dal|rakh|de|bhej|likh|bana|bhar|suna|कर|बता|लगा|खोल|दिखा|डाल|रख|दे|भेज|लिख|बना|भर|सुना)$/
/** Between a project and its ticket number: "kaveri ka number 2". */
const BETWEEN = /^(ka|ki|ke|का|की|के|number|nambar|नंबर|ticket|टिकट|project|प्रोजेक्ट|wala|वाला|no)$/

interface Piece {
  digits: string
  /** One digit said by itself can go on: "one zero two". */
  one: boolean
  spoken: boolean
}

/** The number words from this place on: "zero zero two", "ek sau do", "one hundred and two". */
const readNumbers = (
  words: string[],
  from: number,
  named: boolean
): { numbers: string[]; next: number } | null => {
  const pieces: Piece[] = []
  let at = from
  let open = false

  const sure = (w: string | undefined): number | undefined =>
    w === undefined ? undefined : NUMBERS.get(w)
  const tens = (w: string | undefined): number | undefined =>
    w === undefined ? undefined : (EN_TENS[w] ?? HI_TENS[w])
  const big = (w: string | undefined): number =>
    HUNDRED.test(w ?? '') ? 100 : THOUSAND.test(w ?? '') ? 1000 : 0
  const unsure = (i: number, inside: boolean): number | undefined => {
    const w = words[i]
    const next = words[i + 1]
    if (w in HALF_SURE) {
      if (inside) {
        const last: Piece | undefined = pieces[pieces.length - 1]
        return open || named || (last?.spoken && last.one && /[टफ]/.test(w))
          ? HALF_SURE[w]
          : undefined
      }
      if (UNIT.test(next ?? '') || NUMBER_WORD.test(words[i - 1] ?? '')) return HALF_SURE[w]
      if (VERB.test(words[i - 1] ?? '')) return undefined
      if (big(next) || sure(next) === 0 || (next !== undefined && DOUBLE.test(next)))
        return HALF_SURE[w]
      if (/^(number|nambar|नंबर)$/.test(next ?? '')) return HALF_SURE[w]
      if (
        /^(ek|एक)$/.test(w) &&
        /^(naya|nayi|new|aur|bug|ticket|नया|नयी|और|बग|टिकट)$/.test(next ?? '')
      )
        return undefined
      return named ? HALF_SURE[w] : undefined
    }
    if (w in RARELY) {
      const ends = next === undefined || AFTER_NUMBER.test(next)
      if (/^(oh|o|ओ)$/.test(w))
        return inside &&
          (sure(next) !== undefined || (next ?? '') in HALF_SURE || /^(to|too)$/.test(next ?? ''))
          ? 0
          : undefined
      if (!inside && (UNIT.test(next ?? '') || NUMBER_WORD.test(words[i - 1] ?? '')))
        return RARELY[w]
      return ends && (inside ? open : named) ? RARELY[w] : undefined
    }
    return undefined
  }
  /** Below one hundred: "twenty five", "pachchis", "2". */
  const small = (i: number, inside = pieces.length > 0): { n: number; next: number } | null => {
    const t = tens(words[i])
    if (t !== undefined) {
      const n = sure(words[i + 1])
      return n !== undefined && n > 0 && n < 10 ? { n: t + n, next: i + 2 } : { n: t, next: i + 1 }
    }
    const n = /^\d{1,2}$/.test(words[i] ?? '')
      ? Number(words[i])
      : (sure(words[i]) ?? unsure(i, inside))
    return n === undefined ? null : { n, next: i + 1 }
  }

  while (at < words.length) {
    const w = words[at]
    if (DOUBLE.test(w)) {
      const n = sure(words[at + 1]) ?? HALF_SURE[words[at + 1] ?? '']
      if (n === undefined || n > 9) break
      pieces.push({ digits: `${n}${n}`, one: true, spoken: true })
      open = true
      at += 2
      continue
    }
    if (/^\d{3,}$/.test(w)) {
      pieces.push({ digits: w, one: false, spoken: false })
      at++
      continue
    }
    const first = big(w) ? { n: 1, next: at } : small(at)
    if (!first) break
    if (big(words[first.next])) {
      let total = 0
      let part: { n: number; next: number } | null = first
      let size = Infinity
      while (part && big(words[part.next]) && big(words[part.next]) < size) {
        size = big(words[part.next])
        total += part.n * size
        at = part.next + 1
        open = true
        const and = /^(and|aur|और|एंड)$/.test(words[at] ?? '') ? 1 : 0
        part = small(at + and, true)
      }
      if (part && total) {
        total += part.n
        at = part.next
      }
      pieces.push({ digits: String(total), one: false, spoken: true })
      continue
    }
    const literal = /^\d+$/.test(w)
    if (first.n === 0) open = true
    pieces.push({
      digits: literal ? w : String(first.n),
      one: first.n < 10 && tens(w) === undefined,
      spoken: !literal
    })
    at = first.next
  }
  if (!pieces.length) return null

  const last = UNIT.test(words[at] ?? '') && pieces.length > 1 ? pieces.pop() : undefined
  const numbers: string[] = []
  let before: Piece | null = null
  for (const p of pieces) {
    const joins =
      before &&
      before.one &&
      p.digits.length <= 2 &&
      (/^0/.test(numbers[numbers.length - 1]) || (before.spoken && p.spoken))
    if (joins) numbers[numbers.length - 1] += p.digits
    else numbers.push(p.digits)
    before = p
  }
  if (last) numbers.push(last.digits)
  return { numbers, next: at }
}

/**
 * Joins spelled letters and numbers: "सी एल एम ए दो" -> "clma 2", "v s code" -> "vscode",
 * "ek sau do" -> "102", "zero zero two" -> "002".
 * Runs on the words as heard, before they are put into Roman spelling.
 */
export const joinSpelled = (text: string): string => {
  const words = text
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[,?!।"]|\.(?=\s|$)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const letter = (w: string | undefined): string | null =>
    !w ? null : (HI_LETTERS[w] ?? (/^[a-z]\.?$/.test(w) ? w[0] : null))
  const isNamed = (i: number): boolean => {
    let j = i - 1
    while (j >= 0 && i - j < 4 && BETWEEN.test(words[j])) j--
    return j >= 0 && knownProject(roman(words[j])).length > 0
  }
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    let run = ''
    let j = i
    while (letter(words[j]) !== null) run += letter(words[j++])
    // "के" and "ए" are also normal words: a run of one letter is not a spelled name.
    if (run.length > 1) {
      if (/^(code|कोड)$/.test(words[j] ?? '') && /vs$/.test(run)) {
        if (run.length > 2) out.push(run.slice(0, -2))
        out.push('vscode')
        i = j
        continue
      }
      out.push(run)
      i = j - 1
      continue
    }
    const spelled =
      /^[a-z]{2,}$/.test(out[out.length - 1] ?? '') && letter(words[i - 1] ?? '') !== null
    const n = readNumbers(words, i, spelled || isNamed(i))
    if (n) {
      out.push(...n.numbers)
      i = n.next - 1
    } else out.push(words[i])
  }
  return out.join(' ')
}
