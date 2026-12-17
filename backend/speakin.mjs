import * as C from './config.mjs';

const LANGUAGES = `Afrikaans Albanian Arabic Armenian Bengali Bulgarian Cantonese Catalan Chinese Croatian Czech Danish Dutch English Estonian Filipino Finnish French Georgian German Greek Gujarati Hebrew Hindi Hungarian Icelandic Indonesian Irish Italian Japanese Kannada Korean Latvian Lithuanian Malay Malayalam Marathi Nepali Norwegian Persian Polish Portuguese Punjabi Romanian Russian Serbian Slovak Slovenian Spanish Swahili Swedish Tamil Telugu Thai Turkish Ukrainian Urdu Vietnamese Welsh`.split(' ');
const ALSO_CALLED = {
  mandarin: 'Chinese', 'mandarin chinese': 'Chinese', 'simplified chinese': 'Chinese', 'traditional chinese': 'Traditional Chinese',
  farsi: 'Persian', tagalog: 'Filipino', 'brazilian portuguese': 'Brazilian Portuguese',
};
const NAMES = new Map([...LANGUAGES.map(l => [l.toLowerCase(), l]), ...Object.entries(ALSO_CALLED)]);

const NAME = `(?:the )?(?<name>this(?= language)|that(?= language)|${[...NAMES.keys()].sort((a, b) => b.length - a.length).join('|')})(?: language)?`;
const FROM_NOW_ON = '(?:from now (?:on|own|onwards?))';
const WHO = `(?:(?:we|i|we'll|i'll|we're|i'm|let's|let us|lets) )(?:(?:will|would|want to|wanna|are|am|going to|gonna|should|can|only|all|be) )*`;
const TALK = '(?:talk|talking|speak|speaking|type|typing|write|writing|chat|chatting|text|texting|dictate|dictating)';
const EVERYTHING = `(?:everything|anything|whatever) i (?:say|speak|dictate)(?: (?:should|must|will|is|be|go|goes|come|comes|out|typed|written|converted|translated))*`;

const START = [
  `${FROM_NOW_ON} (?:${WHO})?${TALK} (?:only )?(?:in |to )?${NAME}`,
  `${WHO}${TALK} (?:only )?(?:in |to )?${NAME} ${FROM_NOW_ON}`,
  `(?:${FROM_NOW_ON} )?${EVERYTHING} (?:in|to|into) ${NAME}(?: ${FROM_NOW_ON})?`,
  `(?:start )?(?:dictate|dictating) in ${NAME}(?: ${FROM_NOW_ON})?`,
  `start (?:typing|writing) in ${NAME}`,
  `switch (?:in|to|into) ${NAME}(?: ${FROM_NOW_ON})?`,
  `(?:switch|change|set)(?: (?:the|my))? (?:dictation|typing|language|dictation language|typing language) (?:in|to|into) ${NAME}(?: ${FROM_NOW_ON})?`,
].map(p => new RegExp(`^${p}$`));
const STOP = [
  /^(?:(?:go|switch|change|come|let's go|lets go) )?back to (?:normal )?english$/,
  new RegExp(`^stop (?:translating|converting|${TALK} in ${NAME})$`),
];

const plain = t => String(t || '').toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:(?:ok|okay|so|um|uh|hey|brok|please|now|and|alright) )+/, '').replace(/(?: (?:please|now|ok|okay|thanks))+$/, '');

export function parse(said, active) {
  const text = plain(said);
  if (active && STOP.some(p => p.test(text))) return { language: '' };
  const name = START.map(p => text.match(p)?.groups.name).find(Boolean);
  if (!name) return null;
  if (name === 'this' || name === 'that') return { unnamed: true };
  const language = NAMES.get(name);
  return { language: language === 'English' ? '' : language };
}

export const supported = [...new Set(NAMES.values())].sort();
export const current = () => C.get().dictationLanguage || '';

export function choose(language) {
  if (language && !C.apiReady()) return { switched: true, language: current(), message: `Add an API key in Settings to dictate in ${language}` };
  C.set({ dictationLanguage: language });
  return { switched: true, done: true, language, message: language ? `Dictating in ${language}. Say “back to English” to stop` : 'Dictating in English' };
}

export function hear({ said, translating }) {
  const asked = parse(said, !!current() || !!translating);
  if (!asked) return { switched: false, language: current() };
  if (asked.unnamed) return { switched: true, language: current(), message: 'Name the language, for example “from now on we will talk in Chinese”' };
  return choose(asked.language);
}

export function pick(name) {
  const language = NAMES.get(String(name || 'english').trim().toLowerCase());
  return language ? choose(language === 'English' ? '' : language) : { switched: false, language: current() };
}
