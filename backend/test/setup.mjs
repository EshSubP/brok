// Every test file imports this first, so nothing under test reads or writes the real Brok data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'brok-test-'));
process.env.BROK_DATA = DATA;
process.env.BROK_KEYS_FILE = path.join(DATA, 'keys.json');
// No test may start, or run anything in, a container app that happens to be installed here.
process.env.BROK_BOX_RUNTIME = 'none';
process.on('exit', () => fs.rmSync(DATA, { recursive: true, force: true }));
