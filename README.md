# Loud Gains

**Less typing. More lifting.** · **[Live Demo](https://loud-gains.paxeri.dev)**

Log strength training sets by voice or text in English or Brazilian Portuguese. Check what you lifted last time, see when you set a personal record, and follow your progress across workouts.

![Next.js](https://img.shields.io/badge/Next.js-111111?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react)

## About the project

Searching an exercise list and filling out a form between sets can interrupt a workout. Loud Gains lets you describe a set in one sentence. You see exactly how the app interpreted it and decide what goes into your training history.

## How it works

> Bench press, 60 kilograms, 10 reps, RPE 8.

| Exercise    | Weight | Reps | RPE |
| ----------- | ------ | ---- | --- |
| Bench press | 60 kg  | 10   | 8   |

In Brazilian Portuguese, try “Supino reto, 60 quilos, 10 repetições, RPE 8.” Exercise names stay in the language you use. Stick to one name per movement to keep its history together.

**RPE** means rating of perceived exertion, or how hard the set felt. It's optional and ranges from 1 to 10 in half-point steps.

1. Hold the mic and release to finish, tap once to start and again to stop, or type the set and press Enter.
2. Review the exercise, weight, unit, reps and RPE.
3. Correct a field or choose **Edit transcript** to parse the sentence again.
4. Choose **Confirm set**. The first confirmed set starts a workout.
5. Compare the exercise with its previous session. Choose **Finish workout** to move the session into history.

## Screenshots

|                                Log a set                                |                           Review before saving                           |                                  Compare workouts                                   |
| :---------------------------------------------------------------------: | :----------------------------------------------------------------------: | :---------------------------------------------------------------------------------: |
| ![Microphone and text input with Browser selected](docs/images/log.png) | ![Editable bench press set at 60 kg for 10 reps](docs/images/review.png) | ![Bench press comparison and volume across four sessions](docs/images/progress.png) |

## Features

- **Voice and text.** Whisper transcribes a finished clip when configured. The Browser engine can display interim text and temporarily takes over on supported browsers when Whisper is unavailable. Typing works without either engine.
- **Workout log.** Enter kilograms (default) or pounds. Resume an unfinished session after a reload, undo its latest set, or expand completed workouts. Undoing the only set removes the empty session.
- **Exercise comparisons.** At the same load and unit, the app compares an equal number of sets from the start of each session. For example, the two most recent sessions above show 19 versus 17 reps. Browse earlier sessions or open **Last workout** for the full previous workout.
- **Personal records.** Track the most reps in one set at a given weight and the heaviest set meeting a rep target. A first observation establishes a baseline. Beating it can earn a record badge.
- **Trends.** Open **Explore trends** to chart best reps at a load, heaviest weight, set count or volume by session or week. Volume sums weight × reps across sets. Weeks start on Monday in local time. Kilograms and pounds have separate histories.

## Technology stack

| Technology                                    | Role                                                          |
| --------------------------------------------- | ------------------------------------------------------------- |
| Next.js App Router, React, TypeScript         | Static page shell, interactive journal and typed server route |
| CSS Modules                                   | Component styles and light and dark themes                    |
| Web Speech API, MediaRecorder API             | Browser recognition and audio capture for Whisper             |
| Cloudflare Workers AI, Whisper Large V3 Turbo | Optional server-mediated speech transcription                 |
| Zod                                           | Validation of set fields and transcription responses          |
| IndexedDB                                     | Transactional storage for workouts in the browser             |
| Vitest, Playwright                            | Unit and end-to-end tests                                     |
| Vercel                                        | Hosting for the app and Node.js transcription route           |

## Architecture and engineering decisions

```mermaid
flowchart TD
    V[Voice] --> B[Browser recognition]
    V --> W[MediaRecorder → Next.js → Whisper]
    B --> P[Interpret text]
    W --> P
    T[Typed input] --> P
    P --> R[Editable review]
    R --> Z[Zod validation]
    Z -->|Invalid| R
    Z -->|User confirms valid set| D[(IndexedDB)]
    D --> G[History, records and charts]
```

**Transcription and parsing are separate.** Next.js pre-renders the page. The [client journal](src/app/Journal.tsx) uses a common event interface for [Browser](src/speech.ts) and [Whisper](src/whisper.ts). Only Whisper needs the [server route](src/app/api/transcribe/route.ts), which keeps the Cloudflare token server-side. Neither engine decides what to save.

**The parser runs in the browser.** [Deterministic rules](src/set.ts) recognize number words, decimal separators, units and repetition labels. A small speech vocabulary handles specific mishearings. Zod checks edits, including positive weight and whole positive reps, before enabling confirmation. Free-text names match across differences in case and spacing.

**Writes are atomic.** The [workout store](src/workouts.ts) checks the journal revision and writes the updated snapshot in one IndexedDB transaction. The UI waits for the commit. If another tab wrote first, the stale tab reloads the journal and asks you to retry. Rewriting one snapshot keeps conflict handling simple, though writes grow with the history. [Progress calculations](src/progress.ts) use that same history, so undo also updates records and charts.

## Getting started

Use Node.js 24 or a recent Node.js 22 release (22.12 or later) with npm. No account or environment file is required for text input or supported Browser recognition.

```sh
git clone https://github.com/lucaspasseri/loud-gains.git
cd loud-gains
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) and type the example above. For voice, allow microphone access. Browser recognition requests Brazilian Portuguese for Portuguese browser locales and US English otherwise.

### Optional Whisper setup

Whisper is disabled by default. **Verify Workers Free and sufficient remaining daily Workers AI allocation before enabling it.** Paid plans can incur charges. If the plan or quota is uncertain, leave it disabled. Do not enable billing for testing.

Follow the [local evaluation guide](docs/speech.md#local-evaluation) to create a private `.env.local` from [.env.example](.env.example) and restart the server on loopback.

| Server variable             | Purpose                                                                    |
| --------------------------- | -------------------------------------------------------------------------- |
| `ENABLE_CLOUDFLARE_WHISPER` | Only `true` enables the integration with valid configuration.              |
| `CLOUDFLARE_ACCOUNT_ID`     | Identifies the account whose Workers AI allocation is used.                |
| `CLOUDFLARE_API_TOKEN`      | Authorizes inference for that account. Keep it out of Git and client code. |

Before public use, apply the [Vercel firewall and rate limits](docs/speech.md#vercel-production-safeguards). Local request limits do not protect the production quota.

## Testing

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run e2e
```

ESLint checks the code and TypeScript checks types after Next.js generates route types. Vitest covers parsing, validation, speech events, progress calculations and the transcription route with mocked Cloudflare responses.

Playwright starts the production build on port 3237. Rebuild after changes. It exercises review, undo, storage failures, reloads, concurrent tabs and chart interactions with real IndexedDB. On macOS or Linux with Chrome installed, skip the Chromium download and use `PW_CHANNEL=chrome npm run e2e`.

Simulated recognition, synthetic audio and mocked responses leave microphone quality, device support, live accuracy and latency to [real-device and two-speaker testing](docs/speech.md).

## Privacy and limitations

- **Workout data stays in this browser.** Wait for a set to appear before closing the app. Reopen the same origin (protocol, hostname and port) in the same browser profile. Clearing site data, storage eviction, ending a private session or losing the device can erase records. There is no backup or cross-device sync. Keep a separate copy of important records.
- **Voice can use external services.** Browser recognition may send audio to the browser vendor's service. Whisper uploads a completed clip through the app server to Cloudflare. The app keeps audio, transcripts and drafts out of IndexedDB. Cancelling after upload cannot recall audio.
- **Voice requires permission and localhost or HTTPS.** Browser support and network availability vary. Recordings have a 15-second limit and may end earlier.
- **Check the numbers.** Noise can change a transcript. Even a correct transcript can confuse the parser, especially with competing weights or numbers in exercise names. Include a rep label and use decimal points in review fields. If saving fails, keep review open, check storage space and permissions, then retry.

## Future improvements

Account-based backup and synchronization could make workout history available across devices. A more granular storage model could reduce the cost of saving long histories.
