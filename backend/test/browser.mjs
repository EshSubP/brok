// Loads the app's browser scripts into a bare context, so their logic can be tested without a browser.
import fs from 'node:fs';
import vm from 'node:vm';

const LOGOS = ['Anthropic', 'Claude', 'Google Gemini', 'OpenAI', 'OpenRouter', 'Groq', 'xAI', 'Ollama', 'Qwen', 'LM Studio'];

export function load(...files) {
  const win = { BrokLogos: Object.fromEntries(LOGOS.map(n => [n, `logo:${n}`])), matchMedia: () => ({ matches: true }) };
  win.window = win;
  vm.createContext(win);
  for (const f of files) vm.runInContext(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), win, { filename: f });
  return win;
}
