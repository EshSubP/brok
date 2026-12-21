# Your day: what the UI needs from the tracker

Everything the notch views and the report in `notch.html`, `report.html` and `components.html` read. The mock data in `shared.js` follows this shape, so a real tracker can drop in.

Times are local minutes since midnight in day aggregates (`start: 580` means 09:40), and epoch milliseconds in raw samples. Durations are minutes. The day runs 04:00 to 04:00 so late nights belong to the day they started.

## 1. Raw sample (taken every 5 seconds, kept on this Mac)

```json
{
  "t": 1766050800000,
  "idle": 0,
  "locked": false,
  "paused": false,
  "front": {
    "bundle": "com.microsoft.VSCode",
    "app": "VS Code",
    "title": "routes.ts, studio api",
    "host": null,
    "private": false,
    "display": "d1"
  },
  "displays": [
    { "id": "d1", "visible": [{ "bundle": "com.microsoft.VSCode", "share": 0.92 }] },
    { "id": "d2", "visible": [{ "bundle": "com.tinyspeck.slackmacgap", "share": 0.71 }, { "bundle": "com.brave.Browser", "host": "youtube.com", "share": 0.29, "audio": true }] },
    { "id": "d3", "visible": [{ "bundle": "com.apple.mail", "share": 1 }] }
  ],
  "meeting": false
}
```

| Field | Notes |
| --- | --- |
| `idle` | Seconds since the last key or mouse input. Over 120 s, the sample counts as Away unless `meeting` is true or video is playing full screen in front. |
| `locked` | Screen locked or asleep. Always Away. |
| `paused` | The user paused tracking. Nothing else is stored for the sample; it renders as Paused, never as Away. |
| `front.title` | Window title. Dropped (stored as null) when `private`, when the app is in the never tracked list, or in private browser windows. |
| `front.host` | Site name only (`youtube.com`), never the full address or path. Null outside browsers. |
| `front.display` | Display id that holds the focused window. |
| `displays[].visible` | Apps whose windows cover at least 15 percent of that display, largest first, with the share covered. `audio` when the app is playing sound. No screenshots. |
| `meeting` | Camera or microphone in use, or a calendar event with a call link is running. |

Display ids stay stable across days: `{ id, name, note, builtIn, main }` in a small table, keyed by the display's serial. Names come from macOS; the user can rename.

## 2. Segment (samples merged, what every chart reads)

Consecutive samples with the same front app and title merge into one segment. A gap under 10 s does not split it.

```json
{ "start": 580, "end": 672, "app": "code", "cat": "build", "title": "routes.ts, studio api", "display": "d1" }
{ "start": 732, "end": 780, "app": null, "cat": "away" }
{ "start": 750, "end": 800, "cat": "other", "paused": true }
```

On screen segments come from `displays[].visible` for apps that were not in front, one list per display, with `onscreen: true`. They are shown in the per display lanes and the "+45m on screen" line, and **never count towards category totals**.

## 3. Apps, sites and categories

```json
{
  "apps": {
    "code": { "name": "VS Code", "bundle": "com.microsoft.VSCode", "cat": "build", "catBy": "brok" },
    "yt": { "name": "YouTube", "host": "youtube.com", "cat": "watch", "catBy": "user", "rule": "host" }
  },
  "categories": [
    { "id": "build", "name": "Building", "color": "#338ced", "focus": true },
    { "id": "watch", "name": "Watching", "color": "#e76624" },
    { "id": "learn", "name": "Learning", "color": "#00a888", "focus": true },
    { "id": "admin", "name": "Admin", "color": "#d28e05" },
    { "id": "talk", "name": "Talking", "color": "#9887ef" },
    { "id": "social", "name": "Social", "color": "#0aac23" },
    { "id": "other", "name": "Other", "color": "#6b6b6b" },
    { "id": "away", "name": "Away", "color": null }
  ],
  "rules": [
    { "match": { "host": "youtube.com", "titleHas": null, "minLength": 30 }, "cat": "learn", "scope": "video", "by": "user" }
  ],
  "neverTracked": [{ "bundle": "com.1password.1password" }, { "host": "bank.example.co.uk" }]
}
```

