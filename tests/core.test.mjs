import test from 'node:test';
import assert from 'node:assert/strict';
import {Resampler,formatClock,srtTime,toSrt,toText,rms} from '../src/audio-utils.js';
import {AudioQueue} from '../src/queue.js';
test('48k to 16k resampling maintains phase across arbitrary blocks',()=>{
  const a=Float32Array.from({length:48000},(_,i)=>Math.sin(i/20));const full=new Resampler(48000).push(a);const rs=new Resampler(48000);const chunks=[];for(let i=0;i<a.length;i+=713)chunks.push(...rs.push(a.slice(i,i+713)));assert.equal(chunks.length,16000);assert.deepEqual(chunks,Array.from(full));
});
test('44.1k resampling maintains expected count',()=>{const rs=new Resampler(44100);let count=0;for(let i=0;i<44100;i+=147)count+=rs.push(new Float32Array(Math.min(147,44100-i))).length;assert.ok(Math.abs(count-16000)<=1);});
test('16k input remains unchanged',()=>{assert.deepEqual(new Resampler(16000).push(Float32Array.of(.1,.2)),Float32Array.of(.1,.2));});
test('audio queue handles block boundaries and end',async()=>{const q=new AudioQueue(10);const pending=q.wait(3);q.push(Float32Array.of(1,2));q.push(Float32Array.of(3,4,5));assert.equal(await pending,5);assert.deepEqual(Array.from(q.take(4)),[1,2,3,4]);q.end();assert.equal(await q.wait(3),1);assert.deepEqual(Array.from(q.take(2)),[5]);assert.equal(q.length,0);});
test('queue refuses overflow explicitly',()=>{const q=new AudioQueue(2);assert.throws(()=>q.push(Float32Array.of(1,2,3)),/behind/);});
test('Arabic exports preserve Unicode and valid subtitle timing',()=>{const segments=[{start:1.25,end:4.5,text:'السلام عليكم ورحمة الله'},{start:5,end:6,text:'مرحبا'}];assert.equal(toText(segments),'السلام عليكم ورحمة الله\nمرحبا');assert.equal(toSrt(segments),'1\n00:00:01,250 --> 00:00:04,500\nالسلام عليكم ورحمة الله\n\n2\n00:00:05,000 --> 00:00:06,000\nمرحبا\n');assert.equal(srtTime(59.9996),'00:01:00,000');assert.equal(formatClock(3661),'01:01:01');assert.equal(rms(Float32Array.of(1,-1)),1);});

import {configureRuntime, modelAttempts, RUNTIME_FILES} from '../src/runtime-config.js';
import {checkWebGPU} from '../src/gpu-check.js';
test('runtime pins the matching local asyncify loader and binary without blobs',()=>{
  const tf={pipeline(){},env:{backends:{onnx:{wasm:{}}}}};
  const paths=configureRuntime(tf,'chrome-extension://test/vendor/');
  assert.deepEqual(paths,{mjs:'chrome-extension://test/vendor/ort-wasm-simd-threaded.asyncify.mjs',wasm:'chrome-extension://test/vendor/ort-wasm-simd-threaded.asyncify.wasm'});
  assert.equal(tf.env.useWasmCache,false);assert.equal(tf.env.backends.onnx.wasm.numThreads,1);assert.equal(tf.env.backends.onnx.wasm.proxy,false);
  assert.equal(RUNTIME_FILES.length,3);
});
test('runtime missing import fails explicitly',()=>assert.throws(()=>configureRuntime({},'https://localhost/'),/incomplete/));
test('GPU model selections offer a fresh CPU fallback',()=>{
  assert.deepEqual(modelAttempts('auto'),['whisper-gpu','whisper-cpu']);
  assert.deepEqual(modelAttempts('voxtral'),['voxtral','whisper-cpu']);
  assert.deepEqual(modelAttempts('whisper-cpu'),['whisper-cpu']);
  assert.throws(()=>modelAttempts('bad'),/Unknown/);
});
test('WebGPU diagnostic distinguishes absent API, missing adapter, rejected device',async()=>{
  const unavailable=await checkWebGPU(null);assert.equal(unavailable.available,false);assert.equal(unavailable.stage,'API');
  const noAdapter=await checkWebGPU({requestAdapter:async()=>null});assert.equal(noAdapter.stage,'adapter');
  const noDevice=await checkWebGPU({requestAdapter:async()=>({features:new Set(),limits:{maxBufferSize:16,maxStorageBufferBindingSize:16},requestDevice:async()=>{throw new Error('device denied');}})});assert.equal(noDevice.stage,'device');assert.match(noDevice.error,/device denied/);
});
