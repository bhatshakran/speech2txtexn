# Arabic Live — personal Chrome extension

Version 0.2.0 (runtime repair). No account, subscription, API key, Python backend or recording upload. Speech recognition is intended to run on your device with Transformers.js and ONNX Runtime.

## Quick start (Windows, macOS, Linux)

1. Install Node.js 20+ (Node.js 22 LTS recommended), and update Google Chrome.
2. Extract this ZIP into a normal folder. Open PowerShell or a terminal in `arabic-live` (the folder with `package.json`).
3. Run:

   ```powershell
   npm install --ignore-scripts
   npm test
   npm run build
   ```

   Windows users can alternatively double-click `build-windows.bat`.
4. Navigate to `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated **dist** folder (not src, not the ZIP).
5. Pin **Arabic Live** from the Extensions puzzle-piece menu. Click its toolbar icon to open its side panel.
6. Click **Check WebGPU** (optional, no model download). Choose **Auto · Whisper Small GPU / CPU** first, or **Whisper Small · CPU** to bypass WebGPU. Click **Prepare model** and wait for Ready. The UI shows the actual active model. After Whisper works, try Voxtral Arabic if your GPU has enough memory. The initial download can be large; do not close Chrome. Model weights are cached where supported by the browser.
7. Select Microphone, click Start listening, and grant permission. Speak Arabic and stop when finished. Use Copy text, TXT or SRT. For tab audio, see below.

## Upgrade from v0.1.0

Stop any active recording before upgrading. To retain the same extension ID, cached models and history, extract the new files over the original project folder (keep the same `dist` path). Run the commands above and click **Reload** on the existing extension in chrome://extensions. If installing in a new folder, disable the older extension to avoid confusion; Chrome assigns a different extension ID and history/cache may not carry over.

## Why this repair is different

The old worker had static named imports of the full AI library, so an import failure could prevent even the worker error handler from running. Its generic startup message could also be triggered by runtime/CSP problems, not necessarily WebGPU. The old build overwrote the library's explicit asyncify runtime paths with a directory. The new build checks both matching local assets and uses explicit URLs, with blob WASM caching disabled. It imports the runtime asynchronously after a worker startup handshake. Failures are labeled by stage, and CPU fallback starts in a fresh worker to avoid reusing a failed GPU initialization. Missing shared runtime files still require a rebuild rather than repeating the same failing import on CPU. These are source-level fixes, not a confirmed diagnosis of a specific machine.

**Check WebGPU** runs a real 1-element compute dispatch and checks that readback equals 42 from a worker in the extension origin. The standalone `webgpu-check.html` can be opened in Chrome before installing. A passing check does not prove the GPU has enough memory or compatible model operators for Voxtral. **Copy diagnostics** copies the model, current initialization stage, GPU report, and error details without copying transcripts or audio. Share that report if loading still fails.

## Capturing tab audio

Open a normal browser tab with a lecture or video and start playback. Click the Arabic Live toolbar icon **on that tab** (this grants temporary activeTab access). Select Browser tab, prepare the model if needed, and click Start listening. Captured tab audio is routed back to your speakers/headphones. The offscreen document owns the capture; you can close the side panel and reopen it to stop. Closing the captured tab should stop the stream. Chrome does not allow capture of every privileged or protected page. The extension does not attempt to bypass restrictions.

If capture permission fails, reopen the panel by clicking the toolbar icon on the exact tab again. For microphone permission failure, click **Manage microphone permission**, allow access in the opened extension tab, close it, and try again. Also check your operating system microphone privacy settings.

## Models

| Option | Model | Runtime | Mode |
|---|---|---|---|
| Voxtral Arabic | `onnx-community/Voxtral-Mini-4B-Realtime-Arabic-ONNX` | WebGPU, Q4 | Streaming audio features, partial transcript, 30-second context windows |
| Whisper Small GPU | `onnx-community/whisper-small` | WebGPU, Q8 | Five-second chunks |
| Whisper Small CPU | Same multilingual model | WASM, Q8 | Five-second chunks |

Voxtral is Apache 2.0; Whisper Small is MIT upstream. Model weights are not included in this ZIP and are downloaded on demand from Hugging Face. The 4.4B Voxtral variant has a multi-gigabyte download and requires substantial system/GPU memory. Actual latency, accuracy, disk and GPU memory use depend on hardware, drivers, quantization and model revisions. Whisper on CPU can be slower than real time. Use the multilingual model, not `whisper-small.en`. Speech is transcribed in Arabic, not translated.

References:
- https://huggingface.co/onnx-community/Voxtral-Mini-4B-Realtime-Arabic-ONNX
- https://huggingface.co/onnx-community/whisper-small
- https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-Arabic
- https://huggingface.co/blog/transformersjs-chrome-extension
- https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture

## Architecture

```
Chrome side panel (plain JS + CSS, RTL transcript)
        | runtime messages
