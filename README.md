# Overread

[Listen to a sample and see the installation guide](https://overread.overseed.ai/)

A standalone Manifest V3 extension for listening to articles, selected text, pasted passages and text-based PDFs. Narration goes directly to OpenAI Realtime using your API project. No Overread server or account.

## Install

1. Install [Overread from the Chrome Web Store](https://chromewebstore.google.com/detail/overread/nolcpkcebbjddbpdompppbmojdfflegl) in desktop Chrome or Dia.
2. Open an article and select Overread from the extensions menu to open Settings. Enter a dedicated OpenAI project key, pick a voice, review the data sharing notice and save. Start with Marin and gpt-realtime-2.1-mini.
3. Return to the article, click the Overread icon and press **Play** in the floating player, or press Option+Shift+R on Mac (Alt+Shift+R elsewhere). Select a passage first to limit reading. The page context menu works too. For local PDFs and pasted text use the options page. For a direct web PDF URL ending in .pdf, click the extension and grant the requested site access to open it.

### Manual installation

1. Download `overread-<version>.zip` from the [latest release](https://github.com/OverseedAI/overread/releases/latest) and extract it to a permanent folder. To build from source, run `pnpm install --frozen-lockfile && pnpm build` with Node 24 and pnpm 10.
2. On `chrome://extensions`, enable Developer mode and choose **Load unpacked**. Select the folder containing manifest.json (dist for source builds). Keep this folder in place.

**Updating an unpacked install** — Finish playback, replace the files in the same unpacked folder and click **Reload** on Overread at `chrome://extensions`. Keeping the folder and extension ID preserves saved settings and local usage history. A key saved only for the session may need to be entered again.

## Voice previews and cost

Choose a voice and model in Settings, review sharing and click **Preview voice** before saving. The sample uses a fixed sentence and the current delivery instructions. Generating a sample uses API credits. The Settings tab keeps up to 20 samples in memory for free replay.

The floating player shows a word count and estimated price for one complete reading of the detected article, selection or document. Both use the text queued for narration. No page text goes to OpenAI for an estimate.

### Usage and spending

Settings shows estimated spend in USD, words, generated audio time and voice previews for the last 7 and 30 days. Each window rolls forward from the current time. Each browser profile has its own history across API keys. Upgrading in place keeps existing records. Overread cannot reconstruct past activity that was never recorded or import charges from other apps.

Each new generation counts once, including voice samples and audio buffered ahead. Replaying a cached clip is free. Changing voices or losing the cache can trigger new charges. Audio time measures generation at the original speed, even if you listen faster or stop early.

Overread prices the input, cached input, text output and audio output tokens reported by OpenAI. When a stream ends without a usage report, it estimates the cost from the prompt and the audio and transcript received. Interrupted requests and account-specific rates can make your actual bill different.

Only timestamps, amounts, word counts, audio duration and whether a clip was a preview go into local usage history. Records older than 30 days are discarded when reading or updating history. **Details → Clear usage history** removes those records without changing your key, settings, cached audio or OpenAI bill.

### Article detection and estimates

Overread looks for the main story using article markup, paragraph length, punctuation and link density. It keeps headings, lists and inline text while filtering common navigation, promotions, comments and related links. Select text first to read a specific passage, including text outside the detected article.

The USD estimate uses [standard rates](https://developers.openai.com/api/docs/pricing), roughly 158 words per minute, four characters per text token, per-passage prompts, spoken output and the transcript. Speed changes happen locally. Language, delivery, cache hits, retries and partial playback can change the final bill.

## Playback

Choose a starting point before pressing **Play**. Scrub the timeline, jump 15 seconds, change passages or double-click a word on the page. These actions work locally until playback starts. Hover over the timeline to preview a time. A ring around Pause means audio is loading.

Drag the player by its header or minimize it to keep just playback and progress visible. **Follow** highlights the current word and scrolls it clear of the player when there's room. Manual scrolling suspends automatic scrolling for five seconds. Toggle Follow for the current reading, or change its default in Settings.

Speed changes from 0.75× to 7× use local playback. Option/Alt+Shift+Up or Down adjusts speed by 0.05× if the shortcut is available.

The player estimates duration until each passage arrives. Overread starts with a short opening passage and prepares the next one as the first audio arrives. It buffers up to two passages ahead. Click the toolbar icon again to expand the existing player without interrupting playback.

Changing the voice during playback regenerates the current passage and may incur additional charges. While paused, you can choose a new voice or move to another passage without requesting new audio until you press Play. Slow connections or high playback speeds may cause buffering. Audio is cached in memory up to 96 MiB. Stop playback before clearing the cache to discard active buffers. Chrome may discard the offscreen audio document after 30 seconds of silence, which loses cached clips. Resume then uses the last approximate position and may incur new charges.

Overread estimates word positions on your device using pauses in the audio and the transcript that comes with [Realtime narration](https://developers.openai.com/api/docs/guides/voice-websockets). Highlighting and double-click seeking use the same timing. There is no second upload or transcription charge, even if you previously enabled precise tracking. Highlights can drift, especially if the narrator skips or changes words.

## Privacy and limits

Read [Overread’s privacy policy](https://overread.overseed.ai/privacy/) for details on data sharing, retention and deletion.

- Audio generation sends the passage, queued passages, voice and delivery instructions to OpenAI. Review selections on sensitive pages. Automatic extraction uses the page structure and can include unrelated text. The model has no tools. No microphone permission.
- The service worker exchanges your project key for short-lived credentials. The API key stays in extension session storage unless you choose to remember it. Local encryption uses key material in the same profile and cannot protect against profile compromise. Forget key clears credentials and settings. Instructions expire with the browser session.
- PDFs render locally. Pen strokes persist locally by document hash. Download an annotated copy to share them. Scanned documents require OCR elsewhere. Large PDFs are rendered in memory and can use substantial RAM.
- Browser-internal pages, protected sites and embedded cross-origin frames are unsupported. Web PDF access requires a separate origin permission. No remote executable code is loaded.

## Verification

- `node test/site.js` checks the public landing page in Chromium. Only files in `site/` on `main` are published to [overread.overseed.ai](https://overread.overseed.ai/).
- `docker compose run --rm test` runs offline unit tests.
- `node test/article.js` checks extraction, selections, word counts and highlighting on offline article fixtures.
- `node test/player.js` runs offline Chromium checks for player layout, menus, seeking and recovery at narrow, short and desktop sizes.
- After building, `node test/usage-settings.js` checks usage across extension pages, including an older background worker and recovery from unavailable storage.
- After building, `node test/popup.js` tests the toolbar action and floating player against a synthetic article and `node test/chrome.js` runs an isolated Chromium extension test. Set CHROMIUM to a Chrome for Testing executable if Playwright's matching browser is unavailable. Only the test copy gets access to the synthetic fixture origin.
- With OPENAI_API_KEY set, both browser tests use paid Realtime narration. `node test/live.js` separately checks the spoken transcript against a fixed sample and incurs API charges.
