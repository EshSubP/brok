// The Claude models Brok offers. Everything that lists, names or checks a Claude model reads it from here.
//   id: what the claude command takes for --model, and what a Bot's choice stores
//   api: its name on an Anthropic key
//   fallback: the row that answers when this one is busy
//   credits: a login can only use it with usage credits turned on, so it is no default for Bots on a plan
//   thinks: it always thinks before it answers, so a reply needs more room
//   older: an earlier version, kept out of the way until asked for
// The newest of each kind comes first, best first, under the short name that the claude command keeps pointing at the newest.
const NEWEST = [
  { id: 'fable', name: 'Fable 5.2', api: 'claude-fable-5-2', note: 'Most capable, and the most costly', fallback: 'opus', credits: true, thinks: true },
  { id: 'opus', name: 'Opus 5.6', api: 'claude-opus-5-6', note: 'Smartest on the plan, uses it fastest', fallback: 'sonnet', thinks: true },
  { id: 'sonnet', name: 'Sonnet 5.6', api: 'claude-sonnet-5-6', note: 'Strong at most work, lighter', fallback: 'opus', thinks: true },
  { id: 'haiku', name: 'Haiku 5.5', api: 'claude-haiku-5-5', note: 'Fast, for short jobs', fallback: 'sonnet' },
];
// An earlier version goes by its full name everywhere, and the newest of its kind answers when it is busy.
const earlier = (name, api, fallback, more = {}) => ({ id: api, name, api, note: '', fallback, older: true, ...more });
const PAID = { credits: true, thinks: true }, THINKS = { thinks: true };
export const CLAUDE_MODELS = [
  ...NEWEST,
  earlier('Fable 5.1', 'claude-fable-5-1', 'fable', PAID),
  earlier('Fable 5', 'claude-fable-5', 'fable', PAID),
  earlier('Opus 5.5', 'claude-opus-5-5', 'opus', THINKS),
  earlier('Opus 5', 'claude-opus-5', 'opus'),
  earlier('Opus 4.8', 'claude-opus-4-8', 'opus'),
  earlier('Opus 4.7', 'claude-opus-4-7', 'opus'),
  earlier('Opus 4.6', 'claude-opus-4-6', 'opus'),
  earlier('Opus 4.5', 'claude-opus-4-5', 'opus'),
  earlier('Sonnet 5.5', 'claude-sonnet-5-5', 'sonnet', THINKS),
  earlier('Sonnet 5', 'claude-sonnet-5', 'sonnet'),
  earlier('Sonnet 4.6', 'claude-sonnet-4-6', 'sonnet'),
  earlier('Haiku 4.5', 'claude-haiku-4-5', 'haiku'),
];

const BY_ID = new Map(CLAUDE_MODELS.map(m => [m.id, m]));
export const get = id => BY_ID.get(id) || null;
export const known = id => (BY_ID.has(id) ? id : '');
export const byApi = api => CLAUDE_MODELS.find(m => m.api === api) || null;
// The id of the row a name means exactly, by its id or by its name on a key.
export const idOf = text => known(text) || byApi(text)?.id || '';
// The newest model of the kind a looser name points at: 'anthropic/claude-opus-4-1' is opus.
export const familyOf = text => NEWEST.find(m => String(text ?? '').includes(m.id))?.id || '';
export const nameOf = text => get(idOf(text))?.name || '';
export const apiOf = id => get(id)?.api || '';
export const fallbackOf = id => get(id)?.fallback || '';
// Whether it can be the model of every Bot that has no choice of its own.
export const forEveryBot = id => !!get(id) && !get(id).credits && !get(id).older;
// True when a login is known to have usage credits turned off and the model cannot do without them.
export const lacksCredits = (id, login) => !!get(id)?.credits && login?.credits === false;
// What the app needs to draw them.
export const shown = () => CLAUDE_MODELS.map(({ id, name, note, credits, older }) => ({ id, name, note, credits: !!credits, older: !!older }));