Manifest V3 background worker -- chrome.storage.local (text history)
        | explicit capture command
Offscreen document -- microphone / tab audio (keeps audio alive)
        | AudioWorklet: mono samples; 16 kHz streaming resampler
Dedicated ASR worker -- Transformers.js + local ONNX WASM/WebGPU
        | interim text and completed segments
Side panel + local transcript persistence + TXT/SRT
```

The build script verifies the exact Transformers.js 4.3.2 and its pinned ONNX Runtime Web dependency versions and copies the browser distribution and matching asyncify loader/binary to `dist/vendor`. `--ignore-scripts` skips native Node dependency installation hooks, which are not needed for this browser extension. WASM caching via blob modules and ORT proxy workers are disabled; only local executable runtime files are used. There are no CDN scripts. Remote host permissions are limited to Hugging Face and its subdomains for weights/configs. No audio is intentionally transmitted or saved by the extension. Model downloads require internet, and offline operation depends on successful caching of all files. The extension stores the latest 50 sessions (including title and timestamps) in Chrome local storage. Delete a finished session in History to remove it from that history; uninstalling removes extension storage. Record only with appropriate consent.

## Troubleshooting

- **npm install fails**: ensure npm registry access, Node 20+ and internet. This ZIP intentionally does not include node_modules.
- **No WebGPU / GPU errors**: check `chrome://gpu` and enable graphics acceleration in Chrome settings, then restart Chrome; use Whisper CPU otherwise. Unload a model before switching if memory is limited.
- **Model loading fails**: check internet and free disk, inspect offscreen/worker logs on `chrome://extensions`, then choose a smaller model. First downloads can take time. The progress percentage is for the current file, not the entire model.
- **No sound from captured tab**: stop capture and check system audio; the extension reconnects tab output to the destination while capturing.
- **Transcript lag / incorrect words**: use a faster model or clearer audio. The prototype buffers at most three minutes of pending audio before explicitly reporting overflow. SRT timestamps are approximate segment-level times, not word-level alignment.
- **Microphone still denied**: use the dedicated permission page and check OS settings.
- **After code changes**: run `npm run build`, then Reload at `chrome://extensions`.

## Scope and validation

Implemented in source: microphone and tab capture, model preparation and unload, Voxtral streaming, Whisper chunked inference, RTL side panel, partial transcripts, session history, UTF-8 text export and SRT export, local runtime packaging, error/lag reporting. Translation, tashkeel, vocabulary lookup, webpage overlay and PDF export are not included in v0.1.0.

Verified in the build environment: JavaScript syntax and manifest JSON; original six Node unit tests covering 48/44.1/16 kHz audio resampling, queue ordering/end/overflow, and Arabic Unicode exports. The current environment could not resolve npm or Hugging Face (DNS EAI_AGAIN), so the genuine production dist, ONNX initialization, full speech recognition, and microphone/tab capture remain unverified. The sandbox browser blocks navigation to local files and localhost by administrator policy; the standalone check rendered in Chromium using an insecure preview context and correctly reported that WebGPU was unavailable. No hardware WebGPU pass has been established. Ten Node tests pass, including the exact local WASM path configuration, model fallback selection, and GPU failure stages. Run the quick-start smoke test on your own Chrome before relying on transcription. This ZIP contains repaired source, not a prebuilt production extension.
