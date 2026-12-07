# Arabic Live — personal Chrome extension

Version 0.1.0 (prototype). No account, subscription, API key, Python backend or recording upload. Speech recognition is intended to run on your device with Transformers.js and ONNX Runtime.

## Quick start (Windows, macOS, Linux)

1. Install Node.js 20+ (Node.js 22 LTS recommended), and update Google Chrome.
2. Extract this ZIP into a normal folder. Open PowerShell or a terminal in `arabic-live` (the folder with `package.json`).
3. Run:

   ```powershell
   npm install
   npm test
   npm run build
   ```

   Windows users can alternatively double-click `build-windows.bat`.
4. Navigate to `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the generated **dist** folder (not src, not the ZIP).
5. Pin **Arabic Live** from the Extensions puzzle-piece menu. Click its toolbar icon to open its side panel.
6. Choose **Whisper Small · CPU** first for a smoke test, or **Voxtral Arabic · WebGPU** for the Arabic-focused streaming model. Click **Prepare model** and wait for Ready. The initial download can be large; do not close Chrome. Model weights are cached where supported by the browser.
7. Select Microphone, click Start listening, and grant permission. Speak Arabic and stop when finished. Use Copy text, TXT or SRT. For tab audio, see below.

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

The build script copies the installed browser distribution and local WebAssembly runtime into `dist/vendor`. There are no CDN scripts. Remote host permissions are limited to Hugging Face and its subdomains for weights/configs. No audio is intentionally transmitted or saved by the extension. Model downloads require internet, and offline operation depends on successful caching of all files. The extension stores the latest 50 sessions (including title and timestamps) in Chrome local storage. Delete a finished session in History to remove it from that history; uninstalling removes extension storage. Record only with appropriate consent.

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

Verified in the build environment: JavaScript syntax and manifest JSON; six Node unit tests covering 48/44.1/16 kHz audio resampling, queue ordering/end/overflow, and Arabic Unicode exports. The environment could not reach npm (DNS EAI_AGAIN), so dependencies could not be installed, the production dist could not be built here, and genuine model downloads/inference and capture permissions were not validated. The headless Chromium extension service worker could not be started here. Run the quick-start smoke test on your own Chrome before relying on the transcription. This is a source prototype, not a verified installable build.
