import dns from 'node:dns/promises';
import { spawnSync, execFile } from 'node:child_process';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { db, save, now } from './store.mjs';
import * as FORM from './forms.mjs';
import { mascotGet, mascotPost } from './mascotlink.mjs';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';

const KEYCHAIN = 'Brok Mail';
const INTERNET_ACCOUNTS = 'x-apple.systempreferences:com.apple.Internet-Accounts-Settings.extension';
const DISK_ACCESS = 'Full Disk Access is needed to read Apple Mail. Ask the user to switch on "Brok" in System Settings > Privacy & Security > Full Disk Access (the pane has been opened for them), then try again.';

const APP_PASSWORD_WHY = 'Why: an app password is a separate key made only for Brok. Your real password stays private, it only opens your mail, and you can delete it any time on the same page to cut Brok off.';

const appleMailSteps = (kind) => [
  `Open System Settings > Internet Accounts (I have opened it) and add the ${kind} account.`,
  'Sign in the way your company or provider asks, and make sure Mail is switched on for it.',
  'Open the Mail app once so it downloads the inbox, then tell me it is done.',
];

const PROVIDERS = {
  google: {
    name: 'Gmail', imap: ['imap.gmail.com', 993], page: 'https://myaccount.google.com/apppasswords', squash: true,
    steps: [
      'Make sure 2-Step Verification is on for this Google account.',
      'On the Google page I opened, sign in to this account and create an app password called Brok.',
      'Copy the 16 letter code Google shows and paste it into the secure box.',
    ],
    refused: 'Google refused it. Check it was the 16 letter app password (not the normal password) and that it was made while signed in to this exact account.',
  },
  'google-work': {
    name: 'Google Workspace', imap: ['imap.gmail.com', 993], page: 'https://myaccount.google.com/apppasswords', squash: true, mailKind: 'Google',
    steps: [
      'Make sure 2-Step Verification is on for this work account.',
      'On the Google page I opened, sign in to this account and create an app password called Brok.',
      'Copy the 16 letter code and paste it into the secure box.',
      'If Google says the setting is not available, your company has switched app passwords off. Close the box and I will use Apple Mail instead.',
    ],
    refused: 'Google refused it. Either it was not an app password, or the company blocks them. If app passwords are not available, connect it through Apple Mail instead (call connect_email again with via "apple_mail").',
  },
  icloud: {
    name: 'iCloud Mail', imap: ['imap.mail.me.com', 993], page: 'https://account.apple.com/account/manage',
    steps: [
      'On the Apple Account page I opened, go to Sign-In and Security, then App-Specific Passwords.',
      'Create one called Brok.',
      'Copy the code and paste it into the secure box.',
    ],
    refused: 'Apple refused it. It needs an app specific password from account.apple.com, not the Apple Account password.',
  },
  yahoo: {
    name: 'Yahoo Mail', imap: ['imap.mail.yahoo.com', 993], page: 'https://login.yahoo.com/account/security', squash: true,
    steps: ['On the Yahoo security page I opened, choose Generate app password and call it Brok.', 'Copy the code and paste it into the secure box.'],
    refused: 'Yahoo refused it. It needs a generated app password, not the normal password.',
  },
  aol: {
    name: 'AOL Mail', imap: ['imap.aol.com', 993], page: 'https://login.aol.com/account/security', squash: true,
    steps: ['On the AOL security page I opened, choose Generate app password and call it Brok.', 'Copy the code and paste it into the secure box.'],
    refused: 'AOL refused it. It needs a generated app password, not the normal password.',
  },
  fastmail: {
    name: 'Fastmail', imap: ['imap.fastmail.com', 993], page: 'https://app.fastmail.com/settings/security',
    steps: ['In the Fastmail settings I opened, go to Privacy and Security, then Manage app passwords.', 'Create one called Brok with mail (IMAP) access.', 'Copy it and paste it into the secure box.'],
    refused: 'Fastmail refused it. It needs an app password with IMAP access.',
  },
  zoho: {
    name: 'Zoho Mail', page: 'https://accounts.zoho.com/home#security/app_password', askHost: true,
    steps: ['On the Zoho page I opened, create an app password called Brok.', 'Make sure IMAP access is on in Zoho Mail settings.', 'Paste the app password into the secure box.'],
    refused: 'Zoho refused it. Use an app password and check IMAP is switched on in Zoho Mail settings.',
  },
  microsoft: {
    name: 'Outlook', route: 'mail', mailKind: 'Outlook.com',
    why: 'Microsoft no longer lets apps read mail with a password, so this one goes through Apple Mail, which signs in the proper Microsoft way.',
  },
  'microsoft-work': {
    name: 'Microsoft 365', route: 'mail', mailKind: 'Microsoft Exchange',
    why: 'Work Microsoft accounts only allow the official Microsoft sign in, so this one goes through Apple Mail, which handles that sign in and any company approval.',
  },
  proton: {
    name: 'Proton Mail', route: 'mail',
    why: 'Proton encrypts mail end to end, so it needs Proton Mail Bridge.',
    steps: ['Install Proton Mail Bridge from proton.me/mail/bridge and sign in.', 'In Bridge, choose to set up Apple Mail for this address.', 'Open the Mail app once, then tell me it is done.'],
  },
  other: {
    name: 'email', askHost: true,
    steps: [
      'Use your normal email password.',
      'If your provider has 2 step sign in, make an app password in its security settings and use that instead.',
      'Add the incoming mail server if you know it; otherwise I will find it.',
    ],
    refused: 'The mail server refused the password. If the provider uses 2 step sign in, it needs an app password. If it is a work account that uses a company sign in page, connect it through Apple Mail instead (call connect_email again with via "apple_mail").',
  },
};

