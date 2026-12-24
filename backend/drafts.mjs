import { rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import { execFile } from 'node:child_process';

const pending = new Map();

export function proposeIMessage(agentId, { to, recipientName, body }) {
  const draft = {
    body: String(body || ''),
    ...(to ? { to: String(to) } : {}),
    ...(recipientName ? { recipientName: String(recipientName) } : {}),
  };
  const row = T.append(TH.here(agentId), {
    id: rid('imsg_'), kind: 'send-message',
    message: { type: 'imessage-draft', draft }, draftSendState: 'editable',
  });
  pending.set(row.entryId, { agentId, draft });
  return row.entryId;
}

export function senderReady() {
  return { ready: true, machineId: 'local', machineLabel: 'This Mac', reason: '' };
}

function appleEscape(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function sendViaMessages(to, body) {
  const script = [
    'tell application "Messages"',
    '  set targetService to 1st account whose service type = iMessage',
    `  set targetBuddy to participant "${appleEscape(to)}" of targetService`,
    `  send "${appleEscape(body)}" to targetBuddy`,
    'end tell',
  ].join('\n');
  return new Promise((resolve, reject) =>
    execFile('/usr/bin/osascript', ['-e', script], { timeout: 20_000 }, (err, _out, stderr) =>
      err ? reject(new Error(String(stderr || err.message).trim() || 'messages_send_timed_out')) : resolve()));
}

export async function send(agentId, entryId, imessage = {}) {
  const stored = pending.get(entryId);
  const row = TH.find(agentId, entryId);
  if (!row) return { accepted: false, refusal: { message: 'This draft is no longer available.' } };
  const to = imessage.to || imessage.chat_id || stored?.draft.to;
  const body = imessage.body || stored?.draft.body || '';
  if (!to) {
    T.update(agentId, row, { draftSendState: 'editable', draftSendError: 'chat-not-found' });
    return { accepted: false, refusal: { message: 'No recipient for this message.' } };
  }
  T.update(agentId, row, { draftSendState: 'sending', draftSendInFlightUntilMs: Date.now() + 15_000 });
  try {
    await sendViaMessages(to, body);
    T.update(agentId, row, { draftSendState: 'sent' });
    pending.delete(entryId);
    return { accepted: true };
  } catch (err) {
    T.update(agentId, row, { draftSendState: 'editable', draftSendError: String(err.message) });
    return { accepted: false, refusal: { message: String(err.message) } };
  }
}

export function discard(agentId, entryId) {
  const row = TH.find(agentId, entryId);
  if (row) T.update(agentId, row, { draftSendState: 'discarded' });
  pending.delete(entryId);
  return { accepted: true };
}
