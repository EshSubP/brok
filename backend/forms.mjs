import { db, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as AT from './attention.mjs';

const FIELD_TYPES = new Set(['text', 'email', 'password', 'otp', 'tel', 'textarea', 'checkbox', 'select', 'date']);
const waiting = new Map();

function normalizeField(field, index) {
  const id = String(field.id || field.name || `f${index}`);
  const type = FIELD_TYPES.has(field.type) ? field.type : 'text';
  const out = { id, label: String(field.label || id), type };
  if (field.required) out.required = true;
  if (field.placeholder) out.placeholder = String(field.placeholder);
  if (field.defaultValue != null) out.defaultValue = String(field.defaultValue);
  if (type === 'password' || type === 'otp' || field.secret) out.secret = true;
  if (type === 'select') {
    out.options = (field.options || []).map(o =>
      typeof o === 'string' ? { value: o, label: o } : { value: String(o.value), label: String(o.label || o.value) });
  }
  return out;
}

export function ask(agentId, { title, instruction, fields = [] }, { onValues } = {}) {
  waiting.get(agentId)?.resolve('(form superseded by a new one)');
  const formRequest = {
    title: String(title || 'Details'),
    ...(instruction ? { instruction: String(instruction) } : {}),
    fields: (Array.isArray(fields) ? fields : []).map(normalizeField),
  };
  const row = T.append(TH.here(agentId), { id: rid('form_'), kind: 'send-message', message: { type: 'user-form', formRequest } });
  const nm = db.agents[agentId]?.name || 'Brok';
  AT.addPending({ id: row.entryId, botId: agentId, botName: nm, kind: 'form', summary: formRequest.title });
  return new Promise(resolve => waiting.set(agentId, {
    entryId: row.entryId, row, fields: formRequest.fields, onValues,
    resolve: value => { waiting.delete(agentId); AT.removePending(row.entryId); resolve(value); },
  }));
}

export const isWaiting = agentId => waiting.has(agentId);

export function submit(agentId, entryId, values = {}) {
  const w = waiting.get(agentId);
  if (!w || (entryId && entryId !== w.entryId)) return false;
  const outcomes = w.fields.map(f => {
    const raw = values[f.id];
    if (raw == null || raw === '') return { id: f.id, filled: false };
    return f.secret ? { id: f.id, filled: true } : { id: f.id, submittedValue: String(raw) };
  });
  T.update(agentId, w.row, { formResolution: 'submitted', formFieldOutcomes: outcomes });
  w.onValues?.(values);
  const summary = w.fields
    .filter(f => !f.secret && values[f.id] != null && values[f.id] !== '')
    .map(f => `${f.label}: ${values[f.id]}`).join('\n');
  const secrets = w.fields.filter(f => f.secret && values[f.id]).map(f => f.label);
  w.resolve(summary + (secrets.length ? `\n(${secrets.join(', ')} provided, hidden)` : '') || '(submitted, all fields blank)');
  return true;
}

export function dismiss(agentId, entryId, mode = 'dismissed') {
  const w = waiting.get(agentId);
  if (!w || (entryId && entryId !== w.entryId)) return false;
  T.update(agentId, w.row, { formResolution: mode === 'escalated' ? 'escalated' : 'dismissed' });
  w.resolve(mode === 'escalated' ? '(the user asked to fill this themselves)' : '(the user dismissed the form)');
  return true;
}

export function cancel(agentId) {
  const w = waiting.get(agentId);
  if (!w) return;
  T.update(agentId, w.row, { formResolution: 'stale' });
  w.resolve('(the form is no longer needed)');
}
