/**
 * Sentences people say to Jarvis. A second pass of the speech engine expects these words (in
 * any mix), so "ticket" or "approve" is not heard as some everyday word.
 * [unk] stands for everything else, for example names.
 */
const LETTERS_HI = 'ए बी सी डी ई एफ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई जेड'
const NUMBERS_HI =
  'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे पाँच छः जीरो सौ हज़ार हजार डबल वन टू थ्री फोर फाइव सिक्स सेवन एट नाइन टेन हंड्रेड'
const NUMBERS_EN =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand double'
const LETTERS_EN = 'a b c d e f g h i j k l m n o p q r s t u v w x y z'

const HI = `
जार्विस
हे जार्विस
हाँ
नहीं
हाँ कर दो
नहीं रहने दो
रुको
रद्द करो
आज क्या काम करना है
मेरा काम बताओ
मेरे टिकट दिखाओ
मेरे कितने टिकट हैं
कौन कौन से टिकट हैं
हाई प्रायोरिटी के टिकट कौन से हैं
हाई बग कौन से हैं
कौन से बग हैं
बग्स दिखाओ
क्रिटिकल टिकट बताओ
पेंडिंग टिकट कितने हैं
टास्क पेंडिंग है
पेंडिंग काम बताओ
ड्यू डेट निकल चुकी है
आज क्या ड्यू है
ओवरड्यू टिकट बताओ
नए टिकट कौन से हैं
किस प्रोजेक्ट में कितने टिकट हैं
टिकट का स्टेटस बताओ
टिकट नंबर दो
दो नंबर वाला टिकट
नंबर दो
जीरो जीरो दो
शून्य शून्य दो
एक सौ दो
एक जीरो दो
वन जीरो टू
वन हंड्रेड टू
सिर्फ दो
ये टिकट किस प्रोजेक्ट का है
कितने बजे हैं
टिकट की पूरी जानकारी बताओ
टिकट की डिटेल बताओ
टिकट के कमेंट पढ़ो
इस टिकट पर कमेंट करो
कमेंट लिखो
टिकट को इन प्रोग्रेस में डालो
टिकट को रिव्यू में डालो
टिकट को डन करो
टिकट क्लोज करो
बैकलॉग में डालो
नया टिकट बनाओ
बग टिकट बनाओ
टिकट असाइन करो
मुझे असाइन करो
प्रायोरिटी हाई करो
प्रायोरिटी लो करो
प्रायोरिटी मीडियम
ड्यू डेट बदलो
एस्टीमेट चार घंटे करो
मेरा पूरा अकाउंट रिव्यू दो
मेरे अकाउंट का पूरा रिव्यू बताओ
मेरी अटेंडेंस लगा दो
अटेंडेंस लगी है क्या
टाइम इन कर दो
टाइम आउट कर दो
ब्रेक शुरू करो
ब्रेक खत्म करो
टाइम शीट भर दो
मेरी टाइम शीट भरो
टाइम शीट में क्या है
टाइम शीट दिखाओ
टाइम शीट चेक करो
टाइम शीट सबमिट करो
इस हफ्ते की टाइम शीट
दो घंटे लिखो
एक घंटा तीस मिनट लिखो
स्टैंड अप एक घंटा लिखो
मीटिंग का एक घंटा लिखो
ओवर टाइम दिखाओ
ओवर टाइम लिखो
कितनी छुट्टी बची है
कल की छुट्टी चाहिए
छुट्टी की रिक्वेस्ट भेजो
अप्रूवल में क्या है
पेंडिंग अप्रूवल दिखाओ
छुट्टी अप्रूव करो
टाइम शीट अप्रूव करो
सब अप्रूव करो
रिजेक्ट करो
अगला
नोटिफिकेशन पढ़ो
नोटिफिकेशन सुनाओ
नोटिफिकेशन बताओ
मर्ज रिक्वेस्ट दिखाओ
स्प्रिंट दिखाओ
टीम के टिकट दिखाओ
टीम में कौन कौन है
आज का प्लान बताओ
टाइमर शुरू करो
टाइमर बंद करो
स्कैन करो
कोड का स्कैन करो
स्कैन का रिजल्ट बताओ
सिक्योरिटी चेक करो
स्लैक खोलो
क्रोम खोलो
वी एस कोड खोलो
फोल्डर वी एस कोड में खोलो
फाइल खोलो
यूट्यूब चलाओ
गूगल पर सर्च करो
क्रोम बंद करो
स्लैक पर मैसेज करो
व्हाट्सएप पर मैसेज करो
रिप्लाई करो
दस मिनट बाद याद दिलाना
स्क्रीन लॉक करो
सिस्टम लॉक कर दो
सब सेव करो
सारा काम सेव कर दो
डॉक्यूमेंट में सेव करो
डाउनलोड में सेव कर दो
डेस्कटॉप पर सेव करो
डी ड्राइव में फोल्डर में सेव करो
शट डाउन कर दो
लैपटॉप बंद कर दो
कंप्यूटर बंद करो
सिस्टम रीस्टार्ट करो
मैं जा रहा हूँ
मैं आ गया
वॉल्यूम बढ़ाओ
वॉल्यूम कम करो
आवाज कम करो
स्क्रीन शॉट लो
बैटरी कितनी है
कितने बजे हैं
आज कौन सी तारीख है
मदद
`
const EN = `
jarvis
hey jarvis
yes
no
yes do it
no cancel
stop
what is my work today
show my tickets
show my work
how many tickets do i have
show high priority tickets
show my bugs
high priority bugs
critical tickets
pending tickets
overdue tickets
what is due today
new tickets
how many tickets in each project
what is the status of ticket
ticket number two
number two
zero zero two
one zero two
one hundred two
one hundred and two
status of this ticket
show the details of ticket
read the comments of ticket
add a comment
move ticket to in progress
move ticket to review
move ticket to done
move to backlog
close the ticket
create a new ticket
create a bug ticket
assign ticket to me
set priority to high
set priority to medium
set priority to low
set due date to tomorrow
set estimate to four hours
review my account
give me a full review of my account
mark my attendance
is my attendance marked
time in
time out
start my break
end my break
show my time sheet
fill my time sheet
check my time sheet
submit my time sheet
time sheet of this week
log two hours on ticket
log one hour of meeting
show my overtime
claim overtime
how many leaves do i have
i want leave tomorrow
apply for leave
show pending approvals
approve leave
approve time sheet
approve all requests
approve
reject
next
read my notifications
show merge requests
show sprints
show the tickets of my team
who is in my team
show my day
start the timer
stop the timer
scan the code
scan result
security check
open slack
open chrome
open code
open folder in v s code
open file
open youtube
search google for
close chrome
send a message on slack
send a message on whatsapp
reply
remind me after ten minutes
remind me in one hour
lock the screen
lock my system
save all my work
save everything
save in documents
save in downloads
save on desktop
d drive folder
shut off my system
shut down my system
shut down the laptop
restart my laptop
i am leaving
i am back
volume up
volume down
mute
take a screenshot
battery
what time is it
what is the date today
help
`
const list = (text: string): string[] => text.split('\n').filter(Boolean)
/** Any letter may follow any other: "C L M A two". */
const spell = (letters: string, numbers: string): string[] => {
  const l = letters.split(' ')
  const n = numbers.split(' ')
  return [...l.map((x, i) => `${x} ${l[(i * 7 + 3) % l.length]} ${n[i % n.length]}`), ...n]
}

const HI_ALL = [...list(HI), ...spell(LETTERS_HI, NUMBERS_HI)]
const EN_ALL = [...list(EN), ...spell(LETTERS_EN, NUMBERS_EN)]

/** `names`: the projects of this account in the letters of each language. */
export const phrasesWith = (names: { hi: string[]; en: string[] }): { hi: string; en: string } => ({
  hi: JSON.stringify([
    ...HI_ALL,
    ...names.hi.flatMap((n) => [`${n} दो`, `टिकट ${n} का है`, `${n} के टिकट`, `${n} का नंबर दो`]),
    '[unk]'
  ]),
  en: JSON.stringify([
    ...EN_ALL,
    ...names.en.flatMap((n) => [`${n} two`, `ticket of ${n}`, `${n} ticket number two`]),
    '[unk]'
  ])
})
export const PHRASES = phrasesWith({ hi: [], en: [] })
