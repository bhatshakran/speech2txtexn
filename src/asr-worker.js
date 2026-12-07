import {checkWebGPU} from './gpu-check.js';
import {configureRuntime} from './runtime-config.js';
let tf, stage='worker startup';
import {RATE, rms} from './audio-utils.js';
import {AudioQueue} from './queue.js';
const VOXTRAL='onnx-community/Voxtral-Mini-4B-Realtime-Arabic-ONNX';
const WHISPER='onnx-community/whisper-small';
let selected,processor,model,recognizer,queue,running=false,failed=false;
const post=(type,extra={})=>self.postMessage({type,...extra});
function error(e){if(failed)return;failed=true;queue?.end();post('error',{stage,error:`${stage}: ${e?.message||String(e)}`});}
let lastProgress=0;
const progress=p=>{if(p.status==='progress'&&Date.now()-lastProgress<150)return;lastProgress=Date.now();post('progress',{progress:{status:p.status,file:p.file||p.name||'Model',progress:p.progress,loaded:p.loaded,total:p.total}});};
async function load(id){
  selected=id;
  const setStage=(name)=>{stage=name;post('progress',{progress:{status:'init',file:name}});};
  if(id!=='whisper-cpu'){
    setStage('WebGPU compute check');
    const gpu=await checkWebGPU();post('gpu',{gpu});
    if(!gpu.available)throw new Error(gpu.error);
  }
  setStage('Importing local Transformers.js runtime');
  tf=await import('./vendor/transformers.web.js');
  setStage('Configuring local ONNX Runtime');
  const paths=configureRuntime(tf,new URL('./vendor/',import.meta.url));
  for(const url of Object.values(paths)){
    const response=await fetch(url,{method:'GET'});
    if(!response.ok)throw new Error(`Missing runtime asset: ${url} (${response.status})`);
    await response.body?.cancel();
  }
  setStage('Downloading and initializing '+id);
  if(id==='voxtral'){
    const {VoxtralRealtimeProcessor,VoxtralRealtimeForConditionalGeneration}=tf;
    if(!VoxtralRealtimeProcessor||!VoxtralRealtimeForConditionalGeneration||!tf.BaseStreamer)throw new Error('This Transformers.js build does not export the Voxtral streaming classes.');
    processor=await VoxtralRealtimeProcessor.from_pretrained(VOXTRAL,{progress_callback:progress});
    model=await VoxtralRealtimeForConditionalGeneration.from_pretrained(VOXTRAL,{device:'webgpu',dtype:'q4',progress_callback:progress});
  }else{
    recognizer=await tf.pipeline('automatic-speech-recognition',WHISPER,{device:id==='whisper-gpu'?'webgpu':'wasm',dtype:'q8',progress_callback:progress});
  }
  stage='Transcription';post('ready',{model:id});
}
// Whisper uses short consecutive chunks (not a native streaming model).
// Quiet blocks are skipped to reduce silence hallucinations. No text is translated.
async function whisperLoop(q){
  let offset=0;
  const size=5*RATE;
  while(!failed){
    await q.wait(size);
    if(!q.length&&q.ended)break;
    const audio=q.take(size), start=offset/RATE;offset+=audio.length;const end=offset/RATE;
    if(audio.length>=RATE*.25&&rms(audio)>.0025){
      const result=await recognizer(audio,{language:'arabic',task:'transcribe',return_timestamps:false,do_sample:false});
      const text=(Array.isArray(result)?result[0]?.text:result?.text)||'';
      if(text.trim())post('segment',{start,end,text});
    }
    post('lag',{processed:end});
  }
}
// Feed Voxtral audio features as audio arrives. Reset its generation context every
// 30 seconds to bound memory usage. Segment boundaries and timings are approximate.
async function voxtralLoop(q){
  const limit=30*RATE;
  const {hop_length:hop,n_fft:fft}=processor.feature_extractor.config;
  const firstSize=processor.num_samples_first_audio_chunk;
  const chunkSize=processor.num_samples_per_audio_chunk;
  const frameStep=processor.audio_length_per_tok;
  const half=Math.floor(fft/2);
  const pad=Math.max(RATE,Number(processor.num_right_pad_tokens||0)*Number(processor.raw_audio_length_per_tok||0));
  if(![hop,fft,firstSize,chunkSize,frameStep].every(n=>Number.isFinite(n)&&n>0))throw new Error('Unsupported Voxtral processor configuration.');
  let offset=0;
  while(!failed){
    await q.wait(1);if(!q.length&&q.ended)break;
    const samples=new Float32Array(limit+pad+firstSize+chunkSize+fft);
    let actual=0, lastProcessed=0, text='', lastEmit=0;
    const fill=async(target)=>{
      const wanted=Math.min(limit,target);
      while(actual<wanted&&!failed){await q.wait(1);if(!q.length&&q.ended)break;const x=q.take(wanted-actual);samples.set(x,actual);actual+=x.length;}
      // At the segment boundary or end of input, allow right padding to flush delayed words.
      return actual>=target||((actual===limit||q.ended)&&target<=actual+pad);
    };
    if(!await fill(firstSize)||!actual)break;
    const first=await processor(samples.subarray(0,firstSize),{is_streaming:true,is_first_audio_chunk:true});
    lastProcessed=Math.min(actual,firstSize);
    async function* features(){
      yield first.input_features;
      let mel=processor.num_mel_frames_first_audio_chunk;
      for(;;){
        const begin=mel*hop-half;const end=begin+chunkSize;
        if(begin<0||!await fill(end)||failed)break;
        const chunk=await processor(samples.subarray(begin,end),{is_streaming:true,is_first_audio_chunk:false});
        lastProcessed=Math.min(actual,end);
        yield chunk.input_features;
        mel+=frameStep;
      }
    }
    const tokens=[];let prompt=true;
    const decode=()=>{text=processor.tokenizer.decode(tokens,{skip_special_tokens:true});};
    const streamer=new class extends tf.BaseStreamer {
      put(value){if(prompt){prompt=false;return;}tokens.push(...value[0]);if(Date.now()-lastEmit>120){decode();lastEmit=Date.now();post('partial',{text,end:(offset+lastProcessed)/RATE});}}
      end(){decode();}
    };
    const result=await model.generate({input_ids:first.input_ids,input_features:features(),max_new_tokens:2048,streamer,do_sample:false});
    if(!text.trim()){text=processor.batch_decode(result,{skip_special_tokens:true})[0]||'';}
    const start=offset/RATE;offset+=actual;
    if(text.trim()&&rms(samples.subarray(0,actual))>.0015)post('segment',{start,end:offset/RATE,text});
    else post('segment',{start,end:offset/RATE,text:''});
    post('lag',{processed:offset/RATE});
  }
}
self.addEventListener('unhandledrejection',e=>{e.preventDefault();error(e.reason);});
self.onmessage=({data:m})=>{
  try{
    switch(m.type){
      case 'probe':checkWebGPU().then(gpu=>post('gpu',{gpu})).catch(error);break;
      case 'load':load(m.model).catch(error);break;
      case 'begin':
        if(running)throw new Error('Already running');
        failed=false;running=true;queue=new AudioQueue();
        (selected==='voxtral'?voxtralLoop(queue):whisperLoop(queue)).then(()=>{running=false;if(!failed)post('done');}).catch(e=>{running=false;error(e);});break;
      case 'audio':if(running&&!failed)queue.push(m.pcm);break;
      case 'end':queue?.end();break;
    }
  }catch(e){error(e);}
};

post('boot');
