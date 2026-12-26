/** Ideas Jarvis knows, and every way people say them (Hindi words in Roman spelling). */
export const CONCEPTS: Record<string, string> = {
  OPEN: 'open opan open khol kholo kholna kholiye kholdo khole kholkar kolo opening start launch chalu lanch',
  CLOSE: 'close klos band bandh bund quit exit hatao',
  PLAY: 'play ple chala chalao chalaao bajao baja sunao',
  PAUSE: 'pause paus poz roko rok',
  NEXT: 'next agla agli nekst',
  PREVIOUS: 'previous pichla pichhla pichli pichhli',
  SEARCH: 'search sarch serch surch dhundo dhundho dhoondo dhoondho dhundh khojo khoj find',
  SEND: 'send bhejo bhej bhejna bhejiye bhejdo',
  MESSAGE: 'message messages mesej maisej msg sandesh messege',
  REPLY: 'reply riplai riplay ripley jawab javab jawaab uttar',
  NOTIFICATION: 'notification notifications notifikeshan notifikeshans alert alerts suchna',
  ATTENDANCE: 'attendance attendants attendant hajiri haziri haajiri upasthiti attendence',
  TIMESHEET: 'timesheet timesheets',
  TICKET: 'ticket tickets tikat tikit tikata',
  WORK: 'work kaam task tasks tasks kaamo works job',
  TODAY: 'today aaj todays',
  YESTERDAY: 'yesterday kal',
  STATUS: 'status stetas states stetus sthiti haal stats',
  MOVE: 'move muv mov dalo daalo daal dal change badlo badal badlo shift chenj daldo',
  COMMENT: 'comment kament coment tippani komment',
  WRITE: 'write likho likh likhna likhdo note add ad jodo log',
  FILL: 'fill bharo bhar bhardo bharna phil bhariye update apdet',
  MARK: 'mark lagao laga lagado lagana lagaiye register',
  HOUR: 'hour hours ghanta ghante ghanton ghnta',
  MINUTE: 'minute minutes minat minaton min',
  AFTER: 'after baad bad later',
  OCLOCK: 'baje oclock',
  REMIND: 'remind reminder rimaindar rimaind',
  LOCK: 'lock lok lak locked taala',
  SCREEN: 'screen skrin iskrin laptop computer laiptop kampyutar kamputar system pc',
  SHOT: 'screenshot',
  TIME: 'time taim samay baja vakt waqt',
  DATE: 'date det tarikh taarikh tareekh',
  BATTERY: 'battery baitari baitri charge charging',
  VOLUME: 'volume volyum volium awaaz avaj avaz aavaz sound saund',
  UP: 'up badhao badha badhaao increase tez zyada jyada loud',
  DOWN: 'down ghatao ghata decrease dhima dhire dheema',
  MUTE: 'mute myut miyut',
  FOLDER: 'folder foldar fildar directory project projekt',
  FILE: 'file fail',
  VSCODE: 'vscode',
  GUARD: 'guard gard nazar najar pehra pahra nigrani',
  ON: 'on chaalu',
  OFF: 'off',
  HELP: 'help madad halp',
  YOUTUBE: 'youtube yutyub yutub yutube',
  GOOGLE: 'google gugal gugl gugle',
  WHATSAPP: 'whatsapp vhatsaip vatsaip vhatsap vatsap vhatsep whatsup',
  SLACK: 'slack slaik slek slak flack flak slaick',
  REVIEW: 'review rivyu rivyoo riviu',
  CLIENT: 'client klaint claint',
  DONE: 'done complete kamplit completed khatam closed poora pura finish finished dan',
  HOLD: 'hold hold',
  APPROVED: 'approved approve apruv apruvd',
  BACKLOG: 'backlog bailog beklog',
  PROGRESS: 'progress progres pragres pragati shuru',
  TODO: 'todo',
  WHAT: 'what kya kaun kaunsa kaunsi kitna kitne kitni which how',
  READ: 'read padho padh padhkar padhke sunaao batao bata bataiye bataao tell show dikhao dikha dikhaiye dikhaao check chek dekho dekh',
  COMING: 'aaya aayi aaye aya aye',
  IT: 'isko ise iska iski isme this it usko uska uski ispar',
  THIS_ANSWER: 'answer'
}