const DOMAINS = [
  [/^(gmail|googlemail)\.com$/, 'google'], [/^(icloud|me|mac)\.com$/, 'icloud'], [/^(outlook|hotmail|live|msn)\./, 'microsoft'],
  [/^(yahoo|ymail|rocketmail)\./, 'yahoo'], [/^(aol|aim)\./, 'aol'], [/^fastmail\./, 'fastmail'], [/^zoho(mail)?\./, 'zoho'],
  [/^(proton\.me|protonmail\.(com|ch)|pm\.me)$/, 'proton'],
];
const MX = [
  [/google(mail)?\.com$/, 'google-work'], [/(outlook\.com|office365\.us)$/, 'microsoft-work'], [/(icloud|me)\.com$/, 'icloud'],
  [/messagingengine\.com$/, 'fastmail'], [/zoho/, 'zoho'], [/protonmail\.ch$/, 'proton'], [/yahoodns\.net$/, 'yahoo'],
];

const accounts = () => (db.emailAccounts ??= []);
const clean = (a) => String(a || '').trim().toLowerCase();
const open = (target) => P.open(target);

async function detect(address) {
  const domain = address.split('@')[1];
  for (const [re, kind] of DOMAINS) if (re.test(domain)) return kind;
  const mx = await dns.resolveMx(domain).catch(() => []);
  for (const { exchange } of mx) for (const [re, kind] of MX) if (re.test(exchange.toLowerCase())) return kind;
  return 'other';
}

async function serverCandidates(domain, given) {
  if (given) { const [h, port] = given.split(':'); return [[h, Number(port) || 993]]; }
  const srv = await dns.resolveSrv(`_imaps._tcp.${domain}`).catch(() => []);
  return [...srv.filter((s) => s.name && s.name !== '.').map((s) => [s.name, s.port]), [`imap.${domain}`, 993], [`mail.${domain}`, 993]];
}

const keySet = (address, password) => KS.write(KEYCHAIN, address, password);
const keyGet = (address) => KS.read(KEYCHAIN, address);
const keyDelete = (address) => KS.remove(KEYCHAIN, address);

async function withImap(acct, fn, password) {
  const client = new ImapFlow({
    host: acct.host, port: acct.port, secure: acct.port !== 143, logger: false,
    auth: { user: acct.address, pass: password ?? keyGet(acct.address) },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 60_000,
  });
  client.on('error', () => {});
  await client.connect();
  try { return await fn(client); } finally { await client.logout().catch(() => client.close()); }
}

function remember(entry) {
  const list = accounts().filter((a) => a.address !== entry.address);
  list.push({ ...entry, connectedAt: now() });
  db.emailAccounts = list; save();
}

