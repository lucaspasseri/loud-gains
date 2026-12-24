# Loud Gains

Less typing. More lifting. Log strength sets by voice or text in English or Brazilian Portuguese. Confirming the first set starts a workout. Wait for the set to appear before closing the app. Reopen the same address in the same browser profile to resume. **Finish workout** moves the session to expandable Workout history. Confirm another set to start fresh.

**Local storage only.** Clearing site data, browser eviction, private browsing or losing the device can erase workouts. Changing origin (including port or protocol) or browser profile opens separate storage. There is no backup or sync. Keep a separate copy of important records. If saving fails, leave review open, check storage space and permissions, then confirm again. Reopening the app still requires access to the site.

## Run locally

Use a recent Node.js LTS (22 or 24) with npm. Development was verified with Node 26.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Hold the mic and release to finish, or tap the mic to start, then tap the stop square to finish. You can also type and press the arrow. Check the transcript, edit it to parse again or change individual fields, then confirm or discard. Undo removes the latest confirmed set of the active workout, including after a reload. Undoing the last remaining set removes the empty workout.

### Try these statements

- Lat pulldown, fifty kilos, twelve reps.
- Bench press, 60 kilograms, 10 repetitions.
- Squat, 100 kilos, 8 reps, RPE 9.
- Dumbbell curl, 12.5 kg, 10 reps.
- Leg press, 200 pounds, 15 reps.

Use an exercise name followed by positive load, optional unit (kg by default, lb or lbs for pounds), whole positive reps with a rep label, then optional RPE. RPE is subjective effort from 1 to 10 in half steps. Simple written hundreds and spoken decimals like “twelve point five” work. Transcripts accept decimal commas for loads and RPE, for example “Elevação lateral, 7,5 kg, doze repetições, RPE 8,5”. Use decimal points in individual review fields. Unrecognized formats may require reentering multiple fields. Names are free text. Numbers in names, alternatives, filler words and contextual phrases can confuse the parser. Check every value.

