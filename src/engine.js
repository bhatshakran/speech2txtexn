import {Resampler, rms, RATE} from './audio-utils.js';
const state={phase:'idle',model:null,progress:null,error:null,session:null,partial:'',level:0,elapsed:0,lag:0};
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
function makeWorker(){
  worker=new Worker(chrome.runtime.getURL('asr-worker.js'),{type:'module'});
  worker.onerror=e=>{worker?.terminate();worker=null;state.model=null;fail(e.message||'Speech runtime failed to start. Rebuild the extension and check WebGPU.');};
  worker.onmessage=({data:m})=>{
    switch(m.type){
      case 'progress': state.progress=m.progress;publish();break;
      case 'ready': state.model=m.model;state.progress=null;change('ready');break;
      case 'partial': state.partial=m.text;state.lag=Math.max(0,state.elapsed-m.end);publish();break;
      case 'segment': if(state.session){if(m.text.trim())state.session.segments.push({start:m.start,end:m.end,text:m.text.trim()});state.partial='';state.lag=Math.max(0,state.elapsed-m.end);publish(true);}break;
      case 'lag': state.lag=Math.max(0,state.elapsed-m.processed);publish();break;
      case 'done': clearTimeout(stopTimer);pendingStop=false;closeAudio();if(state.session)state.session.endedAt=Date.now();state.partial='';state.level=0;state.lag=0;state.phase='ready';publish(true);break;
      case 'error': worker?.terminate();worker=null;state.model=null;fail(m.error);break;
    }
  };
}
function prepare(model){
  if(['starting','listening','stopping','loading'].includes(state.phase))throw new Error('Stop the current operation first.');
  if(!['voxtral','whisper-gpu','whisper-cpu'].includes(model))throw new Error('Invalid model.');
  if(state.model===model&&worker){change('ready');return;}
  worker?.terminate();makeWorker();state.model=null;state.progress={status:'init',file:'Preparing runtime'};change('loading');worker.postMessage({type:'load',model});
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
      case 'start':await start(m);return {ok:true};
      case 'stop':stop();return {ok:true};
      case 'canRelease':return ['starting','listening','stopping'].includes(state.phase)?{ok:false,error:'Stop listening first.'}:{ok:true};
      default:throw new Error('Unknown engine action.');
    }
  })().then(respond,e=>respond({ok:false,error:e.message||String(e)}));return true;
});
