import { handle, call, USER } from './server.mjs';
import { db, save, now, rid } from './store.mjs';
import * as AR from './approvals.mjs';
import * as MEM from './memory.mjs';
import * as TK from './tasks.mjs';
import * as JOBS from './jobs.mjs';
import * as ASK from './asks.mjs';
import * as FORM from './forms.mjs';
import * as DRAFT from './drafts.mjs';
import * as SUB from './subagents.mjs';

const svc = 'BotService/';
const H = (name, fn) => handle(svc + name, fn);

// ---- agents -----------------------------------------------------------------
function agentOut(a) {
  return {
    id: a.id, agentId: a.id, name: a.name, description: a.description ?? '', title: a.title ?? '', purpose: a.purpose ?? '',
    avatarShape: a.avatarShape ?? '', avatarColor: a.avatarColor ?? '', avatarUrl: a.avatarUrl ?? '', avatarVersion: String(a.avatarVersion ?? 1),
    createdAtMs: BigInt(a.createdAtMs), updatedAtMs: BigInt(a.updatedAtMs), harness: 'temporal', role: a.role ?? '',
    visibility: 1, viewerIsOwner: true, kind: a.kind ?? 1, memberAgentIds: a.memberAgentIds ?? [], ownerDisplayName: USER.name,
    viewerCanManage: true, viewerAccess: 1, voiceId: a.voiceId ?? '', origin: a.origin ?? '',
  };
}
export function createAgent(fields) {
  const id = fields.agentId || rid('bot_');
  const a = { id, name: fields.name || 'Bot', description: fields.description, title: fields.title, purpose: fields.purpose,
    avatarShape: fields.avatarShape, avatarColor: fields.avatarColor, origin: fields.origin, createdAtMs: now(), updatedAtMs: now(), kind: 1 };
  db.agents[id] = a; save();
  return a;
}
function ensureMain() {
  if (db.settings.mainAgentId && db.agents[db.settings.mainAgentId]) return [db.settings.mainAgentId, false];
  const a = createAgent({ name: 'Brok', purpose: 'Your main Bot' });
  db.settings.mainAgentId = a.id; save();
  return [a.id, true];
}
const settingsOut = () => ({ settings: { updatedAtMs: BigInt(db.settings.updatedAtMs ?? now()), hasSeenOnboarding: true,
  autoReviewInstructions: { ...AR.rules(), effectiveApprovalMode: AR.modeOf() }, userTimeZoneOverride: db.settings.tzOverride ?? '',
  mainAgentId: ensureMain()[0], termsSeenAtMs: BigInt(db.settings.termsSeenAtMs ?? now()) } });

H('ListAgents', () => { ensureMain(); return { agents: Object.values(db.agents).map(agentOut) }; });
H('ListTeamAgents', () => ({}));
H('EnsureDefaultMainAgent', () => { const [id, created] = ensureMain(); return { agentId: id, outcome: created ? 1 : 3 }; });
H('GetUserRuntimeSettings', settingsOut);
H('UpdateUserRuntimeSettings', req => {
  if (req.autoReviewInstructions) { const a = req.autoReviewInstructions; Object.assign(AR.rules(), { isEnabled: a.isEnabled, allowInstructions: [...a.allowInstructions], blockInstructions: [...a.blockInstructions], approvalMode: a.approvalMode || AR.rules().approvalMode }); }
  if (req.userTimeZoneOverride !== undefined) db.settings.tzOverride = req.userTimeZoneOverride;
  db.settings.updatedAtMs = now(); save(); return settingsOut();
});
H('ResolveAutoReviewApproval', req => { for (const id of [req.requestId, ...(req.groupRequestIds || [])]) AR.resolve(id, req.resolution); return { dispatched: true }; });
H('SetMainAgent', req => { if (db.agents[req.agentId]) db.settings.mainAgentId = req.agentId; save(); return settingsOut(); });
function createAndKick(req) {
  const a = createAgent(req); T.emitRoster(a.id, 1, agentOut(a));
  if (req.kickstartRequested && !req.introductionSuppressed) setTimeout(() => E.kickstart(a.id), 300);
  return a;
}
H('CreateAgent', req => ({ agent: agentOut(createAndKick(req)), harness: 2 }));
H('CreateTemporalAgent', req => ({ agent: agentOut(createAndKick(req)) }));
H('UpdateAgent', req => {
  const a = db.agents[req.id]; if (!a) return {};
  for (const k of ['name', 'description', 'title', 'avatarShape', 'avatarColor', 'publicDescription']) if (req[k] || !req.partialUpdate) if (req[k] !== undefined && req[k] !== '') a[k] = req[k];
  if (req.avatarChange?.case === 'avatarDataUrl') { a.avatarUrl = req.avatarChange.value; a.avatarVersion = (a.avatarVersion ?? 1) + 1; }
  if (req.avatarChange?.case === 'clearAvatar') { a.avatarUrl = ''; a.avatarVersion = (a.avatarVersion ?? 1) + 1; }
  a.updatedAtMs = now(); save(); return { agent: agentOut(a) };
});
H('DeleteAgent', req => { if (db.agents[req.id]?.kind !== 2) { import('./box.mjs').then(BX => BX.forgetBot(req.id)).catch(() => {}); import('./browsers.mjs').then(WB => WB.forget(req.id)).catch(() => {}); } delete db.agents[req.id]; TH.removeBot(req.id); if (db.settings.mainAgentId === req.id) delete db.settings.mainAgentId; save(); return {}; });
H('ListDeletedAgentIds', () => ({}));
H('CreateRoom', req => { const r = ROOMS.create(req, createAgent); T.emitRoster(r.id, 1, agentOut(r)); return { agent: agentOut(r) }; });
H('SetRoomMembers', req => { const r = ROOMS.setMembers(req.agentId, req.memberAgentIds); if (r) T.emitRoster(r.id, 5, agentOut(r)); return r ? { agent: agentOut(r) } : {}; });
H('AddRoomPeople', req => ({ agent: db.agents[req.agentId] ? agentOut(db.agents[req.agentId]) : undefined }));
H('RemoveRoomPeople', req => ({ agent: db.agents[req.agentId] ? agentOut(db.agents[req.agentId]) : undefined }));

