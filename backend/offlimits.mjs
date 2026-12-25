// The files a Bot may never read, whichever agent runs it. Claude's deny rules, Brok's approvals and the sandboxes
// of the other agent CLIs all take their lists from here.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import * as P from './platform.mjs';

export const BROK_FILES = ['config.json', 'brok-db.json', 'brok-chats.db', 'brok-chats.db-wal', 'brok-chats.db-shm', 'keys.json', 'team.key', 'mascot.token', 'logins.enc', 'apps.enc'];
export const BROK_DIRS = ['claude-accounts', 'claude-local', 'meetings', 'meeting-audio', 'day', 'moved-chats'];
const HOME = os.homedir();
const OWN = ['.codex/auth.json', '.ssh', '.aws/credentials', '.netrc', '.git-credentials', '.config/gh/hosts.yml', 'Library/Keychains'];

const claudeLogins = () => { try { return fs.readdirSync(HOME).filter(n => /^\.claude(-[\w.-]+)?$/.test(n)).map(n => path.join(HOME, n, '.credentials.json')); } catch { return []; } };

// Absolute paths, for a sandbox. A path that does not exist yet is kept, so the rule holds once it does.
export const offLimits = (extra = []) => [...new Set([...[...BROK_FILES, ...BROK_DIRS].map(f => path.join(P.DATA, f)), ...claudeLogins(), ...OWN.map(f => path.join(HOME, f)), ...extra])];