/** Words that carry no meaning for a command. */
export const FILLERS = new Set(
  (
    'jarvis jarves jarvish javis hey hello he are arre sun suno please pliz zara bhai sir ji the a an my mera meri mere mujhe ' +
    'main mein me ko ka ki ke se par pe on in for of to at is are am hai hain ho tha thi kar karo karna karke kardo kariye do ' +
    'de dena dijiye lo raha rahe rahi ab abhi now all sab and aur phir then will would can could you i we hoon hun wala wali ' +
    'wale vala vali vale naam name some tum aap apna apni apne ek bhi hi to toh na liye app aip aiplikeshan application website vebsait site sait number nambar tak'
  ).split(' ')
)

export const YES =
  /^(haan|han|ha|haa|hanji|yes|yeah|yep|yup|ya|ok|okay|oke|thik|theek|sahi|bilkul|sure|confirm|zarur|jarur|yas)$/
export const NO =
  /^(nahi|nahin|nahii|na|naa|no|nah|nope|mat|cancel|kainsal|ruko|rehne|rahne|chhodo|stop|dont)$/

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

const HI_NUMBERS =
  'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास'.split(
    ' '
  )
const HI_NUMBER_MAP: Record<string, number> = {
  ...Object.fromEntries(HI_NUMBERS.map((w, i) => [w, i])),
  पाँच: 5,
  छः: 6,
  छे: 6,
  जीरो: 0,
  ज़ीरो: 0,
  वन: 1,
  टू: 2,
  थ्री: 3,
  फोर: 4,
  फाइव: 5,
  सिक्स: 6,
  सेवन: 7,
  एट: 8,
  नाइन: 9,
  टेन: 10,
  साठ: 60,
  सत्तर: 70,
  अस्सी: 80,
  नब्बे: 90,
  सौ: 100
}
const EN_NUMBERS: Record<string, number> = Object.fromEntries(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
    .split(' ')
    .map((w, i) => [w, i])
)
const EN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100
}
/** Typed Hinglish numbers. "do" is left out: it is also "kar do". */
const ROMAN_NUMBERS: Record<string, number> = {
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
  pachas: 50
}
/** Number words that are also normal words: a number only after letters or before a unit. */
const UNSURE = new Set(['दो', 'एक', 'do', 'ek', 'to', 'too', 'for', 'oh', 'टू', 'फोर'])
const UNSURE_VALUE: Record<string, number> = {
  दो: 2,
  एक: 1,
  do: 2,
  ek: 1,
  to: 2,
  too: 2,
  for: 4,
  oh: 0,
  टू: 2,
  फोर: 4
}
const UNIT = /^(minute|minutes|min|minat|मिनट|hour|hours|ghante|ghanta|घंटे|घंटा|घंटों|baje|बजे)$/i

/**
 * Joins spelled letters and numbers: "सी एल एम ए दो" -> "clma 2", "v s code" -> "vscode".
 * Runs on the words as heard, before they are put into Roman spelling.
 */
export const joinSpelled = (text: string): string => {
  const words = text
    .toLowerCase()
    .replace(/[,?!।"]|\.(?=\s|$)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const letter = (w: string | undefined): string | null =>
    !w ? null : (HI_LETTERS[w] ?? (/^[a-z]\.?$/.test(w) ? w[0] : null))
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
    const w = words[i]
    const before = out[out.length - 1] ?? ''
    const spelled = /^[a-z]{2,}$/.test(before) && letter(words[i - 1]) !== null
    if (UNSURE.has(w)) {
      const digits = /^\d+$/.test(before) && spelled
      const takes =
        spelled ||
        digits ||
        UNIT.test(words[i + 1] ?? '') ||
        /^(ticket|टिकट|number|नंबर)$/.test(words[i - 1] ?? '')
      out.push(takes ? String(UNSURE_VALUE[w]) : w)
      continue
    }
    const n = HI_NUMBER_MAP[w] ?? EN_NUMBERS[w] ?? EN_TENS[w] ?? ROMAN_NUMBERS[w]
    if (n === undefined) {
      out.push(w)
      continue
    }
    // "twenty five" -> 25; "zero zero two" -> 002
    if (/^[2-9]0$/.test(before) && EN_TENS[words[i - 1]] && n > 0 && n < 10)
      out[out.length - 1] = String(Number(before) + n)
    else if (/^0+$/.test(before)) out[out.length - 1] = before + n
    else out.push(String(n))
  }
  return out.join(' ')
}
