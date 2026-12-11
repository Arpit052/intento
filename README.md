<p align="center"><img src="docs/logo.png" width="104" alt="Intento logo"></p>

<h1 align="center">Intento</h1>
<p align="center"><b>Remember why you opened the browser.</b><br>A Chrome extension that keeps your reason for opening the browser in front of you, and brings you back to it when you drift.</p>

<p align="center"><img src="docs/demo.gif" width="860" alt="Demo: write an intent, open YouTube, get asked, go back to work"></p>

---

**Contents:** [The problem](#the-problem) | [What it does](#what-it-does) | [Try it in two minutes](#try-it-in-two-minutes) | [Exact rules](#exact-rules) | [How it's built](#how-its-built) | [Privacy](#privacy-and-permissions) | [Testing](#testing) | [Limitations](#limitations-and-next-steps) | [Credits](#credits)

## The problem

1. You open Chrome to look something up.
2. You notice YouTube in another tab.
3. You start watching.
4. Twenty minutes later, you can't remember why you opened the browser.

Site blockers don't fit this well: they block YouTube even when you need a lecture on it, so people switch them off. Intento never blocks anything. It remembers what you said you came to do, asks when you seem to be drifting, and makes going back one click.

## What it does

### 1. Asks what you came to do

Every new tab asks *"What did you come here to do?"*. That starts a focus session. Your recent intents are one click away, and you can add a time box (25, 50, 90 minutes or a custom length). The **?** next to the time box explains which length suits what.

| New tab | Choosing a time box |
|---|---|
| <img src="docs/screenshots/01-new-tab.png" alt="New tab asking for an intent"> | <img src="docs/screenshots/02-time-box-help.png" alt="Help panel for choosing a time box"> |

Once a session is running, the new tab shows your intent and how it's going. A small card in the corner of every web page keeps the intent in view, with **Break** and **Done**.

| Session running | Working, with the intent in the corner |
|---|---|
| <img src="docs/screenshots/03-session-started.png" alt="New tab during a session"> | <img src="docs/screenshots/04-working-with-pill.png" alt="A docs page with the intent card in the corner"> |

### 2. Checks in while you work

Every few minutes a small card asks whether you're still on it. *"Yes, I'm on track"* makes the next check-in come later. *"I got distracted"* offers **Take me back**, which switches to the tab you were working in, or a 10-minute break.

| Check-in | After "I got distracted" |
|---|---|
| <img src="docs/screenshots/05-check-in.png" alt="Check-in card"> | <img src="docs/screenshots/06-got-distracted.png" alt="Take me back card"> |

When a time box runs out, it asks whether you finished: done, 15 more minutes, or keep going without a timer.

<img src="docs/screenshots/10-time-box-up.png" width="640" alt="Time box finished card">

### 3. Asks before you drift, without blocking

During a session, opening YouTube, Instagram, Reddit, X, Facebook, TikTok, Netflix, Twitch or Spotify asks *"Is YouTube part of that?"*. The video pauses while it asks.

- **Yes, it's for my task:** the site is allowed for 15 minutes. If it asks again and you say yes again, it's allowed for the rest of the session (useful for music while you work).
- **No, take me back:** returns you to the page you were working on, even if you drifted in the same tab.
- **I'm taking a break:** 10 minutes that don't count as a distraction.

Saying yes doesn't open a loophole: opening Shorts or Reels takes the permission back and asks again. Opening one of these sites with no intent set shows a small card in the corner instead of a blocking screen.

| The question | Shorts after "it's for my task" | No intent set |
|---|---|---|
| <img src="docs/screenshots/07-is-this-part-of-your-task.png" alt="Is YouTube part of that?"> | <img src="docs/screenshots/09-shorts-asks-again.png" alt="Shorts asks again"> | <img src="docs/screenshots/08-no-intent-card.png" alt="Corner card when no intent is set"> |

### 4. Shows you your day

Each evening (9 pm by default) a notification opens the daily reflection: what you set out to do and finished, how often you got distracted and came back, breaks, and which sites pulled you away most. With an optional Gemini key it can also write a short reflection with one suggestion for tomorrow.

<img src="docs/screenshots/11-daily-reflection.png" width="760" alt="Daily reflection page">

### On/off switch

The toolbar button has an on/off switch and *Pause for 1 hour*; the same options are on the icon's right-click menu and in Settings. While it's off, Intento asks, reminds and tracks nothing, the toolbar icon shows **OFF**, and a running time box doesn't run down.

| Toolbar popup | Switched off | Settings |
|---|---|---|
| <img src="docs/screenshots/12-popup-on.png" width="300" alt="Popup with the switch on"> | <img src="docs/screenshots/13-popup-off.png" width="300" alt="Popup switched off"> | <img src="docs/screenshots/14-settings.png" width="300" alt="Settings page"> |

## Try it in two minutes

**Install**

1. Download this repository (**Code > Download ZIP**) and unzip it, or download the zip from **Releases**.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Open a new tab. If Chrome asks whether to keep the changed new tab page, choose **Keep it**.
5. Click the puzzle icon in Chrome's toolbar and pin Intento, so the switch is one click away.

Works in Chrome, Edge, Brave and other Chromium browsers (Chrome 110 or newer). No account, no key and no server needed.

**Walkthrough**

| Do this | You should see |
|---|---|
| Open a new tab, type *Finish my ML assignment*, pick 25 min, press **Start focus session** | The new tab shows your intent and "25 of 25 min left" |
| Open any normal website | A small card in the bottom-right corner with your intent |
| Open youtube.com | *"Is YouTube part of that?"*, with the video paused |
| Click **No, take me back** | You're back on the website from step 2 |
| In **Settings**, set *First check-in after* to 2 minutes, save, and stay on a website | After about 2 minutes, the check-in card |
| Right-click the toolbar icon and choose **Turn Intento off** | The corner card disappears and the icon shows OFF |
| Open **Today's reflection** from the bottom of the new tab | Your session in the day's summary |

## Exact rules

So nothing is a surprise, this is exactly when Intento speaks up and what it counts.

**When it asks**

| Moment | Rule |
|---|---|
| Check-in | First one 7 minutes after the session starts (changeable in Settings). Each *"on track"* adds 3 minutes, up to double the setting. *"I got distracted"* brings the next one in about 5 minutes. |
| No check-in | While you're in another app, away from the keyboard for 3 minutes, on a break, on the new tab page, or when Intento is off. A due check-in waits until you're back on a website. |
| Fullscreen video | The check-in arrives as a system notification instead of a card you couldn't see. |
| Distracting site | When you open it or switch to its tab. Not twice on the same tab within a minute unless you answered. |
| After "it's for my task" | Asks again after 15 minutes. A second yes allows the site for the rest of the session. Shorts and Reels ask again straight away. |
| Time box / break end | When the time is up; as a notification if the browser isn't in front. |
| No intent, distracting site | A corner card at most once per site every 30 minutes. *Just browsing* silences it for 30 minutes. |

**What it counts**

| Counted as | When |
|---|---|
| A distraction | You answer *"No, take me back"* on a site, or *"I got distracted"* at a check-in. Nothing is counted just because you opened a site. |
| A return | You use *Take me back* after a distraction. |
| Time on distracting sites | Minutes on listed sites during a session, not counting breaks or time you said was for the task. |
| Focus time | Session length minus breaks. |

## How it's built

Manifest V3, plain JavaScript, no build step, no server, no dependencies.

```mermaid
flowchart LR
    subgraph Pages
        NT[New tab]
        PP[Toolbar popup]
        RF[Reflection]
        ST[Settings]
    end
    CS[content.js<br>cards on web pages]
    subgraph Background service worker
        RT[router.js<br>message API]
        FT[features.js<br>check-ins, questions,<br>time box, breaks]
        TR[tracker.js<br>active site, idle]
        PW[power.js<br>on/off]
        SO[store.js<br>session + history]
        AI[ai.js<br>optional Gemini]
    end
    DB[(chrome.storage.local)]
    Pages -- "api()" --> RT
    CS -- "api()" --> RT
    RT --> FT
    FT -- shows cards --> CS
    FT --> SO
    TR --> SO
    PW --> SO
    SO --> DB
    FT -.-> AI
```

| File | Role |
|---|---|
| `background.js` | Loads the modules and connects browser events (tabs, idle, alarms, notifications, right-click menu) to them |
| `bg/router.js` | The message API every page uses. Answers are `{ ok: true, ... }` or `{ ok: false, error }` |
| `bg/features.js` | Check-ins, distraction questions, "Take me back", time box, breaks, daily reflection |
| `bg/tracker.js` | Which site the active tab is on, for how long, and whether you're idle |
| `bg/power.js` | The on/off switch and timed pauses |
| `bg/store.js` | The active session and history in `chrome.storage.local`, with migration for data from older versions |
| `bg/tabs.js` | Messaging pages, starting in tabs that were open before install, notifications |
| `bg/ai.js` | Optional Gemini calls |
| `shared.js` | Settings validation, the API client, session status text, statistics. Shared by every part |
| `content.js` | The corner card and the question/check-in cards on web pages, drawn in a shadow DOM so sites can't break them |
| `newtab.*`, `popup.*`, `reflection.*`, `options.*` | The extension's pages |
| `server/` | Optional: a Cloudflare Worker that holds a Gemini key, if you want AI without each user entering one |

### Optional AI

In **Settings**, a free Gemini key (from [aistudio.google.com/apikey](https://aistudio.google.com/apikey)) lets Intento skip the question when a page clearly fits your intent (an ML lecture while you work on an ML assignment), notice when you drift inside a site you allowed, and write the reflection. Without a key, everything above works the same.

## Privacy and permissions

Everything stays in your browser. Time per website is recorded only during a focus session, as domain names and seconds. History is kept for 120 days and can be deleted in Settings. With a Gemini key, only your intent and the current page's title and address are sent, never page content. The full policy, including why each permission is needed, is in [PRIVACY.md](PRIVACY.md).

## Testing

89 end-to-end checks load the extension into a real headless Chrome and click through it like a person would: the main flow, every bug fix, the time box, the on/off switch, migration from older versions and background notifications. See [tests/](tests/) to run them:

```bash
pip install playwright
CHROME=/path/to/chrome ./tests/run_all.sh
```

## Limitations and next steps

- Chrome on desktop only. Distraction on phones needs a native app.
- The list of distracting sites is editable in Settings, but there's no per-site schedule yet.
- The new tab page replaces Chrome's own; people who rely on Chrome's shortcut tiles lose them.
- Next: testing with more people over several days, and using what they report to tune check-in timing and the default site list.

## Credits

- Design and development: Arpit ([@Arpit052](https://github.com/Arpit052)).
- Optional AI features use Google's Gemini API.
- Fonts: [Newsreader](https://github.com/productiontype/Newsreader) and [Instrument Sans](https://github.com/Instrument/instrument-sans), both under the SIL Open Font License (see `fonts/LICENSE.txt`).
