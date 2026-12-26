# Voice: how Brok listens and speaks

How dictation, the voice check and spoken replies reach an engine, which engines there are, and why it is built this way. Written for whoever adds an engine or changes the Voice page next.

Before this work Brok could only listen and speak through Deepgram, with whisper-cli as a fallback that had to be set up in a terminal. Now each job goes through one file that picks an engine, and Brok can do both on a Mac with no key at all.

## The flow

```
LISTENING                                   SPEAKING

chat box ───┐                               reply text
notch ──────┼─► tape.js                         │
voice check ┘   one recorder, always WAV        ▼
                    │                        tts.mjs
                    ▼                           │
                 stt.mjs                        ▼
                    │                      speaking.mjs
                    ▼                      "who speaks"
               hearing.mjs                      │
               "who listens"         ┌──────────┼──────────┐
                    │                ▼          ▼          ▼
       ┌────────────┼──────────┐  Deepgram  Mac voices  your own
       ▼            ▼          ▼             (say)       speech
   Deepgram   model on Mac  whisper-cli                  server
   (live)          │        (by hand)
                   ▼                       every engine gives the
              brok-hear                    speaker the same sound
           (Swift helper)
                   ▲
           voicemodels.mjs
     downloads Whisper / Parakeet

     Settings, Voice draws both lists from hearing.mjs and speaking.mjs
```

## The pieces

| File | What it does |
| --- | --- |
| `backend/engines.mjs` | The shared part: a list of engines for one job, and which one does it now. |
| `backend/hearing.mjs` | Who listens. Everything that needs words from sound goes through it. |
| `backend/speaking.mjs` | Who speaks. Everything that needs sound from words goes through it. |
| `backend/deepgram.mjs` | Deepgram, for both jobs. The only engine with live words. |
| `backend/hearhelper.mjs` | The helper as the engines on this Mac share it: starts and stops it, asks which engines it runs. |
| `backend/localhear.mjs` | A model on this Mac: names the models for Settings and runs the one in use through the helper. |
| `backend/applehear.mjs` | Apple's recognizer (macOS 26 and later) through the helper. macOS keeps its language files. |
| `backend/voicemodels.mjs` | The model list, downloads, and which model is in use. |
| `backend/whispercpp.mjs` | whisper-cli from Homebrew, for people who set it up by hand. |
| `backend/macvoices.mjs` | The Mac's own voices, through `say`. |
| `backend/speechserver.mjs` | A speech server of your own that answers the way OpenAI's does. |
| `backend/pcm.mjs` | Sound helpers: read and write WAV, change the rate, the two rates below. |
| `backend/voiceops.mjs` | The calls the Voice page makes. It names no engine. |
| `backend/tape.js` | The one recorder in the browser, used by the Brok window and the notch. |
| `backend/settingsvoice.js` | Settings, Voice. It draws what the backend reports and names no engine. |
| `native/hear/` | `brok-hear`, the Swift helper that runs the models. |

## What an engine is

Every engine is an object in a file of its own. `engines.mjs` needs these from all of them:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `logo` | What it is called, in code and in Settings. |
| `ready()` | Whether it can do the job right now. |
| `gives`, `needs` | One line for Settings: what you get, and what is missing while it is not ready. |
| `local` | Nothing leaves this computer. |
| `auto` | Brok may use it without the person having chosen it. |
| `keyed` | It needs a key, kept in Settings, Accounts and keys. |
| `asks`, `answers()`, `answer(values)` | Settings of its own, such as a server address. |

An engine that listens adds `transcribe(buf, mimeType, language)`, and when it has them: `live` and `upgrade` for words while you speak, `warm`, `reach`, `byHand`, and `models()` with `act(action, modelId)` for an engine that keeps models on this computer.

An engine that speaks adds `voices()`, `voice()`, `setVoice(id)`, `speak(text, voiceId)` for a whole clip and `stream(text, voiceId)` for sound as it is made, and when its voices have more than one speed: `speeds`, `speed`, `setSpeed`.

The full list is in the comments at the top of `engines.mjs`, `hearing.mjs` and `speaking.mjs`. Those are the source of truth.

## Which engine does the job

The same rule for both jobs, in `engines.mjs`:

1. The engine the person chose, while it is ready.
2. Otherwise the first ready engine that is `auto`, in the order the list is written.

Listening lists Deepgram, then a model on this Mac, then whisper-cli, all `auto`. Speaking lists Deepgram (`auto`), then Mac voices and the speech server (not `auto`).

The choice is saved as `hearWith` and `speakWith`. Installing a model and letting it finish counts as choosing it.

## Sound formats

| Direction | Format | Why |
| --- | --- | --- |
| To an engine that listens | 16 kHz, 16-bit, one channel | What the speech models take. |
| From an engine that speaks | 24 kHz, 16-bit, one channel, raw | What the browser's speaker (`speaker.js`) plays. |

Recordings are made as WAV in the browser by `tape.js`. `pcm.mjs` reads WAV itself. Any other kind of recording is handed to ffmpeg if it is installed, and refused with a clear message if it is not. Nothing in Brok sends another kind any more, so ffmpeg is not needed.

## Listening on this Mac

`brok-hear` is a small Swift program that runs WhisperKit and FluidAudio, and on macOS 26 and later Apple's own SpeechAnalyzer. It needs an Apple silicon Mac and macOS 14 or later. `brok-hear --engines` says which engines this Mac can run.

