import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toHinglish } from '../src/lib/hinglish'

test('Hindi speech is written the way people type it', () => {
  for (const [hindi, hinglish] of [
    ['राकेश जैन के लिए ऑर्डर बनाओ', 'rakesh jain ke lie order banao'],
    ['दो सोफा और एक डाइनिंग टेबल चाहिए', 'do sofa aur ek dining table chahiye'],
    ['कल की डिलीवरी में क्या है', 'kal ki delivery mein kya hai'],
    ['करना समझना लड़का', 'karna samajhna ladka'],
    ['मेरी कितनी छुट्टी बची है', 'meri kitni chhutti bachi hai'],
    ['पाँच हज़ार रुपये नहीं मिले', 'panch hazar rupaye nahi mile'],
    ['सोफ़ा फ़ैक्ट्री', 'sofa factory'],
    ['मुंबई उदयपुर', 'mumbai udaypur'],
  ]) assert.equal(toHinglish(hindi), hinglish)
})

test('English words, numbers and signs stay; Hindi digits and full stops are changed', () => {
  assert.equal(toHinglish('order 980 polish mein, ₹5,000'), 'order 980 polish mein, ₹5,000')
  assert.equal(toHinglish('९८२९०१२३४५ ठीक है।'), '9829012345 theek hai.')
  assert.equal(toHinglish(''), '')
})

test('no Devanagari letter is ever left', () => {
  const all = Array.from({ length: 0x80 }, (_, i) => String.fromCharCode(0x900 + i)).join('')
  assert.doesNotMatch(toHinglish(all) + toHinglish([...all].join('क')), /[\u0900-\u097f]/)
})
