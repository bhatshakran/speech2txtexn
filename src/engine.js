import {Resampler, rms, RATE} from './audio-utils.js';
import {modelAttempts} from './runtime-config.js';
const state={phase:'idle',model:null,progress:null,error:null,session:null,partial:'',level:0,elapsed:0,lag:0,requestedModel:null,gpu:null,warning:null,stage:null};
let worker=null, stream=null, context=null, sourceNode=null, worklet=null, muted=null, sampleCount=0, lastLevel=0, pendingStop=false, stopTimer=null;
function publish(persist=false){
  // Offscreen documents only use runtime messaging; the service worker owns storage.
  chrome.runtime.sendMessage({to:'background',type:'state',state,persist}).catch(()=>{});
  chrome.runtime.sendMessage({to:'panel',type:'state',state}).catch(()=>{});
}
function change(phase,error=null){state.phase=phase;state.error=error;publish();}
function closeAudio(){
  if(worklet)worklet.port.onmessage=null;
  try{sourceNode?.disconnect();worklet?.disconnect();muted?.disconnect();}catch{}
  stream?.getTracks().forEach(t=>t.stop());context?.close().catch(()=>{});
  stream=context=sourceNode=worklet=muted=null;
}
function fail(error){clearTimeout(stopTimer);closeAudio();pendingStop=false;const active=state.session&&['listening','stopping'].includes(state.phase);if(active){state.session.endedAt=Date.now();state.session.incomplete=true;state.partial='';}state.phase='error';state.error=error;state.level=0;publish(Boolean(active));}
let attempts=[], failures=[], bootTimer=null;
function disposeWorker(){clearTimeout(bootTimer);bootTimer=null;worker?.terminate();worker=null;}
function onWorkerFailure(error,stage){
  disposeWorker();state.model=null;
  const isLoading=state.phase==='loading';
  failures.push(error);
  if(isLoading&&attempts.length&&!['Importing local Transformers.js runtime','Configuring local ONNX Runtime','worker startup'].includes(stage)){
    state.warning='GPU/model initialization failed. Trying Whisper Small CPU. '+error;
    loadNext();return;
  }
  fail(failures.join(' | '));
}
function loadNext(){
  const model=attempts.shift();
  state.stage='worker startup';state.progress={status:'init',file:'Starting speech worker: '+model};publish();
  let w;
  try{w=new Worker(new URL('./asr-worker.js',import.meta.url),{type:'module'});worker=w;}
  catch(e){onWorkerFailure(e.message,'worker startup');return;}
  bootTimer=setTimeout(()=>{if(worker===w)onWorkerFailure('Worker did not acknowledge startup within 15 seconds. Check extension errors and reload.','worker startup');},15000);
  w.onerror=e=>{if(worker!==w)return;e.preventDefault();onWorkerFailure(`${state.stage}: ${e.message||'Worker script could not load. Inspect chrome://extensions for a module or CSP error.'}${e.filename?' ('+e.filename+':'+e.lineno+')':''}`,state.stage);};
  w.onmessageerror=()=>{if(worker===w)onWorkerFailure('Worker message could not be decoded.',state.stage);};
  w.onmessage=({data:m})=>{
    if(worker!==w)return;
    switch(m.type){
      case 'boot':clearTimeout(bootTimer);bootTimer=null;w.postMessage({type:'load',model});break;
      case 'gpu':state.gpu=m.gpu;publish();break;
      case 'progress': state.progress=m.progress;if(m.progress?.status==='init')state.stage=m.progress.file;publish();break;
      case 'ready': state.model=m.model;state.stage='Transcription';state.progress=null;change('ready');break;
      case 'partial': state.partial=m.text;state.lag=Math.max(0,state.elapsed-m.end);publish();break;
      case 'segment': if(state.session){if(m.text.trim())state.session.segments.push({start:m.start,end:m.end,text:m.text.trim()});state.partial='';state.lag=Math.max(0,state.elapsed-m.end);publish(true);}break;
      case 'lag': state.lag=Math.max(0,state.elapsed-m.processed);publish();break;
      case 'done': clearTimeout(stopTimer);pendingStop=false;closeAudio();if(state.session)state.session.endedAt=Date.now();state.partial='';state.level=0;state.lag=0;state.phase='ready';publish(true);break;
      case 'error':onWorkerFailure(m.error,m.stage);break;
    }
  };
}
async function probe(){
  // Run in a separate worker in exactly the same extension origin as ASR.
  const w=new Worker(new URL('./asr-worker.js',import.meta.url),{type:'module'});
  try{
    const gpu=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('WebGPU check timed out.')),15000);
      const finish=(fn,value)=>{clearTimeout(timer);fn(value);};
      w.onerror=e=>{e.preventDefault();finish(reject,new Error(e.message||'Diagnostic worker failed to start.'));};
      w.onmessage=({data:m})=>{if(m.type==='boot')w.postMessage({type:'probe'});if(m.type==='gpu')finish(resolve,m.gpu);if(m.type==='error')finish(reject,new Error(m.error));};
    });
    state.gpu=gpu;publish();return {ok:true,gpu};
  }finally{w.terminate();}
}
function prepare(model){
  if(['starting','listening','stopping','loading'].includes(state.phase))throw new Error('Stop the current operation first.');
  const choices=modelAttempts(model);
  if(state.requestedModel===model&&state.model&&worker){change('ready');return;}
  disposeWorker();attempts=choices;failures=[];state.model=null;state.requestedModel=model;state.warning=null;state.error=null;state.phase='loading';loadNext();
}
async function start(m){
  if(state.phase!=='ready'||!worker)throw new Error('Prepare a model before starting.');
  state.partial='';state.elapsed=0;state.level=0;state.lag=0;sampleCount=0;lastLevel=0;pendingStop=false;change('starting');
  try{
    if(m.source==='tab')stream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:m.streamId}},video:false});
    else if(m.source==='mic')stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    else throw new Error('Invalid source.');
    context=new AudioContext({latencyHint:'interactive'});
    const resampler=new Resampler(context.sampleRate);
    await context.audioWorklet.addModule(chrome.runtime.getURL('audio-worklet.js'));
    sourceNode=context.createMediaStreamSource(stream);worklet=new AudioWorkletNode(context,'pcm-collector');
    muted=context.createGain();muted.gain.value=0;sourceNode.connect(worklet);worklet.connect(muted);muted.connect(context.destination);
    if(m.source==='tab')sourceNode.connect(context.destination); // Preserve audible tab playback.
    await context.resume();
    state.session={id:crypto.randomUUID(),createdAt:Date.now(),endedAt:null,source:m.source,title:m.title||'Microphone',model:state.model,segments:[]};
    worker.postMessage({type:'begin'});
    worklet.port.onmessage=({data})=>{
      if(state.phase!=='listening')return;
      const pcm=resampler.push(data);sampleCount+=pcm.length;state.elapsed=sampleCount/RATE;
      if(Date.now()-lastLevel>200){state.level=Math.min(1,rms(pcm)*5);lastLevel=Date.now();publish();}
      worker.postMessage({type:'audio',pcm},[pcm.buffer]);
    };
    stream.getAudioTracks().forEach(t=>t.addEventListener('ended',()=>stop()));
    change('listening');publish(true);
  }catch(e){closeAudio();state.phase='ready';state.error=e.message;publish();throw e;}
}
function stop(){
  if(state.phase!=='listening'||pendingStop)return;
  pendingStop=true;closeAudio();state.level=0;change('stopping');worker.postMessage({type:'end'});
  stopTimer=setTimeout(()=>{worker?.terminate();worker=null;state.model=null;fail('Transcription took too long to finish. Completed segments were saved; prepare a model to resume.');},120000);
}
chrome.runtime.onMessage.addListener((m,s,respond)=>{
  if(m?.to!=='engine')return;
  (async()=>{
    switch(m.type){
      case 'status':return {ok:true,state};
      case 'prepare':prepare(m.model);return {ok:true};
      case 'probe':return await probe();
      case 'start':await start(m);return {ok:true};
      case 'stop':stop();return {ok:true};
      case 'canRelease':return ['starting','listening','stopping'].includes(state.phase)?{ok:false,error:'Stop listening first.'}:{ok:true};
      default:throw new Error('Unknown engine action.');
    }
  })().then(respond,e=>respond({ok:false,error:e.message||String(e)}));return true;
});