- The backend starts it when there is something to hear and stops it after 10 minutes with nothing, which gives the model's memory back.
- They talk in lines of JSON over the helper's input and output: `load`, `transcribe` and `unload` go in, `ready`, `transcript` and `failed` come out. The exact shapes are at the top of `native/hear/Sources/brok-hear/main.swift`.
- A recording is written to a temporary file, handed over by path, and deleted once it is written down.
- The helper lives at `~/Brok/bin/brok-hear`, beside `flow-insert`. `BROK_HEAR` points the backend at another copy. `native/hear/install.sh` builds and installs it.

Models are downloaded from Hugging Face at pinned revisions into `models/<id>/` in Brok's data folder. A model is written under `<id>.part` until every file is in, so a half download is never used, and a stopped one carries on where it left off.

| Model | Size | Languages |
| --- | --- | --- |
| Whisper Base | 147 MB | About 100 |
| Whisper Small | 486 MB | About 100 |
| Whisper Medium | 1.5 GB | About 100 |
| Whisper Large v3 Turbo | 627 MB | About 100 |
| Parakeet v3 | 483 MB | 25 European |

## Settings, Voice

One page with two lists, "Who listens" and "Brok's voice". Each engine is a row with what it gives or needs and one button: Use, In use, Add a key or Set up. Models sit under their engine with Install, progress, Stop, Delete and Try again in the row. The voices of the engine in use follow, each with a Hear button, then the speed.

The page calls `voice`, `voice-hear-with`, `voice-model`, `voice-speak-with`, `voice-voices`, `voice-use`, `voice-speed` and `voice-answer`. Every answer is the whole state again, so the page never works out for itself what changed.

Saved settings: `hearWith`, `speakWith`, `macVoice`, `macVoiceSpeed`, `speechServerUrl`, `speechServerModel`, `speechServerVoice`, and as before `deepgramKey`, `deepgramVoice`, `deepgramSpeed`. The model in use is kept with the models, in `models/voice.json`.

## Decisions

**One switchboard per job, not a branch per engine.** Dictation, the voice check, read aloud and Settings ask `hearing.mjs` or `speaking.mjs` and never name an engine. Adding one is a file and a line in a list.

**Deepgram stays first.** With a key saved and nothing chosen, Brok behaves as it did before. Nobody's set-up changes by updating.

**Mac voices and the speech server only speak when chosen.** Before, no key meant Brok was silent. It should not start talking in a system voice on its own after an update.

**The models run in a helper, not in the backend.** WhisperKit and FluidAudio are Swift. A separate program also means the model's memory is freed by stopping it, and a crash in it cannot take the backend down.

**The helper lives outside the app.** It needs no Mac permission, as it only reads a file it is given. Kept in `~/Brok/bin`, it works the same for the packaged app and for a run from source.

**No model is downloaded unasked.** They are large. The person picks one, sees its size first, and can stop or delete it.

**Local engines give words when you stop.** Only Deepgram shows words while you speak. Each row says which you get, so the choice is an informed one.

**Recordings are always WAV.** The notch and the chat box used to record WebM, which the local models cannot read without ffmpeg. One recorder that makes WAV removed the need for it, and removed a second copy of the recording code.

**Every speaking engine gives the same sound.** The speaker plays one format. Engines convert to it, so the speaker and the routes never ask which engine spoke.

**Siri's voices are left out of the Mac list.** macOS lists them but writes a silent file for them. They show up twice in the list, which is how they are recognised.

**A Mac voice is always named.** The Mac's default voice may be one of Siri's, so Brok never relies on it. With none chosen, or the chosen one gone, the first voice in the list speaks.

**Settings in Brok's own style.** The engine code and the states a model row can be in came from OpenMausBot. Its screens did not: it is a plain form over several pages, and Brok's rows are nicer.

**Code from OpenMausBot is marked.** It is Apache 2.0. The licence and a list of what was taken are in `third_party/openmausbot`, and each ported file says at its top what was changed.

**Left out on purpose:** live meeting notes (still Deepgram), local models on Linux and Intel Macs, and other cloud voices.

## Known limits

- Whisper hears "Brok" as "Brock". The Deepgram path gives the service a list of names; the local path does not yet.
- Meeting notes still need a Deepgram key.
- The welcome flow still offers only a Deepgram key for voice.
- The helper is not part of the packaged app yet. Each Mac needs `native/hear/install.sh` run, or the file copied to `~/Brok/bin`.
- Stopping a download keeps the part already fetched, to carry on from. Nothing clears it if the person never returns.

## Adding an engine

1. Write a file that exports `hears` or `speaks` with the fields above.
2. Add it to the list in `hearing.mjs` or `speaking.mjs`. Its place in the list is its place in Settings, and its turn when nothing is chosen.
3. For speaking, give sound at `SPEECH_RATE` from `stream`. `unwav` and `resample` in `pcm.mjs` do the converting.
4. Add a test beside the others.

Nothing in the routes, the browser or the Voice page should need to change. If it does, the contract is missing something: add it there instead of naming the engine.

## Tests

`npm test` in `backend`. The voice tests are `engines`, `hearing`, `speaking`, `pcm`, `voicemodels`, `hearhelper`, `localhear`, `macvoices`, `speechserver`, `tape` and `settingsvoice` in `backend/test`. `swift test` in `native/hear` covers the helper's own parts.

What the tests do not cover, and was checked by hand in a run from source: a real model writing down a real recording, a Mac voice playing through the speaker, and the page in a browser. A real microphone in the packaged app, a real speech server, and models other than Whisper Base have not been tried.
