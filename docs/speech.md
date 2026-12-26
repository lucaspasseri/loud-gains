# Speech testing and deployment

[Back to Loud Gains](../README.md)

## Browser engine real-device check

Run this checklist in desktop Chrome, mobile Chrome and mobile Safari where available. Note the OS, browser version and whether recognition is supported. Automated tests simulate recognition events.

1. To test typing on a trusted LAN, disable Whisper, run `npm run dev -- --hostname 0.0.0.0`, and open the network address printed by Next.js on your phone. Stop the server after testing.
2. For microphone access use localhost or a trusted HTTPS origin. On Android with USB debugging and Chrome, run the app locally, connect and authorize the phone, then run `adb reverse tcp:3000 tcp:3000` with Android platform tools. Open http://localhost:3000 in Chrome on the phone. Remove forwarding afterwards with `adb reverse --remove tcp:3000`.
3. Select Browser. Tap the mic, allow access and say “Bench press, 60 kilograms, 10 reps.” Watch the transcript develop. Tap the stop square and check for Bench press, 60 kg and 10 reps in editable review.
4. Repeat with a 1, 2, 3 or 5 second pause after the exercise. Also try pauses of 3 seconds after the exercise, 3 after the load and 2 after the reps, then add “RPE 8” before stopping. Keep each attempt under 15 seconds. Check that final segments alone never open review. Compare the transcript with what you said, then compare the fields with the transcript. Record these two error counts separately. Check that nothing appears in the log until confirmation.
5. Let a recording reach 15 seconds. Check for review with available speech or retry if silent. If the browser ends early, verify complete speech opens review and partial speech offers Continue and Edit transcript. Continue should retain the previous words and start only on tap.
6. Check that Cancel clears speech and releases the mic. Immediately start another recording and check for stale words. Change a weight, confirm twice quickly, verify one row and undo. Deny permission in site settings and try typing. Repeat in gym noise and note delay and taps needed.
7. Hold the mic through pauses, slide outside and release. Check delayed permission, interruptions, a quick tap, keyboard Space and Enter, and the 15-second limit while holding.
8. Confirm several exercises with and without RPE, refresh and restart the browser. Verify order, units and RPE. Undo, reload, finish, log another workout and check both histories. Confirm discarded drafts stay absent.

The browser must expose `SpeechRecognition` or `webkitSpeechRecognition` and have a functioning recognition service. The app requests continuous recognition with interim results on press and requests a stop after 15 seconds. Finalization waits up to two more seconds for late results. Browsers can disconnect earlier. The app never restarts recognition automatically. The browser may send audio to an external service and require internet. The Browser adapter does not upload clips to the app server. The waveform indicates recording state.

Pointer capture detects releases outside the button. Space and Enter follow the same 300 ms threshold (`HOLD_MS` in `Journal`). Release after a hold requests stop even during startup. Cancellation discards the gesture.

### Recognition in background noise

Repeat the same statements in a quiet room and with a fan running. Keep the microphone distance, speaker and volume fixed. Include “Hack squat, 80 kilograms, 12 reps.” Compare the raw quote and the unedited fields separately using the [worksheet](#two-speaker-comparison). Record the noise condition alongside each row.

The Browser engine requests up to three alternatives per result. Some browsers return only one. Live text and the review quote show the first choice. Speech interpretation treats “hot squash” and “hockey squash” as “Hack squat” only for the whole exercise name and accepts “wraps” after a valid rep count. Typed input keeps the standard vocabulary. Once all segments are final, an incomplete set can use a single alternative if it passes validation and all choices agree after normalizing exercise, numbers, units and RPE. Only a missing or commonly misheard repetition label can be corrected this way. Review every field before confirming. Audio and transcripts are never persisted by the app.

The adapter avoids phrase hints because of [Chromium restrictions outside local recognition](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/speech/speech_recognition.cc#L702-L710). [Noise suppression](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/noiseSuppression) is a media track constraint. The Browser engine uses browser-managed microphone capture through [recognition.start()](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start) and leaves audio processing to the browser.

## Optional Whisper integration

### Vercel production safeguards

Keep the same production hostname for IndexedDB. Deploy the app and Node.js route together with the CLI using the region in `vercel.json`. Before enabling Whisper, verify Workers Free and publish a Vercel Firewall rule matching both POST and the path `/api/transcribe`. Limit each IP to ten requests per 60-second window with a 429 response. GET checks configuration only. The rule cannot guarantee remaining quota.

Set the three server variables from [the environment template](../.env.example) in Production only and mark the token sensitive. To disable Whisper, remove the enable flag and redeploy the same revision. For immediate containment, block transcription POSTs at the firewall. Keep environment files, recordings and test data out of deployments.

### Local evaluation

1. Check **Workers Free** for the exact account in Cloudflare's dashboard and check today's remaining Workers AI usage. [Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) is the reference for the current shared daily allowance. Workers Paid can incur overages. Leave Whisper disabled if the account is paid, exhausted or uncertain. Do not enable billing.
2. Follow the [Workers AI REST instructions](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) to obtain the account ID and a token limited to that account with Workers AI Read and Edit. Copy `.env.example` to `.env.local` if absent. Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and, only after the above checks, `ENABLE_CLOUDFLARE_WHISPER=true`. Keep secrets server-side and out of Git.
3. Start or restart with `npm run dev -- --hostname 127.0.0.1`. Open http://localhost:3000. Use USB forwarding as above for Android. Keep the server bound to loopback and off public proxies. Disable the flag and restart after testing.
4. For a smoke check, play a short non-sensitive synthetic English set through a speaker. Select Whisper, tap, grant permission, wait for Listening, play the sample and stop. Check the raw quote, fields and displayed time, then discard. Limit this check to three submissions total. Verify each intended container on its target browser before relying on it. Stop on access or quota errors and check the dashboard. The availability check verifies configuration and browser support only.

The capture preference is WebM/Opus, WebM, then MP4 depending on MediaRecorder support. The server uses [Base64 audio](https://developers.cloudflare.com/workers-ai/guides/tutorials/build-a-workers-ai-whisper-with-chunking/) in JSON for [Whisper Large V3 Turbo](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) with automatic language detection and one fixed English vocabulary prompt. Chrome tests use synthetic audio, real WebM recording and mocked HTTP responses. Vitest mocks Cloudflare and checks request construction. Neither suite establishes live decoder compatibility, authentication, cost, accuracy or latency.

Clips last up to 15 seconds. The route checks origin, app header, MIME type, container signature and a 1 MiB raw body cap. Outside Vercel Production it also requires a loopback host and limits submissions to ten per rolling minute per process. Cloudflare requests time out after 15 seconds. The client allows 20 seconds for finalization and upload. These local checks do not authenticate callers or enforce an account-wide budget. There are no automatic retries. Cancel before finishing to prevent upload. Cancelling processing ignores late results but cannot retract audio already sent or recover quota. The app keeps audio and raw text in memory only, disables response caching and logs neither. See [Cloudflare data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) for operational metadata and retention exceptions.

## Two-speaker comparison

This experiment requires 30 Whisper submissions, separate from the three-request smoke check. Run it only with sufficient verified free allocation and respect the rolling request limit. Stop on quota or access errors and report any incomplete run.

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

Compare complete unedited sets divided by all attempts for each speaker and engine (15 each), then each engine overall (30 each, 60 total). Also report raw accuracy, wrong numerical values and latency per speaker and engine. Evaluation targets per engine are at least 27/30 (90%) complete, zero incorrect numbers, median at most 2,000 ms and zero additional inference spend. Verify spend in the dashboard. These are goals pending physical testing.
