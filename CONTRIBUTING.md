# Contributing to Brok

Thank you for helping. Changes come in as pull requests, and the maintainer (@buricodes) reviews and merges them.

## The rules

* **Nobody pushes to `main`.** Work in your own fork, on a branch, and open a pull request.
* **Only the maintainer merges and releases.** Do not run `npm run release`, change the version in `package.json` or add version tags. Every copy of Brok updates itself from this repository, so this step stays with one person.
* **Ask first about big changes.** Open an issue before you build a new feature, add a dependency or change how something looks.
* **One change per pull request.** Small ones are reviewed faster.

## Run it from source

You need Node 22 or later. These settings keep your test copy away from a Brok you already use:

```
cd backend
npm install
BROK_DATA=/tmp/brok-dev BROK_KEYS_FILE=/tmp/brok-dev/keys.json BROK_PORT=8895 BROK_HOOK_PORT=8896 npm start
```

Then open `http://127.0.0.1:8895/brok/app`. This runs the Bots and the window. The notch, dictation and Mac control need the packaged Mac app, whose native helpers are built by the maintainer. If you change those, say in the pull request what you could not test.

## Before you open a pull request

* Try the change yourself and say what you tested, and on which system. Add a screenshot if it changes something people see.
* Run `node --check` on every JavaScript file you changed.
* Match the code around yours: clear names, small functions and no comments unless something is truly hard to follow.
* Write text people see in plain UK English, without long dashes.
* Never include keys, passwords, personal details or your own Brok data.

## Take extra care with

Changes to `install.sh`, `backend/updates.mjs`, `backend/guard.mjs`, `backend/approvals.mjs`, `backend/macguard.mjs`, `backend/keystore.mjs`, `tools/` or any dependency are reviewed line by line, because they protect everyone who runs Brok. Explain why the change is needed.

## Security problems

Do not open a public issue. Use **Report a vulnerability** on the Security tab of the repository.