- The category list and colour order are fixed. Colours never change with rank or filters.
- `catBy`: `brok` (Brok's guess) or `user`. The UI shows a pink dot for `user`.
- `focus: true` marks the categories that make up focus stretches. The user can change which ones count.
- Recategorise scope: an app (all of it), a site (all of a host), or one title (one video or page). Changes apply to past days too, so totals are recounted from segments, not stored.

## 4. Day aggregate (one per day, what the notch reads)

```json
{
  "date": "2026-12-18",
  "first": 472,
  "last": 1198,
  "now": 905,
  "active": 630,
  "away": 96,
  "paused": [],
  "byCat": { "build": 250, "talk": 129, "watch": 119, "learn": 51, "admin": 47, "social": 34 },
  "byApp": { "code": 227, "yt": 119, "slack": 69, "meet": 60 },
  "onScreen": { "slack": 496, "mail": 276, "code": 178, "yt": 45 },
  "focus": 204,
  "focusGoal": 240,
  "blocks": [
    { "start": 580, "end": 692, "main": "code", "apps": { "code": 101, "term": 11 } },
    { "start": 1056, "end": 1100, "main": "rust" }
  ],
  "longest": { "start": 580, "end": 692, "main": "code" },
  "switches": 93,
  "switchesByHour": [0, 9, 6, 4, 11, 5, 2, 1, 1, 22, 20, 1, 6, 0],
  "pairs": [{ "a": "code", "b": "slack", "n": 52 }, { "a": "code", "b": "term", "n": 14 }],
  "meetings": [{ "start": 550, "end": 580, "title": "Standup" }],
  "runs5": [{ "start": 470, "end": 485, "cat": "social" }],
  "usual": { "active": 590, "focus": 165, "switches": 212, "byCat": { "build": 252 } }
}
```

| Field | Rule |
| --- | --- |
| `active` | Minutes in front, any category but Away. |
| `focus` | Sum of `blocks`. A block is a run of focus categories of 25 minutes or more, broken by anything else longer than 90 seconds. Switching between two focus apps (VS Code and Terminal) does not break it. |
| `switches` | Front app changes, counted between different apps only. |
| `runs5` | The day in 5 minute buckets, each taking its biggest category, merged into runs; a bucket under half full is empty. The notch strip draws this directly. The report uses 3 minute buckets (`runs3`). |
| `usual` | Same weekday, last 4 weeks, median. Used for the grey deltas. Hidden until 2 weeks of data exist. |
| `now` | Set while the day is in progress; the strip draws the future as faint ticks after it. |

## 5. Week aggregate

```json
{
  "from": "2026-12-12",
  "to": "2026-12-18",
  "days": [{ "date": "2026-12-16", "byCat": { "build": 324 }, "focus": 294, "switches": 150 }],
  "focusByHour": [{ "date": "2026-12-16", "minutes": [0, 0, 42, 58, 55, 18, 6, 6, 4, 16, 22, 20, 8, 0] }],
  "byCatLastWeek": { "build": 1310, "watch": 520 },
  "best": { "date": "2026-12-16", "focus": 294 },
  "longest": { "date": "2026-12-18", "start": 580, "end": 692 }
}
```

`focusByHour` covers 07:00 to 21:00 and feeds the heatmap. The notch week view uses Monday to Sunday of the current week; the report uses the last 7 days.

## 6. Idea (suggestion) object

Brok's model writes these once a day from the aggregates above, never from raw samples.

```json
{
  "id": "idea_yt_after_lunch",
  "kind": "batch",
  "title": "Keep YouTube to one stretch after lunch",
  "body": "You watched 1h 59m today, which is fine. It came back three times though, so the afternoon started late.",
  "gainMin": 60,
  "gainText": "about 1h back",
  "evidence": [
    { "type": "segments", "app": "yt", "ranges": [[780, 821], [832, 871], [880, 919]] },
    { "type": "compare", "text": "On Tuesday, with one stretch, you were back in VS Code by 13:45." }
  ],
  "mini": { "from": 720, "to": 960, "highlight": "watch" },
  "actions": [
    { "label": "Try it tomorrow", "do": "try" },
    { "label": "Not for me", "do": "dismiss" }
  ],
  "state": "new",
  "triedSince": null
}
```

| Field | Rule |
| --- | --- |
| `kind` | `batch` (group a habit into one stretch), `checkin` (set times for chat), `protect` (keep a good stretch), `move` (shift something to a better hour), `celebrate`. |
| `gainMin` | Honest estimate, rounded the way a person says it: under 15 says nothing, then about 20m, 30m, 40m, 1h, 1h 30m. |
| `evidence` | At least one fact the UI can show. An idea with no evidence is not shown. |
| `state` | `new`, `trying` (shows "day 3 of trying"), `kept`, `dismissed`. Dismissed ideas of the same `kind` and app never come back unless the user undoes it. |
| `triedSince` | Date the user tapped Try it. Drives the before and after card. |

### Before and after

```json
{ "ideaId": "idea_slack_checkins", "since": "2026-12-15", "window": "mornings", "rows": [
  { "label": "Average stretch", "sub": "Building, before lunch", "before": 22, "after": 41, "unit": "min" },
  { "label": "Switches a morning", "sub": "Every app", "before": 96, "after": 44, "unit": "count" },
  { "label": "Time in Slack", "sub": "Same talking, fewer hops", "before": 58, "after": 54, "unit": "min" }
] }
```

Shown after 3 days of trying. Compares the same weekdays and the same part of the day.

## 7. Nudge object

```json
{ "kind": "watch", "app": "yt", "after": 50, "title": "You have been on YouTube for 50 minutes.", "sub": "All good. Want me to check in again in 20 minutes, or leave you to it?", "actions": [{ "label": "Check in at 15:25", "do": "snooze", "min": 20 }, { "label": "Leave me to it", "do": "quiet_today" }] }
```

- Only for apps or sites the user picked (`nudgeFor: [{ app: "yt", after: 50 }]`), plus `focus` after a stretch of 90 minutes or more and `switch` after 30 or more swaps in an hour between the same pair.
- At most one nudge an hour, never during a meeting, never while dictating or talking to Brok, and none in the first week.
- Shown in the notch for 9 seconds through the same speaking line as other pops (`onLane`, polite). Silent unless the user turned on spoken nudges.

## 8. Notch state

`/brok/notch` gains a `day` block so the closed ear and the glance render without another request:

```json
{ "day": { "on": true, "paused": null, "focus": 112, "goal": 240, "active": 369, "runs5": [], "top": [["build", 143], ["watch", 105]], "line": "Most of today's YouTube came in three stretches after lunch...", "summaryReady": false, "nudge": null } }
```

`paused` is `{ "until": 840 }` when paused. `summaryReady` turns on once the evening summary exists and off when it has been opened.

## 9. Privacy controls the UI calls

| Action | Effect |
| --- | --- |
| Pause for an hour, Pause until tomorrow | Sets `paused` on samples until the time. Resume ends it early. |
| Forget today | Deletes today's samples, segments and aggregates, and any idea built from them. Asks once. |
| Never tracked | Adds a bundle or host. Past samples for it are rewritten to Private, title removed. |
| Toggles | `front` (off means nothing is tracked), `hosts`, `displays`, `videoTitles` (off by default). |
| Keep | 90 days of segments and aggregates; raw samples are compacted into segments after 24 hours. |
