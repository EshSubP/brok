// Settings: which agent runs the Bots, API keys, parallelism, voice.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';

const FILE = process.env.BROK_CONFIG || path.join(P.DATA, 'config.json');
const SECRETS = ['apiKey', 'deepgramKey', 'serverKey'];
const VAULT = 'Brok Settings';
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
const secret = {};
function persist() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 }); fs.chmodSync(FILE, 0o600);
}
function storeSecret(k, v) {
  v = String(v || '');
  if (v) KS.write(VAULT, k, v); else KS.remove(VAULT, k);
  secret[k] = v;
}
{
  let moved = false;
  for (const k of SECRETS) {
    if (cfg[k]) { try { storeSecret(k, cfg[k]); delete cfg[k]; moved = true; } catch { secret[k] = cfg[k]; } }
    else { delete cfg[k]; secret[k] = KS.read(VAULT, k); }
  }
  if (moved) try { persist(); } catch {}
}
export const get = () => ({ ...cfg, ...secret });
export function set(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (SECRETS.includes(k)) storeSecret(k, v);
    else cfg[k] = v;
  }
  persist();
  return get();
}

// ---- machine ----------------------------------------------------------------------------------------------
export function machine() {
  const cores = os.cpus().length, memGB = Math.round(os.totalmem() / 1024 ** 3);
  let chip = os.cpus()[0]?.model ?? '';
  chip = P.cpuName() || chip;
  const weak = memGB < 16 || cores < 8;
  const suggested = Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(memGB / 4), 8));
  return { cores, memGB, chip, weak, suggestedParallel: weak ? Math.min(2, suggested) : suggested };
}
export const maxParallel = () => Number(cfg.maxParallel) || machine().suggestedParallel;

// ---- agent CLIs ---------------------------------------------------------------------------------------------
const which = (name, extra = []) => [...extra, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, path.join(os.homedir(), '.local/bin', name), path.join(os.homedir(), '.claude/local', name), path.join(os.homedir(), '.npm-global/bin', name), `/usr/bin/${name}`]
  .find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
export function agents() {
  return {
    claude: which('claude'),
    codex: which('codex'), gemini: which('gemini'), opencode: which('opencode', [path.join(os.homedir(), '.opencode/bin/opencode')]),
  };
}
export const claudeBin = () => process.env.BROK_CLAUDE || agents().claude;
// Env for agent processes: subscription login by default, API key if the user gave one.
let envExtra = () => ({});
export const setEnvExtra = f => { envExtra = f; };
export const agentEnv = () => ({ ...(cfg.claudeConfigDir ? { CLAUDE_CONFIG_DIR: cfg.claudeConfigDir } : {}), ...envExtra() });
export const claudeHome = () => cfg.claudeConfigDir || path.join(os.homedir(), '.claude');

// 'claude' (Claude Code) or 'api' (any provider key + model). Explicit choice wins; else Claude Code if installed.
export const apiReady = () => !!cfg.apiModel && (!!secret.apiKey || cfg.apiProvider === 'ollama');
export const mode = () => cfg.agentMode || (agents().claude ? 'claude' : 'api');
export function status() {
  const a = agents(), m = machine();
  const agentReady = mode() === 'claude' ? !!a.claude : apiReady();
  return {
    machine: m, agents: a, agentReady, mode: mode(), api: { provider: cfg.apiProvider || null, model: cfg.apiModel || null, hasKey: !!secret.apiKey, baseUrl: cfg.apiBaseUrl || null },
    voice: { deepgram: !!secret.deepgramKey, voiceId: cfg.deepgramVoice || null },
    mac: { speed: cfg.macSpeed || 'normal', rules: cfg.macRules || '' },
    maxParallel: maxParallel(), archiveIdleDays: Math.max(0, Number(cfg.archiveIdleDays) || 0), setupDone: !!cfg.setupDone, useChrome: !!cfg.useChrome,
    needsSetup: !cfg.setupDone || !agentReady,
  };
}
