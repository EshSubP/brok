// Every test file imports this first, so nothing under test reads or writes the real Brok data folder, or runs the
// speech helper installed on this Mac.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'brok-test-'));
process.env.BROK_DATA = DATA;
process.env.BROK_KEYS_FILE = path.join(DATA, 'keys.json');
// No test may start, or run anything in, a container app that happens to be installed here.
process.env.BROK_BOX_RUNTIME = 'none';
process.env.BROK_HEAR = path.join(DATA, 'no-brok-hear');
process.on('exit', () => fs.rmSync(DATA, { recursive: true, force: true }));
