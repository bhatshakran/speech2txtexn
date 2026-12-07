export const WASM_STEM='ort-wasm-simd-threaded.asyncify';
export const RUNTIME_FILES=['transformers.web.js',`${WASM_STEM}.mjs`,`${WASM_STEM}.wasm`];
export function configureRuntime(tf, base) {
  if(typeof tf.pipeline!=='function'||!tf.env?.backends?.onnx?.wasm)throw new Error('Browser Transformers.js runtime is incomplete. Re-run npm install and npm run build.');
  const {env}=tf;
  env.allowLocalModels=false;env.useBrowserCache=true;
  // Transformers 4.3.2 normally selects the asyncify build. Preserve that exact
  // pair rather than passing a generic directory or using a CDN or blob module.
  env.useWasmCache=false;
  const wasm=env.backends.onnx.wasm;
  wasm.wasmPaths={mjs:new URL(`${WASM_STEM}.mjs`,base).href,wasm:new URL(`${WASM_STEM}.wasm`,base).href};
  wasm.numThreads=1;wasm.proxy=false;
  return wasm.wasmPaths;
}
export function modelAttempts(choice){
  if(choice==='auto')return ['whisper-gpu','whisper-cpu'];
  if(choice==='voxtral')return ['voxtral','whisper-cpu'];
  if(choice==='whisper-gpu')return ['whisper-gpu','whisper-cpu'];
  if(choice==='whisper-cpu')return ['whisper-cpu'];
  throw new Error('Unknown model selection.');
}