async function appleMailAccounts() {
  const r = await mascotGet('/mail?stats=1', { forbidden: DISK_ACCESS });
  return r.json();
}

async function viaAppleMail(address, p) {
  const st = await appleMailAccounts();
  const hit = st.accounts?.find((a) => a.addresses.includes(address));
  if (hit) {
    remember({ address, provider: p.name, route: 'mail', mailId: hit.id });
    return `Connected ${address} through Apple Mail. Brok reads it from Mail on this Mac; nothing is stored by Brok.`;
  }
  open(INTERNET_ACCOUNTS);
  const steps = p.steps || appleMailSteps(p.mailKind || 'email');
  return [
    `${address} is not in Apple Mail yet. ${p.why || ''}`.trim(),
    'Tell the user these steps in short, friendly words:',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    `When they say it is done, call connect_email again for ${address}.`,
  ].join('\n');
}

export async function connect(agentId, { address, via }) {
  address = clean(address);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error('That does not look like an email address.');
  const kind = await detect(address);
  const p = PROVIDERS[kind];
  if (via === 'apple_mail' || p.route === 'mail') return viaAppleMail(address, { ...p, mailKind: p.mailKind || p.name });
  if (p.page) open(p.page);
  const fields = [{ id: 'password', label: p.page ? 'App password' : 'Password', type: 'password', required: true }];
  if (p.askHost) fields.push({ id: 'server', label: 'Incoming mail server (optional)', type: 'text', placeholder: 'imap.example.com' });
  let values = null;
  const answer = await FORM.ask(agentId, {
    title: `Connect ${address}`,
    instruction: [...(p.page ? [APP_PASSWORD_WHY] : []), ...p.steps.map((s, i) => `${i + 1}. ${s}`)].join('\n'),
    fields,
  }, { onValues: (v) => { values = v; } });
  if (!values?.password) return `The user did not finish connecting ${address} ${answer}. If they could not make an app password, offer Apple Mail (connect_email with via "apple_mail").`;
  return join(address, p, values).catch((e) => `Not connected. ${e.message}`);
}

async function join(address, p, { password: given, server }) {
  const password = p.squash ? String(given || '').replace(/\s+/g, '') : String(given || '').trim();
  if (!password) throw new Error('Paste the password into the box first.');
  const hosts = p.imap ? [p.imap] : await serverCandidates(address.split('@')[1], String(server || '').trim());
  for (const [host, port] of hosts) {
    let st;
    try { st = await withImap({ address, host, port }, (c) => c.status('INBOX', { messages: true, unseen: true }), password); }
    catch (e) { if (e.authenticationFailed || /auth|login|credentials/i.test(e.responseText || e.message)) throw new Error(p.refused); continue; }
    keySet(address, password);
    remember({ address, provider: p.name, route: 'imap', host, port });
    return `Connected ${address} (${p.name}). The password is in the macOS Keychain, never shown to any bot. Inbox: ${st.messages} emails, ${st.unseen} unread.`;
  }
  throw new Error(`Could not reach a mail server for ${address}. Ask the user for the incoming (IMAP) server name from their provider's help pages, or connect it through Apple Mail (via "apple_mail").`);
}

const GOOD_ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export async function lookUp(given) {
  const address = clean(given);
  if (!GOOD_ADDRESS.test(address)) throw new Error('That does not look like an email address.');
  const p = PROVIDERS[await detect(address)];
  return { address, name: p.name, page: p.page || '', viaMail: p.route === 'mail', steps: (p.steps || []).map((s) => s.replace('the secure box', 'the box')) };
}
export async function throughMail(address) {
  const p = PROVIDERS[await detect(address)];
  return { connected: (await viaAppleMail(address, { ...p, mailKind: p.mailKind || p.name })).startsWith('Connected') };
}
export async function signIn(address, values) {
  const p = PROVIDERS[await detect(address)];
  return join(address, p, values).catch((e) => { throw new Error(e.message.startsWith('Could not reach') ? 'Brok could not reach the mail server for that address. Ask Brok in the chat to connect it, and it will help you find the right one.' : e.message.replace(/ ?\(call connect_email[^)]*\)/, '')); });
}

