# Brok

A team of AI Bots that lives on your own computer. You talk to Brok, Brok hands work to the other Bots, and they report back. Runs on macOS (Apple silicon) and Linux.

## Install

Paste this into a terminal:

```
curl -fsSL https://raw.githubusercontent.com/buricodes/brok/main/install.sh | bash
```

It downloads the latest release into your Applications folder, offers to install Claude Code, and opens Brok. Use this line rather than downloading the zip in a browser: Brok is not signed by Apple, and macOS blocks apps downloaded through a browser.

You need an Apple silicon Mac or a Linux computer.

## Getting started

1. **Pick a brain.** Setup asks how your Bots should think. The easiest is Claude Code signed in with your own Claude subscription. You can also paste an API key instead (see Brain below).
2. **Voice (optional).** To talk to Brok, hear replies and dictate, paste a [Deepgram](https://deepgram.com) key in setup's Voice section. Or keep it all on your Mac: in Settings, Voice, install a speech model and choose one of your Mac's voices.
3. **Permissions (Mac).** Open Settings, Permissions and allow what you want to use: Microphone for voice, Accessibility for dictation and for Brok using your Mac, Screen Recording so Brok can see your screen. Calendars, Reminders, Contacts and Full Disk Access are optional.
4. **Bot computers (optional).** Install [Docker](https://www.docker.com/products/docker-desktop/), [OrbStack](https://orbstack.dev) or [Podman](https://podman.io) to give each Bot its own computer with a browser. Without one, turn on "Give Bots a browser on this computer" in Settings and each Bot gets a Chrome of its own, out of sight. Either way the browser is driven by [agent-browser](https://github.com/vercel-labs/agent-browser), which Brok downloads once.
5. **Say hello.** Click the notch and talk to Brok, or open the window and type. Brok is the manager: tell it what you need and it does it, hands it to one of your Bots, or hires a new one.

### Controls on a Mac

* Click the notch, or press Control Space in any app: talk to Brok.
* Control Shift Space: type to Brok without leaving the app you are in.
* Hold Option: dictate into any text field. Hold Control Option: rewrite the selected text.
* Control Command O: open the Brok window.
* Hover over the notch: see what your Bots are doing, what needs you, and your day.
* Press Esc twice: stop Brok while it is using your Mac.

### Linux

Brok goes into your app menu and the tray, starts when you log in, and opens with Control Alt B. The notch, dictation, using your computer, screen reading, Your day, iMessage and the Apple apps are Mac only; everything else is the same. Install `libsecret-tools` so keys go in the system keyring.

## Updates

Brok checks for a new release every few hours. When one is out you get a message in the inbox, a notification, and an Update button in the sidebar. One click installs it and reopens Brok; your Bots, chats and settings stay as they are. You can also check in Settings, General.

## What it does

* Chats with each Bot, group rooms, tasks, routines (schedules, every morning, on new email, or from a web link), an inbox of what happened while you were away.
* Brok can use your Mac for you: it reads the window, clicks, types and draws notes on screen, and works behind your own window so you can keep going. It asks before sending, buying or deleting anything.
* Cards: Brok shows lists, numbers and tables in the notch, with buttons to act on them.
* Your day: where your time went, focus stretches and gentle ideas from Brok. Everything stays on your computer.
* A daily brief and morning ideas, a Feed for things worth a look, and an inbox for what needs you.
* A Brain map of everything your Bots know.
* Voice in and out, dictation in any language, Translate mode for chats, meeting notes, image and video generation with your own keys.
* Plugins (MCP servers), a Bot API on your computer, a `brok` terminal command, team import and export.
* Spending limits, pause controls, approvals before risky actions, encrypted daily backups.

## Brain

Each Bot thinks with Claude Code (your subscription) or any API key and model: Anthropic, OpenAI, OpenRouter, Gemini, Groq, DeepSeek, Mistral, xAI, local Ollama, or any OpenAI compatible endpoint.

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Making a release

Only the maintainer makes releases.

On the Mac that builds Brok:

```
npm install
npm run release -- minor "What changed in this version"
```

This bumps the version (`patch`, `minor`, `major` or an exact number like `1.2.0`), builds the Mac and Linux downloads, tags the commit, pushes, and publishes a GitHub release. Everyone running Brok sees the update within a few hours. `npm run dist` only builds the downloads.

## Layout

* `backend/` the local server: Bots, transcripts, routines, approvals, voice, tools for the Bots, the Brok window (`app.html`, `app.js`).
* `mascot/` the Mac app: notch, dictation, and the window host.
* `native/hear/` the helper that runs speech models on a Mac with Apple silicon. `native/hear/install.sh` builds it and puts it in `~/Brok/bin`.
* `third_party/` licences and notices for code taken from other projects.
* `design/` how parts of Brok are built and why, such as [voice](design/voice/architecture.md).
* `desktop/` the Linux app.
* `tools/` packaging and release.

Data lives in `~/Library/Application Support/Brok` on a Mac and `~/.local/share/brok` on Linux.