## Test

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run e2e
```

The browser suite starts the production build on port 3237. Rebuild after edits. With local Google Chrome you can skip the browser download and use `PW_CHANNEL=chrome npm run e2e` on macOS or Linux. Browser tests mock recognition, including error and duplicate events. They do not test microphones. Use `npm start` to serve a build or `npm run format` to apply Prettier.

## Browser engine real-device check

Run this checklist in desktop Chrome, mobile Chrome and mobile Safari where available. Note the OS, browser version and whether recognition is supported. Automated tests simulate recognition events.

1. For typing on a trusted LAN run `npm run dev -- --hostname 0.0.0.0` and open the network address printed by Next.js on your phone. Stop the server after testing.
2. For microphone access use localhost or a trusted HTTPS origin. On Android with USB debugging and Chrome, run the app locally, connect and authorize the phone, then run `adb reverse tcp:3000 tcp:3000` with Android platform tools. Open http://localhost:3000 in Chrome on the phone. Remove forwarding afterwards with `adb reverse --remove tcp:3000`.
3. Tap the mic, allow access and say “Bench press, 60 kilograms, 10 reps.” Watch the transcript develop. Tap the stop square and check for Bench press, 60 kg and 10 reps in editable review.
4. Repeat with a 1, 2, 3 or 5 second pause after the exercise. Also try pauses of 3 seconds after the exercise, 3 after the load and 2 after the reps, then add “RPE 8” before stopping. Keep each attempt under 15 seconds. Check that final segments alone never open review. Compare the transcript with what you said, then compare the fields with the transcript. Record these two error counts separately. Check that nothing appears in the log until confirmation.
5. Let a recording reach 15 seconds. Check for review with available speech or retry if silent. If the browser ends early, verify complete speech opens review and partial speech offers Continue and Edit transcript. Continue should retain the previous words and start only on tap.
6. Check that Cancel clears speech and releases the mic. Immediately start another recording and check for stale words. Change a weight, confirm twice quickly, verify one row and undo. Deny permission in site settings and try typing. Repeat in gym noise and note delay and taps needed.

The browser must expose SpeechRecognition or webkitSpeechRecognition and have a functioning recognition service. Support varies. Recording starts on press, requests continuous recognition in Brazilian Portuguese for Portuguese browser locales and US English otherwise with interim results and requests a stop at 15 seconds. Finalization waits up to two more seconds for late results. Browsers can disconnect earlier. The app never restarts recognition automatically. The browser may send audio to an external service and require internet. The app does not store audio or send sets to a server. The waveform indicates state, not measured volume.

7. Hold the mic through pauses, slide outside and release. Check delayed permission, interruptions, a quick tap, keyboard Space and Enter, and the 15-second limit while holding.

8. Confirm several exercises with and without RPE, refresh and restart the browser. Verify order, units and RPE. Undo, reload, finish, log another workout and check both histories. Confirm discarded drafts stay absent.

Pointer capture keeps releases outside the button. Space and Enter follow the same 300 ms threshold (HOLD_MS in Journal). Release after a hold requests stop even during startup. Cancellation discards the gesture.

## Architecture and next steps

- Next.js App Router renders the layout and branded page as Server Components at build time. The static shell needs no per-request server work. CSS Modules use system color preference and a locally served font.
- Journal is the Client Component because input, review, confirmation and undo require browser events and state. Only the speech adapter touches recognition APIs, on demand. Replace it without changing validation.
- src/set.ts keeps English and Brazilian Portuguese normalization and interpretation separate from the Zod rules for an acceptable set. Both run in the browser and in Vitest without React. Exercise identity folds case and whitespace only. The first confirmed spelling supplies the display name.
- src/workouts.ts implements a typed load/save interface using IndexedDB v1. Browser access starts after mount. One journal snapshot holds exercises and ordered workouts. Each workout has a random identifier, start time and optional finish time indicating completion. Sets belong to their containing workout in insertion order and carry a random identifier, timestamp, normalized exercise key, load, unit, reps and optional RPE. The active log shows newest first and history shows sets in recording order.
- Each mutation checks the current revision and commits atomically before updating the display. Stale tabs refresh on conflict and require a retry. This simple approach rewrites the snapshot on each change, so revisit storage granularity for large histories. Only validated confirmed values enter storage. Audio, transcripts and drafts stay out of IndexedDB.
- Browser tests exercise real IndexedDB, including a temporary persistent browser profile, aborted transactions and concurrent tabs. Recognition remains simulated.

## Roadmap

- 1.1 Continuous speech recognition
- 1.2 Hold-to-speak
- 1.3 Local workout persistence
- 1.4 Contextual exercise recognition
- 1.5 Previous performance comparison
- 2.0 Database, authentication and synchronization
- 2.1 Progress visualization

### Recognition in background noise

The Browser engine requests up to three alternatives per result. Some browsers return only one. Live text and the review quote show the first choice. Speech interpretation treats “hot squash” and “hockey squash” as “Hack squat” only for the whole exercise name and accepts “wraps” after a valid rep count. Typed input keeps the standard vocabulary. Once all segments are final, an incomplete set can use a single alternative if it passes validation and all choices agree after normalizing exercise, numbers, units and RPE. Only a missing or commonly misheard repetition label can be corrected this way. Review every field before confirming. Audio and transcripts are never persisted by the app.

Chromium [rejects phrase hints outside local recognition](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/speech/speech_recognition.cc#L702-L710), so hints are disabled. [Noise suppression](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/noiseSuppression) is a media track constraint. The Browser engine uses browser-managed microphone capture through [recognition.start()](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start) and leaves audio processing to the browser.

## Phase 1.3.3 · Whisper evaluation

Whisper is preferred unless you select Browser. The server integration stays disabled by default. When Whisper is unavailable, Browser can temporarily take over without changing the saved preference. After a failure, Browser retry starts a fresh recording only on request. It records one clip on the device and sends it through the same-origin Next.js server to Cloudflare only after stop. There is no interim text. Both engines use the same speech normalization, interpreter, validation and editable review. Only **Confirm set** writes the reviewed fields to IndexedDB.

### Public Vercel release

Keep the same Production hostname for IndexedDB. Deploy the app and Node.js route together with the CLI using the region in `vercel.json`. Before enabling Whisper, verify Workers Free and publish a Vercel Firewall rule matching both POST and the path `/api/transcribe`. Limit each IP to ten requests per 60-second window with a 429 response. GET checks configuration only. The rule cannot guarantee remaining quota.

Set the three server variables below in Production only and mark the token sensitive. To disable Whisper, remove the enable flag and redeploy the same revision. For immediate containment, block transcription POSTs at the firewall. Keep environment files, recordings and test data out of deployments.

### Configure locally

1. Check **Workers Free** for the exact account in Cloudflare's dashboard and check today's remaining Workers AI usage. [Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists a shared allowance of 10,000 neurons per day. Workers Paid can incur overages. Leave Whisper disabled if the account is paid, exhausted or uncertain. Do not enable billing.
2. Follow the [Workers AI REST instructions](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) to obtain the account ID and a token limited to that account with Workers AI Read and Edit. Copy `.env.example` to `.env.local` if absent. Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and, only after the above checks, `ENABLE_CLOUDFLARE_WHISPER=true`. Keep secrets server-side and out of Git.
3. Start or restart with `npm run dev -- --hostname 127.0.0.1`. Open http://localhost:3000. Use USB forwarding as above for Android. Keep the server bound to loopback and off public proxies. Disable the flag and restart after testing.
4. For a smoke check, play a short non-sensitive synthetic English set through a speaker. Select Whisper, tap, grant permission, wait for Listening, play the sample and stop. Check the raw quote, fields and displayed time, then discard. Limit this check to three submissions total. Verify each intended container on its target browser before relying on it. Stop on access or quota errors and check the dashboard. Availability checks only local setup and browser support.

The capture preference is WebM/Opus, WebM, then MP4 depending on MediaRecorder support. The server uses [Base64 audio](https://developers.cloudflare.com/workers-ai/guides/tutorials/build-a-workers-ai-whisper-with-chunking/) in JSON for [Whisper Large V3 Turbo](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) with automatic language detection and one fixed English vocabulary prompt. Chrome tests use synthetic audio, real WebM recording and mocked HTTP responses. Vitest mocks Cloudflare and checks request construction. Neither suite establishes live decoder compatibility, authentication, cost, accuracy or latency.

Clips last up to 15 seconds. The route checks origin, app header, MIME type, container signature and a 1 MiB raw body cap. Outside Vercel Production it also requires a loopback host and limits submissions to ten per rolling minute per process. Cloudflare requests time out after 15 seconds. The client allows 20 seconds for finalization and upload. These local checks do not authenticate callers or enforce an account-wide budget. There are no automatic retries. Cancel before finishing to prevent upload. Cancelling processing ignores late results but cannot retract audio already sent or recover quota. The app keeps audio and raw text in memory only, disables response caching and logs neither. See [Cloudflare data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) for operational metadata and retention exceptions.

### Two-speaker comparison

Use two Brazilian English speakers A and B. Turn the fan off. Keep the room, equipment, browser, microphone distance and speaking volume constant. Record device and browser versions once. Give each speaker three rounds of the five statements below. For each statement in each round speak it separately into both engines. Alternate which engine goes first after each pair, starting A with Browser and B with Whisper. Use the same build and stop gesture throughout. Wait for Listening, speak naturally and stop promptly.

- **Raw transcription accuracy** counts quotes that match what you said, ignoring punctuation, capitalization and equivalent number formatting.
- **Workout interpretation accuracy** counts reviews where exercise, load, unit, reps and optional RPE match the intended set. A quote with “hot squash” can fail the first check and pass the second. Count a missing review as a failed interpretation.

1. Bench press, 60 kilograms, 10 reps.
2. Hack squat, 80 kilograms, 12 reps.
3. Hack squat, 100 kilograms, 8 reps, RPE 9.
4. Romanian deadlift, 90 kilograms, 10 reps.
5. Lateral raise, 7.5 kilograms, 15 reps.

Copy one worksheet row per attempt. Score before editing and discard the draft. Record Y/N for each check, with N/A for absent RPE unless an unwanted RPE appeared. Record categories such as misheard word, wrong number, missing field, parser, permission, timeout or quota. Keep every failed attempt in the denominator. Never replace an attempt with a retry.

| Speaker | Engine  | Statement | Attempt | Raw correct | Exercise | Weight | Unit | Reps | RPE | Complete unedited | Stop to review (ms) | Error category |
| ------- | ------- | --------- | ------- | ----------- | -------- | ------ | ---- | ---- | --- | ----------------- | ------------------- | -------------- |
| A       | Browser | 1         | 1       |             |          |        |      |      |     |                   |                     |                |

Read the time shown when editable review mounts. It includes finalization, network time where applicable and the shared review delay. It disappears with review. Mark unavailable times N/A (no review or automatic Browser disconnect before manual stop). Report the median of measured times with the count missing.

Compare complete unedited sets divided by all attempts for each speaker and engine (15 each), then each engine overall (30 each, 60 total). Also report raw accuracy, wrong numerical values and latency per speaker and engine. Initial targets per engine are at least 27/30 (90%) complete, zero incorrect numbers, median at most 2,000 ms and zero additional inference spend. Verify spend in the dashboard. These are goals pending physical testing.

## Phase 1.4 · Exercise progress

Confirm a set to see its exercise below the recorder. The comparison uses the latest session containing that exercise and its previous occurrence. The workout number distinguishes sessions on the same date. **Last workout** opens the most recently finished session, including other exercises. **Earlier** and **Later** browse comparisons when there are multiple prior sessions.

The headline compares the first equal number of sets at the latest load in the same unit. Unequal session totals appear separately. Rep records use one set at an exact load. Weight records use the heaviest set meeting or exceeding the rep target. The first observation establishes a baseline. A strict improvement can show one badge on confirmation, with rep records taking priority.

**Explore trends** reveals the rep target and a chart with four periods per page. Select a bar to inspect sets, or select a session in a week to compare it. Weeks run Monday through Sunday using the local workout start date. Volume sums load times reps. Each metric keeps kg and lb separate. A dash indicates no matching observation. All results are calculated from the existing IndexedDB journal and update on undo.