// ---- transcripts / chat -----------------------------------------------------
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as E from './engine.mjs';

const liveState = id => { const ho = HO.current(id); return { agentId: id, isRunning: T.isLive(id), updatedAtMs: BigInt(now()), staleAfterMs: 120000n, ...(ho ? { boxHandoffRequestId: ho.requestId, boxHandoffInstruction: ho.instruction } : {}) }; };
H('ListTranscriptEntries', req => ({
  entries: T.list(req.agentId, Number(req.beforeSeq || 0), req.limit).reverse().map(T.toWire), generation: T.GENERATION, updatedSeqLocked: true }));

H('WatchTranscripts', async function* (req, ctx) {
  const q = []; let wake = null; const push = f => { q.push(f); wake?.(); };
  const cursors = new Map(req.cursors.map(c => [c.agentId, c]));
  const watching = id => cursors.size === 0 || cursors.has(id) || req.includeUnlistedAgents;
  push({ frame: { case: 'connected', value: { streamId: rid('w_'), serverTimeMs: BigInt(now()), absoluteLifetimeMs: 3600000n } } });
  for (const c of req.cursors) {
    const fresh = c.generation !== T.GENERATION;
    const rows = fresh ? T.list(c.agentId, 0, 200) : T.since(c.agentId, Number(c.afterUpdatedSeq));
    if (fresh && c.generation) push({ frame: { case: 'cleared', value: { agentId: c.agentId, newGeneration: T.GENERATION, sessionId: c.sessionId } } });
    if (rows.length || fresh) push({ frame: { case: 'rows', value: { agentId: c.agentId, generation: T.GENERATION, entries: rows.map(T.toWire), replay: true, sessionId: c.sessionId } } });
  }
  push({ frame: { case: 'agentState', value: { live: Object.keys(db.agents).map(liveState), snapshot: true } } });
  // Changes to rows not yet taken by the reader join its last waiting frame, so a slow reader is owed each row once.
  const offRows = T.onRows((agentId, rows) => {
    if (!watching(agentId)) return;
    const tail = q.at(-1);
    if (tail?.agentId === agentId) for (const r of rows) tail.rows.set(r.seq, r);
    else push({ agentId, rows: new Map(rows.map(r => [r.seq, r])) });
  });
  const offLive = T.onLive(agentId => push({ frame: { case: 'agentState', value: { live: [liveState(agentId)] } } }));
  const offRoster = T.onRoster((agentId, kind, agent) => push({ frame: { case: 'rosterChanged', value: { kind, agentId, changedAtMs: BigInt(now()), ...(agent ? { agent } : {}) } } }));
  const offState = T.onStateChanged((agentId, families) => push({ frame: { case: 'agentStateChanged', value: { agentId, families, changedAtMs: BigInt(now()) } } }));
  const hb = setInterval(() => push({ frame: { case: 'heartbeat', value: { serverTimeMs: BigInt(now()) } } }), 15000);
  try {
    while (!ctx.signal.aborted) {
      while (q.length) {
        const f = q.shift();
        yield f.rows ? { frame: { case: 'rows', value: { agentId: f.agentId, generation: T.GENERATION, entries: [...f.rows.values()].map(T.toWire) } } } : f;
      }
      await new Promise(r => { wake = r; ctx.signal.addEventListener('abort', r, { once: true }); });
      wake = null;
    }
  } finally { offRows(); offLive(); offRoster(); offState(); clearInterval(hb); q.length = 0; }
});