export function disconnect({ address }) {
  address = clean(address);
  const had = accounts().some((a) => a.address === address);
  db.emailAccounts = accounts().filter((a) => a.address !== address); save();
  keyDelete(address);
  return had ? `Disconnected ${address} and removed its password from the Keychain.` : `${address} was not connected.`;
}

export function list() {
  if (!accounts().length) return 'No email accounts are connected. Offer to connect one with connect_email.';
  return accounts().map((a) => `- ${a.address} (${a.provider}, ${a.route === 'mail' ? 'through Apple Mail' : 'direct'})`).join('\n');
}

const pick = (account) => {
  const all = accounts();
  if (!all.length) throw new Error('No email accounts are connected. Offer to connect one with connect_email.');
  if (!account) return all;
  const hit = all.filter((a) => a.address === clean(account));
  if (!hit.length) throw new Error(`${account} is not connected. Connected: ${all.map((a) => a.address).join(', ')}`);
  return hit;
};

const snippet = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 240);
const when = (d) => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function recentImap(acct, { hours, unreadOnly, limit }) {
  const since = new Date(Date.now() - hours * 3600_000);
  return withImap(acct, async (c) => {
    const lock = await c.getMailboxLock('INBOX', { readOnly: true });
    try {
      const uids = (await c.search({ since, ...(unreadOnly ? { seen: false } : {}) }, { uid: true })) || [];
      const out = [];
      for await (const m of c.fetch(uids.slice(-limit), { uid: true, envelope: true, flags: true, internalDate: true, source: { start: 0, maxLength: 20000 } }, { uid: true })) {
        if (m.internalDate < since) continue;
        const parsed = await simpleParser(m.source).catch(() => null);
        const from = m.envelope.from?.[0] || {};
        out.push({ id: `${acct.address}:${m.uid}`, at: m.internalDate, from: from.name ? `${from.name} <${from.address}>` : from.address, subject: m.envelope.subject || '(no subject)', unread: !m.flags.has('\\Seen'), snippet: snippet(parsed?.text) });
      }
      return out;
    } finally { lock.release(); }
  });
}

async function recentMail(acct, { hours, unreadOnly, limit }) {
  const r = await mascotGet(`/mail?account=${encodeURIComponent(acct.mailId)}&hours=${hours}&limit=${limit}`, { forbidden: DISK_ACCESS });
  return (await r.json()).filter((m) => !unreadOnly || m.unread).map((m) => ({ ...m, id: `${acct.address}:m${m.id}` }));
}

export const connected = () => accounts().length > 0;
// An account that cannot be read is skipped, and failed hears of it.
export async function newSince({ account, since, failed = () => {} }) {
  let accts; try { accts = pick(account); } catch { return []; }
  const hours = Math.min(48, Math.max(1, Math.ceil((Date.now() - since) / 3600_000) + 1));
  const lists = await Promise.all(accts.map(async (acct) => {
    try { return (await (acct.route === 'mail' ? recentMail(acct, { hours, unreadOnly: true, limit: 20 }) : recentImap(acct, { hours, unreadOnly: true, limit: 20 })))
      .filter((m) => +new Date(m.at) > since).map((m) => ({ ...m, account: acct.address })); } catch (e) { failed(e); return []; }
  }));
  return lists.flat().sort((a, b) => new Date(a.at) - new Date(b.at));
}

export async function read({ account, hours, unread_only: unreadOnly, limit }) {
  const opts = { hours: Math.min(720, Math.max(1, Number(hours) || 24)), unreadOnly: !!unreadOnly, limit: Math.min(100, Math.max(1, Number(limit) || 40)) };
  const parts = await Promise.all(pick(account).map(async (acct) => {
    try {
      const list = await (acct.route === 'mail' ? recentMail(acct, opts) : recentImap(acct, opts));
      list.sort((a, b) => new Date(b.at) - new Date(a.at));
      const unread = list.filter((m) => m.unread).length;
      const lines = list.map((m) => `- [${m.id}] ${when(m.at)}${m.unread ? ' (unread)' : ''} from ${m.from}: ${m.subject}${m.snippet ? `\n  ${m.snippet}` : ''}`);
      return `## ${acct.address} (${list.length} in the last ${opts.hours}h, ${unread} unread)\n${lines.join('\n') || 'Nothing new.'}`;
    } catch (e) {
      return `## ${acct.address}\nCould not read it: ${e.authenticationFailed ? 'the password stopped working, so it needs reconnecting with connect_email' : e.message}`;
    }
  }));
  return parts.join('\n\n').slice(0, 60000);
}

