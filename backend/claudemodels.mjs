// The Claude models Brok offers, best first. Everything that lists, names or checks a Claude model reads it from here.
//   id: the short name the claude command takes for --model, and what a Bot's choice stores
//   api: its name on an Anthropic key
//   fallback: the row that answers when this one is busy
//   credits: a login can only use it with usage credits turned on, so it is no default for Bots on a plan
//   thinks: it always thinks before it answers, so a reply needs more room
export const CLAUDE_MODELS = [
  { id: 'fable', name: 'Fable 5.2', api: 'claude-fable-5-2', note: 'Most capable, and the most costly', fallback: 'opus', credits: true, thinks: true },
  { id: 'opus', name: 'Opus 5.6', api: 'claude-opus-5-6', note: 'Smartest on the plan, uses it fastest', fallback: 'sonnet', thinks: true },
  { id: 'sonnet', name: 'Sonnet 5.6', api: 'claude-sonnet-5-6', note: 'Strong at most work, lighter', fallback: 'opus', thinks: true },
  { id: 'haiku', name: 'Haiku 5.5', api: 'claude-haiku-5-5', note: 'Fast, for short jobs', fallback: 'sonnet' },
];

const BY_ID = new Map(CLAUDE_MODELS.map(m => [m.id, m]));
export const IDS = CLAUDE_MODELS.map(m => m.id);
export const get = id => BY_ID.get(id) || null;
export const known = id => (BY_ID.has(id) ? id : '');
export const onPlan = id => !!get(id) && !get(id).credits;
// The row a longer name belongs to: 'claude-opus-5-6' and 'anthropic/claude-opus-5' are both opus.
export const familyOf = text => IDS.find(id => String(text ?? '').includes(id)) || '';
export const nameOf = text => get(known(text) || familyOf(text))?.name || '';
export const apiOf = id => get(id)?.api || '';
export const byApi = api => CLAUDE_MODELS.find(m => m.api === api) || null;
export const fallbackOf = id => get(id)?.fallback || '';
// True when a login is known to have usage credits turned off and the model cannot do without them.
export const lacksCredits = (id, login) => !!get(id)?.credits && login?.credits === false;
// What the app needs to draw them.
export const shown = () => CLAUDE_MODELS.map(({ id, name, note, credits }) => ({ id, name, note, credits: !!credits }));