// threadId names one of the Bot's threads. Without it the message is for the Bot's main chat.
H('SendUserMessage', req => {
  req.attachmentPaths ??= []; req.attachmentNames ??= [];
  const chat = req.threadId || req.agentId;
  if (!db.agents[req.agentId] || TH.botOf(chat) !== req.agentId) return { dispatched: false, delivery: 4, refusal: { failureCode: 'not_found', message: 'No such Bot' } };
  const dup = !!T.find(chat, req.messageId);
  if (dup) return { dispatched: true, delivery: 3, mode: 3 };
  req.attachmentPaths.forEach((p, i) => T.append(chat, { kind: 'user-attachment', file_path: p, name: req.attachmentNames[i] || p.split('/').pop(), ...F.describe(p), clientNonce: req.messageId || undefined }));
  TH.titleFrom(chat, req.text);
  const urow = T.append(chat, { id: req.messageId || rid('m_'), clientNonce: req.messageId || undefined, kind: 'message', role: 'user', content: req.text, timestampMs: Number(req.sentAtMs) || now(),
    ...(req.attachmentPaths?.length ? { attachments: req.attachmentPaths.map((p, i) => ({ path: p, name: req.attachmentNames[i] })) } : {}) });
  const text = req.text + F.attachedNote(req.attachmentPaths);
  const onTasksPage = req.sendPage === 1 || !!req.taskId;
  if (onTasksPage) E.sendUserMessage(req.agentId, TK.fromMessage(req.agentId, text, req.taskId));
  else if (ROOMS.isRoom(req.agentId)) ROOMS.onUserMessage(req.agentId, text);
  // A waiting question is answered only from the chat it was asked in.
  else if (TH.here(req.agentId) !== chat || (!ASK.answer(req.agentId, text) && !MAC.steer(req.agentId, text))) E.sendUserMessage(req.agentId, text, undefined, { fromUser: true, rowId: urow.entryId, thread: chat });
  return { dispatched: true, delivery: 2, mode: 3, workflowId: rid('wf_') };
});
JOBS.wire({
  busy: id => E.runningIds().includes(id) || T.isLive(id), stop: id => E.interrupt(id),
  start: (id, text, prompt) => { T.append(id, { id: rid('m_'), kind: 'message', role: 'user', content: text, timestampMs: now() }); E.sendUserMessage(id, prompt); },
  say: (id, text) => call(svc + 'SendUserMessage', { agentId: id, text, messageId: rid('m_') }),
  answer: (id, entryId, value) => call(svc + 'RespondWidget', { agentId: id, entryId, value }),
});
H('GetSendStatus', () => ({}));
H('InterruptAgentRun', req => { E.interrupt(req.agentId); return {}; });
// Start the model afresh in one thread (the main chat unless threadId names another). Its sessions go and its messages
// stay. A Claude plan session is closed by a hand-over, so the Bot first writes itself a note to carry across.
H('StartFreshConversation', req => {
  const a = db.agents[req.agentId], chat = req.threadId || req.agentId, t = a && TH.get(chat);
  if (t?.bot !== req.agentId) return {};
  const handOver = E.canHandOver(a.id, chat);
  TH.forget(chat, { keepSession: handOver });
  if (handOver) { t.wantsFresh = true; TH.keep(t); }
  T.append(chat, { kind: 'notice', text: handOver ? `${a.name} is saving its notes, then carries on in a fresh session. The messages above stay here.` : `Fresh start. ${a.name} no longer has the messages above in mind. They stay here for you to read.` });
  if (handOver) E.startHandover(a.id, chat);
  return {};
});

