// From OpenMausBot's server/tts/system-voices.ts, Copyright 2026 Supamaus Software Private Limited and OpenMausBot
// contributors, under the Apache License, Version 2.0 (third_party/openmausbot). Changed for Brok: only the Mac's
// voices, as one of speaking.mjs's engines, made at the speaker's rate, with a speed, and listed in the order a
// person would pick from.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import { SPEECH_RATE, unwav, tmp } from './pcm.mjs';

const SAY = '/usr/bin/say', OSASCRIPT = '/usr/bin/osascript';
const WORDS_A_MINUTE = 175, LIST_MS = 5000, SAY_MS = 30_000, FRESH_MS = 10 * 60_000, HEADER_BYTES = 4096;
// Sound effects more than voices: listed last.
const NOVELTY = new Set(['Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Good News', 'Jester', 'Organ', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox']);
// Voices macOS calls neither male nor female that plainly are one, by name: its own gender for a voice comes first.
const NAMED = { Eddy: 'm', Flo: 'f', Grandma: 'f', Grandpa: 'm', Jacques: 'm', Junior: 'm', Kathy: 'f', Ralph: 'm', Reed: 'm', Rocko: 'm', Sandy: 'f', Shelley: 'f' };
// macOS's gender of each voice, as `name<tab>m|f|`, by the name `say -v ?` gives it.
const GENDERS = `ObjC.import('AppKit'); const all = $.NSSpeechSynthesizer.availableVoices, out = [];
for (let i = 0; i < all.count; i++) { const a = $.NSSpeechSynthesizer.attributesForVoice(all.objectAtIndex(i)), g = ObjC.unwrap(a.objectForKey('VoiceGender'));
  out.push(a.objectForKey('VoiceName').js + '\\t' + (g === 'VoiceGenderMale' ? 'm' : g === 'VoiceGenderFemale' ? 'f' : '')); }
out.join('\\n');`;
const run = promisify(execFile);
const here = () => Intl.DateTimeFormat().resolvedOptions().locale;
const languages = new Intl.DisplayNames(['en-GB'], { type: 'language' });
const accentOf = locale => { try { return languages.of(locale.replace('_', '-')); } catch { return locale; } };
const grade = id => /\(Premium\)/.test(id) ? 0 : /\(Enhanced\)/.test(id) ? 1 : NOVELTY.has(id) ? 3 : 2;

// A voice made for several languages carries one in its name, as in "Eddy (English (UK))": the accent says it already.
const LANGUAGE_IN_NAME = / \([^()]*\([^()]*\)\)$/;

// The header above `say -v ?`'s table is localised, so anything without the `name  lang  # sample` shape is ignored.
// Siri's voices are left out: `say` lists each of them twice and writes a file with no sound in it for them.
export function parseVoiceList(stdout) {
  const voices = [], times = new Map();
  for (const line of stdout.split('\n')) {
    const match = /^(.+?)\s+([a-zA-Z]{2,3}(?:[_-][a-zA-Z0-9]+)+)\s+#\s*(.+)$/.exec(line.trimEnd());
    const id = match?.[1].trim();
    if (!id) continue;
    times.set(id, (times.get(id) || 0) + 1 + /\bSiri\b/.test(match[3]));
    if (times.get(id) === 1) voices.push({ id, name: id.replace(LANGUAGE_IN_NAME, ''), accent: accentOf(match[2]), locale: match[2].replace('_', '-') });
  }
  return voices.filter(v => times.get(v.id) === 1);
}

// macOS's answer to GENDERS, as a Map of voice id to 'm' or 'f'.
export function parseGenders(stdout) {
  return new Map(stdout.split('\n').map(line => line.split('\t')).filter(([id, g]) => id && /^[mf]$/.test(g)));
}
// A voice's gender, 'm' or 'f', or '' for a voice that has none, such as a sound effect.
export const genderOf = (voice, told) => told.get(voice.id) || NAMED[voice.name.replace(/ \((Enhanced|Premium)\)$/, '')] || '';

// Voices in the person's own language first, the better-made ones before the plain, sound effects last, then by name.
export function ranked(voices, locale = here()) {
  const mine = locale.split('-')[0], near = v => v.locale === locale ? 0 : v.locale.split('-')[0] === mine ? 1 : 2;
  return [...voices].sort((a, b) => near(a) - near(b) || grade(a.id) - grade(b.id) || a.name.localeCompare(b.name));
}

let listed = { at: 0, voices: [] };
async function voices() {
  if (Date.now() - listed.at < FRESH_MS) return listed.voices;
  const [{ stdout }, told] = await Promise.all([
    run(SAY, ['-v', '?'], { timeout: LIST_MS, maxBuffer: 4 * 1024 * 1024 }).catch(() => ({ stdout: '' })),
    run(OSASCRIPT, ['-l', 'JavaScript', '-e', GENDERS], { timeout: LIST_MS, maxBuffer: 4 * 1024 * 1024 }).then(r => parseGenders(r.stdout), () => new Map()),
  ]);
  const found = ranked(parseVoiceList(stdout)).map(v => ({ ...v, gender: genderOf(v, told) }));
  if (found.length) listed = { at: Date.now(), voices: found };
  return found;
}

// The Mac's own default voice is never relied on, as it may be one of Siri's. With none chosen, or with the chosen
// one gone from this Mac, the first voice of the list speaks.
const known = id => listed.voices.some(v => v.id === id);
const saved = () => { const mine = C.get().macVoice; return mine && (known(mine) || !listed.voices.length) ? mine : listed.voices[0]?.id || ''; };
const speedNow = () => C.get().macVoiceSpeed ?? 1;
const voiceOf = id => known(id) ? id : saved();

// What `say` is run with. After `--` the text is speech, whatever it starts with.
export function sayArgs(out, text, voice, speed) {
  const args = ['-o', out, `--data-format=LEI16@${SPEECH_RATE}`, '-v', voice];
  if (speed !== 1) args.push('-r', String(Math.round(WORDS_A_MINUTE * speed)));
  return [...args, '--', text];
}

async function speak(text, voiceId) {
  const said = String(text || '').trim(), out = tmp('.wav');
  if (!said) return { audio: Buffer.alloc(0), mimeType: 'audio/wav' };
  await voices();
  try {
    await run(SAY, sayArgs(out, said, voiceOf(voiceId), speedNow()), { timeout: SAY_MS });
    const audio = fs.readFileSync(out);
    if (audio.length <= HEADER_BYTES + 512) throw new Error('That voice made no sound. Choose another one in Settings, Voice.');
    return { audio, mimeType: 'audio/wav' };
  } finally { fs.rmSync(out, { force: true }); }
}

export const speaks = {
  id: 'mac', name: 'Your Mac’s voices', logo: '', local: true, auto: false,
  gives: 'Made on this Mac, with no key', needs: 'Needs a Mac',
  ready: () => P.MAC && fs.existsSync(SAY),
  voices, voice: saved, setVoice: id => C.set({ macVoice: id }),
  speeds: () => true, speed: speedNow, setSpeed: x => C.set({ macVoiceSpeed: x }),
  speak, stream: async (text, voiceId) => Readable.from([unwav((await speak(text, voiceId)).audio)?.pcm ?? Buffer.alloc(0)]),
};
