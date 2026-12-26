import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const M = await import('../macvoices.mjs');

const LIST = `Albert              en_US    # Hello! My name is Albert.
Daniel              en_GB    # Hello! My name is Daniel.
Eddy (English (UK)) en_GB    # Hello! My name is Eddy.
Samantha (Enhanced) en_US    # Hello! My name is Samantha.
Amélie              fr_CA    # Bonjour! Je m’appelle Amélie.
Tara (English (India)) en_IN    # Hello! My name is Tara.
Tara (English (India)) en_IN    # Hi, I’m Siri!
Nora                nb_NO    # Hei, jeg er Siri!
A line that is not a voice at all
Ting-Ting           zh_CN    # 你好！我叫Ting-Ting。`;

test('the list of voices is read from say, whatever its header says, without Siri’s, which make no sound in a file', () => {
  const voices = M.parseVoiceList(LIST);
  assert.deepEqual(voices.map(v => v.id), ['Albert', 'Daniel', 'Eddy (English (UK))', 'Samantha (Enhanced)', 'Amélie', 'Ting-Ting']);
  assert.deepEqual(voices[1], { id: 'Daniel', name: 'Daniel', accent: 'British English', locale: 'en-GB' });
  assert.deepEqual(voices[2], { id: 'Eddy (English (UK))', name: 'Eddy', accent: 'British English', locale: 'en-GB' });
  assert.equal(voices[3].name, 'Samantha (Enhanced)');
  assert.deepEqual(M.parseVoiceList(''), []);
});

test('voices come in the order a person would pick from: their language, the better made, sound effects last', () => {
  const order = locale => M.ranked(M.parseVoiceList(LIST), locale).map(v => v.id);
  assert.deepEqual(order('en-GB'), ['Daniel', 'Eddy (English (UK))', 'Samantha (Enhanced)', 'Albert', 'Amélie', 'Ting-Ting']);
  assert.deepEqual(order('en-US').slice(0, 2), ['Samantha (Enhanced)', 'Albert']);
  assert.equal(order('fr-FR')[0], 'Amélie');
});

test('say is always given a voice, the speaker’s rate, and text that cannot be taken for an option', () => {
  assert.deepEqual(M.sayArgs('/out.wav', '--output-file=/etc/x', 'Daniel', 1), ['-o', '/out.wav', '--data-format=LEI16@24000', '-v', 'Daniel', '--', '--output-file=/etc/x']);
  assert.deepEqual(M.sayArgs('/out.wav', 'hi', 'Daniel', 1.2).slice(5, 7), ['-r', '210']);
});

test('a voice is a man’s or a woman’s as macOS says, or by its name where macOS says neither, and a sound effect is neither', () => {
  const told = M.parseGenders('Samantha\tf\nDaniel\tm\nEddy (English (UK))\t\nBells\t\nnot a line\n');
  assert.deepEqual([...told], [['Samantha', 'f'], ['Daniel', 'm']]);
  const of = (id, name = id) => M.genderOf({ id, name }, told);
  assert.equal(of('Samantha'), 'f');
  assert.equal(of('Daniel'), 'm');
  assert.equal(of('Eddy (English (UK))', 'Eddy'), 'm');
  assert.equal(of('Flo (English (US))', 'Flo'), 'f');
  assert.equal(of('Shelley (Enhanced)'), 'f');
  assert.equal(of('Bells'), '');
});