// ---- routines (automations) ------------------------------------------------------------------------
import * as R from './routines.mjs';
import * as W from './watch.mjs';
import * as MCP from './mcp.mjs';
import * as MAC from './mac.mjs';
MAC.onUnheard((text) => E.sendUserMessage(db.settings.mainAgentId, text));
const autos = agentId => R.forAgent(agentId).map(R.wire);
H('ListAgentAutomations', req => ({ automations: autos(req.agentId) }));
H('ListAccountAutomations', req => ({ agents: (req.agentIds.length ? req.agentIds : Object.keys(db.agents)).map(id => ({ agentId: id, automations: autos(id) })) }));
H('ListAgentRoutines', req => ({ routines: R.forAgent(req.agentId).map(R.routineWire), routinePolicy: { allowCollaboratorCreation: true, viewerAllowedActions: [1, 2] } }));
H('SetAgentAutomationEnabled', req => { R.update(req.automationId, { isEnabled: req.isEnabled }); return { automations: autos(req.agentId) }; });
H('SetAgentRoutineEnabled', req => ({ routine: R.routineWire(R.update(req.automationId, { isEnabled: req.isEnabled })) }));
H('DeleteAgentAutomation', req => { R.remove(req.automationId); return { automations: autos(req.agentId) }; });
H('RunAgentAutomationNow', req => { R.runNow(req.automationId); return {}; });
H('RerunAgentAutomationFromCard', req => { R.runNow(req.automationId); return {}; });

R.startScheduler(E.runFresh, E.noteRoutine);
W.begin(E.runFresh, E.noteRoutine);
GW.start(E, ROOMS);
TEAMS.wire(f => { const a = createAgent(f); T.emitRoster(a.id, 1, agentOut(a)); return a; }, f => { const r = ROOMS.create(f, createAgent); T.emitRoster(r.id, 1, agentOut(r)); return r; });
ROOMS.wire(E.runFresh);
BK.startAuto();
const SHAPES = ['pebble', 'cloud', 'teardrop'], COLORS = ['blue', 'green', 'orange', 'red', 'purple', 'pink'];
MCP.setHooks({
  createBot: ({ name, purpose, instructions, color, shape }) => {
    const pick = (list, v) => list.includes(v) ? v : list[Math.floor(Math.random() * list.length)];
    return createAndKick({ name, purpose, title: purpose, description: instructions, avatarShape: pick(SHAPES, shape), avatarColor: pick(COLORS, color), kickstartRequested: true });
  },
  updateBot: (id, { name, purpose, instructions }) => {
    const a = db.agents[id]; if (!a) return;
    if (name) a.name = String(name).slice(0, 40); if (purpose) { a.purpose = a.title = String(purpose).slice(0, 120); } if (instructions) a.description = String(instructions).slice(0, 4000);
    a.updatedAtMs = now(); save(); T.emitRoster(id, 2, agentOut(a));
  },
  sendToBot: (to, text, from) => {
    const fromBot = db.agents[from];
    if (db.agents[from] && db.agents[to]) SUB.track(from, to, text);
    T.append(to, { kind: 'message', role: 'user', content: text, fromAgent: { id: from, name: fromBot?.name ?? 'Bot' }, toAgent: { id: to } });
    E.sendUserMessage(to, `[Task from your fellow Bot “${fromBot?.name}” (id ${from}). Do it, and when you have the result or finish, report back to “${fromBot?.name}” with mcp__brok__message_bot so they can tell the user. Always report back on completion, even a one-line "done".]\n\n${text}`);
  },
});
T.onLive((agentId, isRunning) => { if (!isRunning) SUB.clearChild(agentId); });
H('ListSubagents', req => ({
  subagents: SUB.forParent(req.agentId).map(s => ({
    subagentId: s.childId, subagentType: db.agents[s.childId]?.name ?? 'Bot', title: s.title,
    startedAtMs: BigInt(s.startedAt), freshUntilMs: BigInt(Date.now() + 120000),
  })),
}));

H('EndBoxHandoff', req => ({ dispatched: HO.end(req.agentId, req.requestId, req.trigger) }));

H('RespondWidget', req => {
  const chat = TH.find(req.agentId, req.entryId)?.chat ?? req.agentId;
  T.append(chat, { kind: 'message', role: 'user', content: req.value, replyTo: req.entryId });
  const ok = ASK.answer(req.agentId, req.value, req.entryId);
  if (!ok) E.sendUserMessage(req.agentId, req.value, undefined, { thread: chat });
  return { accepted: true };
});
H('DismissWidget', req => { ASK.answer(req.agentId, '(the user dismissed the question)', req.entryId); return {}; });

H('SubmitUserForm', req => {
  const values = Object.fromEntries(Object.entries(req.values || {}).map(([k, v]) => [k, String(v)]));
  const ok = FORM.submit(req.agentId, req.entryId, values);
  return { accepted: ok };
});
H('DismissUserForm', req => {
  FORM.dismiss(req.agentId, req.entryId, req.mode === 2 || req.mode === 'ESCALATED' ? 'escalated' : 'dismissed');
  return { accepted: true };
});

