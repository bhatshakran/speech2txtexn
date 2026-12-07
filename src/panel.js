import {formatClock,toText,toSrt} from './audio-utils.js';
const $=id=>document.getElementById(id);
const cmd=(type,extra={})=>chrome.runtime.sendMessage({to:'background',type,...extra});
let state={phase:'idle',model:null,session:null,elapsed:0,partial:'',level:0}, source='mic', view='live', currentHistory=null, pending=false, lastKey='', toastTimer;
let checkingGPU=false;
const labels={idle:'Not ready',loading:'Loading model',ready:'Ready',starting:'Connecting audio',listening:'Listening',stopping:'Finishing transcript',error:'Needs attention'};
const descriptions={auto:'Recommended: tries Whisper Small on WebGPU and automatically switches to CPU if GPU initialization fails.',voxtral:'Arabic-focused streaming model. Multi-GB first download; falls back to Whisper CPU on model or GPU failure.','whisper-gpu':'Smaller multilingual model. Transcribes in five-second chunks with GPU acceleration.','whisper-cpu':'No GPU required. Chunked transcription may be slower than real time.'};
const modelLabel={voxtral:'Voxtral Arabic','whisper-gpu':'Whisper Small (GPU)','whisper-cpu':'Whisper Small (CPU)'};
for(let i=0;i<33;i++)$('meter').append(document.createElement('i'));
function notify(text){$('toast').textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',4000);}
function showError(text){$('error').hidden=!text;$('error').textContent=text||'';}
function chooseSource(s){source=s;document.querySelectorAll('[data-source]').forEach(b=>{const active=b.dataset.source===s;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});$('sourceHint').textContent=s==='mic'?'Allow microphone access when Chrome asks.':'Click Arabic Live in the toolbar on the exact tab you want to capture, then start.';$('micPermission').hidden=s!=='mic';}
function updateModelHint(){$('modelHint').textContent=descriptions[$('model').value];}
function buildEntry(segment){const el=document.createElement('div');el.className='entry';const t=document.createElement('time');t.textContent=formatClock(segment.start);const p=document.createElement('p');p.className='arabic';p.dir='rtl';p.lang='ar';p.textContent=segment.text;el.append(t,p);return el;}
function paint(){
  const phase=state.phase||'idle', busy=['loading','starting','listening','stopping'].includes(phase);
  $('status').dataset.phase=phase;$('statusText').textContent=labels[phase]||phase;$('timer').textContent=formatClock(state.elapsed);
  $('model').disabled=busy||pending;$('prepare').disabled=busy||pending||((state.requestedModel||state.model)===$('model').value&&Boolean(state.model)&&phase==='ready');$('prepare').textContent=phase==='loading'?'Preparing…':(state.requestedModel||state.model)===$('model').value&&Boolean(state.model)&&phase==='ready'?'Model ready':'Prepare model';
  $('release').disabled=pending||['idle','starting','listening','stopping'].includes(phase);$('release').textContent=phase==='loading'?'Cancel':'Unload';
  document.querySelectorAll('[data-source]').forEach(b=>b.disabled=busy||pending);
  $('micPermission').disabled=busy||pending;
  const loaded=phase==='ready'&&(state.requestedModel||state.model)===$('model').value&&Boolean(state.model);
  $('start').disabled=pending||(!loaded&&phase!=='listening');$('start').textContent=phase==='listening'?'Stop listening':phase==='stopping'?'Finishing…':'Start listening';
  const progress=state.progress;$('progressBox').hidden=phase!=='loading';
  if(phase==='loading'){
    const pct=Number(progress?.progress);$('progressFill').style.width=Number.isFinite(pct)?`${Math.min(100,Math.max(0,pct))}%`:'6%';
    $('progressText').textContent=(progress?.file||'Initializing model')+(Number.isFinite(pct)?` · ${Math.round(pct)}% of current file`:'');
  }
  const level=state.level||0;Array.from($('meter').children).forEach((e,i)=>{const wave=phase==='listening'?Math.max(3,Math.min(30,4+level*31*(.35+.65*Math.abs(Math.sin(i*.91+state.elapsed*5))))):4;e.style.height=`${wave}px`;e.classList.toggle('on',phase==='listening'&&level>.02);});
  $('lag').hidden=!(phase==='listening'&&state.lag>8);$('lag').textContent=`Transcription is ${Math.round(state.lag||0)} seconds behind. Try a smaller model if this keeps growing.`;
  const segments=state.session?.segments||[], key=(state.session?.id||'')+':'+segments.length;
  if(key!==lastKey){lastKey=key;const entries=$('entries');entries.replaceChildren();if(segments.length){for(const s of segments)entries.append(buildEntry(s));entries.scrollTop=entries.scrollHeight;}else{const empty=document.createElement('div');empty.className='empty';const a=document.createElement('span');a.lang='ar';a.textContent='أهلاً وسهلاً';const p=document.createElement('p');p.textContent=phase==='listening'?'Listening for Arabic speech…':'Your Arabic transcript will appear here.';empty.append(a,p);entries.append(empty);}}
  const partial=state.partial||'';$('partial').hidden=!partial;$('partial').textContent=partial;
  const text=toText(segments);$('wordCount').textContent=`${(text+' '+partial).trim().split(/\s+/u).filter(Boolean).length} words`;
  $('copy').disabled=!text&&!partial;$('txt').disabled=!text;$('srt').disabled=!text;
  const gpu=state.gpu;
  $('gpuCheck').disabled=busy||pending||checkingGPU;$('gpuCheck').textContent=checkingGPU?'Checking…':'Check WebGPU';
  $('gpuResult').textContent=gpu?(gpu.available?`WebGPU compute passed (42) · ${gpu.adapter?.description||gpu.adapter?.vendor||'adapter detected'}${gpu.adapter?.fallback?' · software/fallback adapter':''} · FP16 ${gpu.shaderF16?'supported':'not supported'}`:`WebGPU unavailable (${gpu.stage}): ${gpu.error}`):'GPU not checked yet.';
  $('actualModel').hidden=!state.model;$('actualModel').textContent=state.model?'Active model: '+(modelLabel[state.model]||state.model):'';
  $('modelWarning').hidden=!state.warning;$('modelWarning').textContent=state.warning||'';
  showError(state.error);updateModelHint();
}
async function run(type,extra={}){pending=true;paint();try{const r=await cmd(type,extra);if(!r?.ok)throw new Error(r?.error||'The extension engine did not respond. Reload the extension.');if(type==='release'){state={...state,phase:'idle',model:null,requestedModel:null,warning:null,error:null,progress:null};}if(type==='status'){state=r.state||{...state,phase:'idle',model:null,progress:null};if(r.state?.requestedModel||r.state?.model)$('model').value=r.state.requestedModel||r.state.model;}return r;}catch(e){state.error=e.message||String(e);return null;}finally{pending=false;paint();}}
$('model').onchange=()=>{chrome.storage.local.set({preferredModel:$('model').value});state.error=null;paint();};
document.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>{chooseSource(b.dataset.source);chrome.storage.local.set({preferredSource:source});});
$('prepare').onclick=()=>run('prepare',{model:$('model').value});
$('release').onclick=()=>run('release');
$('gpuCheck').onclick=async()=>{checkingGPU=true;paint();try{const r=await cmd('probe');if(!r?.ok)throw new Error(r?.error||'No diagnostic response');state.gpu=r.gpu;}catch(e){state.gpu={available:false,stage:'diagnostic worker',error:e.message};}finally{checkingGPU=false;paint();}};
$('copyDiagnostics').onclick=()=>copy(JSON.stringify({version:chrome.runtime.getManifest().version,browser:navigator.userAgent,phase:state.phase,requested:state.requestedModel,active:state.model,stage:state.stage,progress:state.progress?.file,gpu:state.gpu,warning:state.warning,error:state.error},null,2));
$('micPermission').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('permission.html')});
$('start').onclick=async()=>{
  if(state.phase==='listening'){await run('stop');return;}
  if(source==='mic'){
    pending=true;paint();try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());
    }catch(e){pending=false;state.error='Microphone access failed. Use Manage microphone permission, allow access, and try again. '+e.message;paint();return;}
    pending=false;
  }
  await run('start',{source});
};
function download(text,extension,id){const blob=new Blob([text],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`arabic-live-${id||Date.now()}.${extension}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function copy(text){try{await navigator.clipboard.writeText(text);notify('Copied to clipboard');}catch(e){notify('Could not copy: '+e.message);}}
$('copy').onclick=()=>copy([toText(state.session?.segments||[]),state.partial||''].filter(Boolean).join('\n'));
$('txt').onclick=()=>download(toText(state.session?.segments||[]),'txt',state.session?.id);
$('srt').onclick=()=>download(toSrt(state.session?.segments||[]),'srt',state.session?.id);
function switchView(next){view=next;$('liveView').hidden=view!=='live';$('historyView').hidden=view!=='history';for(const [id,v] of [['liveTab','live'],['historyTab','history']]){$(id).classList.toggle('selected',v===view);$(id).setAttribute('aria-selected',String(v===view));}if(view==='history')loadHistory();}
$('liveTab').onclick=()=>switchView('live');$('historyTab').onclick=()=>switchView('history');
const makeButton=(label,handler)=>{const b=document.createElement('button');b.className='secondary';b.textContent=label;b.onclick=handler;return b;};
async function loadHistory(){
  const list=$('historyList');list.hidden=false;const r=await cmd('history').catch(()=>null);if(!r?.ok){list.textContent='Could not load session history.';return;}
  list.replaceChildren();$('historyDetail').hidden=true;currentHistory=null;
  if(!r.history.length){const p=document.createElement('p');p.className='hint';p.textContent='No saved sessions yet.';list.append(p);return;}
  for(const item of r.history){const row=document.createElement('div');row.className='history-item';const name=document.createElement('strong');name.textContent=item.title;const meta=document.createElement('p');meta.textContent=`${new Date(item.createdAt).toLocaleString()} · ${modelLabel[item.model]||item.model} · ${item.segments.length} segments${item.incomplete?' · incomplete':''}`;const actions=document.createElement('div');actions.className='row';actions.append(makeButton('View',()=>showHistory(item)),makeButton('TXT',()=>download(toText(item.segments),'txt',item.id)),makeButton('SRT',()=>download(toSrt(item.segments),'srt',item.id)));const del=makeButton('Delete',async()=>{if(confirm('Delete this saved transcript?')){const result=await cmd('delete',{id:item.id}).catch(()=>null);if(result?.ok)loadHistory();else notify('Could not delete session.');}});del.disabled=!item.endedAt||state.session?.id===item.id&&['listening','stopping','starting'].includes(state.phase);actions.append(del);row.append(name,meta,actions);list.append(row);}
}
function showHistory(item){currentHistory=item;const detail=$('historyDetail');detail.replaceChildren();detail.hidden=false;const heading=document.createElement('h2');heading.textContent=item.title;detail.append(heading,makeButton('Back to sessions',()=>{detail.hidden=true;$('historyList').hidden=false;currentHistory=null;}),makeButton('Copy transcript',()=>copy(toText(item.segments))));if(item.segments.length)item.segments.forEach(s=>detail.append(buildEntry(s)));else detail.append('No speech segments saved.');$('historyList').hidden=true;}
chrome.runtime.onMessage.addListener(m=>{if(m?.to==='panel'&&m.type==='state'){state=m.state;paint();}});
chrome.storage.local.get(['preferredModel','preferredSource']).then(async prefs=>{if(descriptions[prefs.preferredModel])$('model').value=prefs.preferredModel;chooseSource(prefs.preferredSource==='tab'?'tab':'mic');await run('status');});