function splitId(id) {
  const at = String(id).lastIndexOf(':');
  const acct = accounts().find((a) => a.address === clean(String(id).slice(0, at)));
  if (!acct || at < 0) throw new Error('Unknown email id. Use an id from read_email.');
  return { acct, key: String(id).slice(at + 1) };
}

async function source(id) {
  const { acct, key } = splitId(id);
  if (acct.route === 'mail') {
    const r = await mascotGet(`/mail/message?id=${encodeURIComponent(key.replace(/^m/, ''))}`, { forbidden: DISK_ACCESS });
    return { acct, raw: Buffer.from(await r.arrayBuffer()) };
  }
  const raw = await withImap(acct, async (c) => {
    const lock = await c.getMailboxLock('INBOX', { readOnly: true });
    try { return (await c.fetchOne(key, { source: true }, { uid: true }))?.source; } finally { lock.release(); }
  });
  if (!raw) throw new Error('That email is no longer in the inbox.');
  return { acct, raw };
}

export async function openEmail({ id }) {
  const { raw } = await source(id);
  const m = await simpleParser(raw);
  const files = (m.attachments || []).filter((a) => a.contentDisposition !== 'inline').map((a) => a.filename).filter(Boolean);
  return [
    `From: ${m.from?.text || ''}`, `To: ${m.to?.text || ''}`, m.cc ? `Cc: ${m.cc.text}` : '', `Date: ${m.date ? when(m.date) : ''}`, `Subject: ${m.subject || ''}`,
    files.length ? `Attachments: ${files.join(', ')}` : '', '', String(m.text || '').trim().slice(0, 15000),
  ].filter((l, i) => l || i > 5).join('\n');
}

export async function draft({ account, to, cc, subject, body, reply_to: replyTo }) {
  let acct, original;
  if (replyTo) { const s = await source(replyTo); acct = s.acct; original = await simpleParser(s.raw); }
  else {
    const options = pick(account);
    if (options.length > 1) throw new Error(`Say which account to draft from: ${options.map((a) => a.address).join(', ')}`);
    acct = options[0];
  }
  const recipient = to || original?.replyTo?.text || original?.from?.text;
  if (!recipient) throw new Error('Who should it go to?');
  const subj = subject || (original ? (/^re:/i.test(original.subject || '') ? original.subject : `Re: ${original.subject || ''}`) : '');
  if (acct.route === 'mail') {
    await mascotPost('/mail/draft', { from: acct.address, to: recipient, cc: cc || '', subject: subj, body: String(body || '') }, { forbidden: 'Brok needs permission to control Mail. Ask the user to allow it when macOS asks, or switch on Mail for "Brok" in System Settings > Privacy & Security > Automation.' });
    return `Draft opened in Apple Mail from ${acct.address}. It goes out only if the user presses Send there.`;
  }
  const refs = original ? [...[].concat(original.references || []), original.messageId].filter(Boolean) : undefined;
  const raw = await new MailComposer({
    from: acct.address, to: recipient, cc: cc || undefined, subject: subj, text: String(body || ''),
    ...(original?.messageId ? { inReplyTo: original.messageId, references: refs } : {}),
  }).compile().build();
  const folder = await withImap(acct, async (c) => {
    const boxes = await c.list();
    const box = boxes.find((b) => b.specialUse === '\\Drafts') || boxes.find((b) => /^drafts$/i.test(b.name));
    if (!box) throw new Error('No Drafts folder found on this account.');
    await c.append(box.path, raw, ['\\Draft', '\\Seen']);
    return box.name;
  });
  return `Draft saved to the ${folder} folder of ${acct.address} (to ${recipient}, "${subj}"). It shows up in their mail app on every device and goes out only if they send it.`;
}