H('GetIMessageDraftSender', () => DRAFT.senderReady());
H('SendDraft', async req => {
  if (req.imessage) return DRAFT.send(req.agentId, req.entryId, req.imessage);
  return { accepted: false, refusal: { message: 'This kind of message can only be sent through a connected account, which Brok does not have yet.' } };
});
H('DiscardDraft', req => DRAFT.discard(req.agentId, req.entryId));

// ---- skills & memories -----------------------------------------------------------------------------
import * as SK from './skills.mjs';
const skillOut = s => ({ name: s.name, description: s.description, content: s.body, sourcePath: '' });
H('ListAgentSkills', req => ({ skills: SK.list(req.agentId).map(s => ({ id: s.id, name: s.name, description: s.description, body: s.body, source: 'bot' })) }));
H('AddAgentSkill', req => ({ skill: SK.save(req.agentId, req) }));
H('UpdateAgentSkill', req => ({ skill: SK.save(req.agentId, req) }));
H('RemoveAgentSkill', req => { SK.remove(req.agentId, req.name); return {}; });
H('ListAgentTasks', req => TK.wireList(req.agentId, req.includeRecentlyDone !== false));
H('MarkAgentTaskDone', req => ({ tasks: TK.markDone(req.agentId, req.taskId) }));
H('MarkAgentTaskRead', req => ({ tasks: TK.markRead(req.agentId, req.taskId) }));
H('SetAgentTaskPinned', req => ({ tasks: TK.setPinned(req.agentId, req.taskId, !!req.pinned) }));
H('ListUserBotMemories', () => ({ memories: MEM.confirmed().map(m => ({ factId: m.id, text: m.text, learnedAtMs: BigInt(m.createdAt) })) }));

// ---- search ------------------------------------------------------------------------------------------
H('SearchTranscripts', req => {
  const q = req.query.trim().toLowerCase(); if (!q || req.target === 2) return { complete: true };
  // A Bot's search covers all its threads. A hit names its Bot and, when it is not in the main chat, its thread.
  const hits = T.search(q, { chats: req.agentId ? TH.list(req.agentId).map(t => t.id) : null, limit: req.limit || 50 });
  return { messageMatches: hits.map(({ id, row, text, at }) => ({ agentId: TH.botOf(id) ?? id, threadId: TH.botOf(id) && TH.botOf(id) !== id ? id : '', entryId: row.entryId, seq: BigInt(row.seq), role: row.body.role === 'user' ? 'user' : 'assistant', timestampMs: BigInt(row.body.timestampMs ?? 0),
    snippet: (at > 40 ? '…' : '') + text.slice(Math.max(0, at - 40), at + q.length + 80) })), complete: true };
});

// ---- attachments ---------------------------------------------------------------------------------------
import * as F from './files.mjs';
import { PORT } from './server.mjs';
const BASE = `http://127.0.0.1:${PORT}`;
H('BeginAttachmentUpload', req => F.begin(req, BASE));
H('CompleteAttachmentUpload', req => F.complete(req.uploadToken));
H('AbortAttachmentUpload', () => ({}));
H('UploadAgentAttachmentChunk', req => F.chunk(req));
H('ResolveAttachmentReads', req => ({ reads: req.paths.map(p => F.readUrl(p, BASE)) }));
H('ReadAgentAttachmentChunk', req => F.readChunk(req.path, req.offset, req.length));

// ---- voice: one-shot transcription (voice memos etc.) ---------------------------------------------
import * as STT from './stt.mjs';
handle('AiService/TranscribeAudio', async req => { const t0 = now(); const text = await STT.transcribeFile((typeof req.audio === 'string' ? Buffer.from(req.audio, 'base64') : Buffer.from(req.audio || [])), req.mimeType, req.language); return { text, transcriptionTimeMs: BigInt(now() - t0) }; });
import * as TTS from './tts.mjs';
handle('AiService/TextToSpeech', async req => { const t0 = now(); const r = await TTS.read(req.text.trim(), req.voiceId); return { ...r, synthesisTimeMs: BigInt(now() - t0) }; });

// ---- secrets -------------------------------------------------------------------------------------------
import * as SEC from './secrets.mjs';
import * as U from './usage.mjs';
import * as ACC from './accounts.mjs';
import * as HO from './handoff.mjs';
import * as BK from './backup.mjs';
import * as ROOMS from './rooms.mjs';
import * as GW from './gateway.mjs';
import * as TEAMS from './teams.mjs';
H('SubmitSecret', req => ({ accepted: SEC.submit(req.entryId, req.value) }));
