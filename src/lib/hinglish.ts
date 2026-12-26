// Hindi speech arrives in Devanagari letters. For people who chose Hinglish it is
// shown the way they type it: "ऑर्डर बनाओ" → "order banao".

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
}
/** Letters with a dot below. */
const DOTTED: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'd', ढ: 'dh', फ: 'f' }
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
}
const SIGNS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
}
const DOT = '\u093c'
const JOIN = '\u094d'

/** Words whose usual spelling does not follow from the letters: the English ones said
 *  every day in the showroom, and the shortest Hindi ones. */
const WORDS: Record<string, string> = {
  में: 'mein', मैं: 'main', नहीं: 'nahi', यह: 'yeh', ये: 'ye', वह: 'woh', वो: 'wo', चाहिए: 'chahiye', और: 'aur', रुपए: 'rupaye', रुपये: 'rupaye',
  ऑर्डर: 'order', आर्डर: 'order', ओर्डर: 'order', डिलीवरी: 'delivery', डिलिवरी: 'delivery', डेट: 'date', कस्टमर: 'customer', फैक्ट्री: 'factory', फैक्टरी: 'factory',
  कोटेशन: 'quotation', इनवॉइस: 'invoice', इनवॉयस: 'invoice', बिल: 'bill', पेमेंट: 'payment', एडवांस: 'advance', बैलेंस: 'balance', लीड: 'lead', स्टॉक: 'stock', रेट: 'rate', डिस्काउंट: 'discount', जीएसटी: 'GST',
  सोफा: 'sofa', बेड: 'bed', टेबल: 'table', डाइनिंग: 'dining', डायनिंग: 'dining', सेंटर: 'center', साइड: 'side', चेयर: 'chair', चेयर्स: 'chairs', सेट: 'set', सीटर: 'seater', डबल: 'double', सिंगल: 'single', किंग: 'king', क्वीन: 'queen', साइज: 'size', वार्डरोब: 'wardrobe', फर्नीचर: 'furniture', कुशन: 'cushion', पॉलिश: 'polish', फैब्रिक: 'fabric', लेदर: 'leather', टीक: 'teak', वुड: 'wood', फीट: 'feet', फुट: 'foot', इंच: 'inch',
  फोन: 'phone', मोबाइल: 'mobile', नंबर: 'number', नेम: 'name', एड्रेस: 'address', नोट: 'note', स्टेज: 'stage', व्हाट्सएप: 'WhatsApp', व्हाट्सऐप: 'WhatsApp', न्यू: 'new', टुडे: 'today', डिपार्टमेंट: 'department', ऐड: 'add', एड: 'add', सेंड: 'send', प्लीज: 'please',
}
/** The dot below is often left out, so words are looked up without it. */
const lookup = new Map(Object.entries(WORDS).map(([word, spelling]) => [word.normalize('NFC').replaceAll(DOT, ''), spelling]))

/** One word: sounds first, then the silent "a"s taken out, then the usual spelling. */
function word(hindi: string): string {
  const known = lookup.get(hindi.replaceAll(DOT, ''))
  if (known) return known

  // Each part is a run of consonants with the vowel after it; `silent` marks an "a" nobody wrote.
  const parts: { start: string; vowel: string; silent: boolean; nasal: boolean }[] = []
  const letters = [...hindi]
  for (let i = 0; i < letters.length; i++) {
    const letter = letters[i]
    if (CONSONANTS[letter]) {
      const dotted = letters[i + 1] === DOT
      const sound = (dotted && DOTTED[letter]) || CONSONANTS[letter]
      if (dotted) i++
      const last = parts[parts.length - 1]
      if (last && last.vowel === JOIN) {
        last.start += sound
        last.vowel = 'a'
        last.silent = true
      } else parts.push({ start: sound, vowel: 'a', silent: true, nasal: false })
      const next = letters[i + 1]
      if (next === JOIN || SIGNS[next]) {
        const part = parts[parts.length - 1]
        part.vowel = next === JOIN ? JOIN : SIGNS[next]
        part.silent = false
        i++
      }
    } else if (VOWELS[letter]) parts.push({ start: '', vowel: VOWELS[letter], silent: false, nasal: false })
    else if (parts.length > 0 && (letter === '\u0902' || letter === '\u0901')) {
      parts[parts.length - 1].nasal = true
      parts[parts.length - 1].silent = false
    }
  }

  // "करना" is said karna and "राकेश" rakesh: an unwritten "a" is silent at the end, and
  // between two sounded vowels. From the end backwards, as in speech.
  for (let i = parts.length - 1; i > 0; i--) {
    if (!parts[i].silent) continue
    const next = parts[i + 1]
    const before = parts[i - 1]
    const single = /^(?:[kgcjtdpbs]h|chh|[a-z])$/.test(parts[i].start)
    if (!next) {
      if (single || !/[yrlv]$/.test(parts[i].start)) parts[i].vowel = ''
    } else if (single && next.start !== '' && next.vowel !== '' && next.vowel !== JOIN && before.vowel !== JOIN) parts[i].vowel = ''
  }

  return parts
    .map((part, i) => {
      const lastPart = i === parts.length - 1
      const vowel = part.vowel === JOIN ? '' : part.vowel === 'aa' ? 'a' : part.vowel === 'ee' && lastPart ? 'i' : part.vowel === 'oo' && lastPart ? 'u' : part.vowel
      const nasal = part.nasal ? (/^[pbm]/.test(parts[i + 1]?.start ?? '') ? 'm' : 'n') : ''
      return part.start + vowel + nasal
    })
    .join('')
}

/** Everything that is not Devanagari stays as it is. */
export function toHinglish(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u0966-\u096f]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\s*[\u0964\u0965\u0970]/g, '.')
    .replace(/[\u0900-\u0963\u0971-\u097f]+/g, word)
}
