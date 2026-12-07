let creating;
async function ensureOffscreen() {
  const url = chrome.runtime.getURL('engine.html');
  const existing = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[url]});
  if (existing.length) return;
  if (!creating) creating = chrome.offscreen.createDocument({url:'engine.html', reasons:['USER_MEDIA','WORKERS'], justification:'Capture explicitly requested audio and run local speech recognition.'}).finally(()=>creating=null);
  await creating;
}
const sendEngine = (message) => chrome.runtime.sendMessage({to:'engine',...message});
chrome.runtime.onInstalled.addListener(()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error));
chrome.runtime.onStartup.addListener(()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error));
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error);
let saved = Promise.resolve();
let latest = null;
function saveSnapshot(snapshot) {
  if (snapshot.session) {
    const session = snapshot.session;
    saved = saved.catch(()=>{}).then(async()=>{
      const {history=[]} = await chrome.storage.local.get('history');
      const next = [session,...history.filter(x=>x.id!==session.id)].slice(0,50);
      await chrome.storage.local.set({history:next});
    });
  }
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if (msg?.to !== 'background') return;
  (async()=>{
    switch(msg.type) {
      case 'state': latest=msg.state; if(msg.persist) {saveSnapshot(latest); await saved;} return {ok:true};
      case 'status': {
        const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[chrome.runtime.getURL('engine.html')]});
        if(contexts.length) { try {return await sendEngine({type:'status'});} catch {} }
        return {ok:true,state:null};
      }
      case 'probe': await ensureOffscreen(); return await sendEngine({type:'probe'});
      case 'prepare': await ensureOffscreen(); return await sendEngine({type:'prepare',model:msg.model});
      case 'start': {
        await ensureOffscreen();
        let streamId, title;
        if(msg.source==='tab') {
          const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
          if(!tab?.id) throw new Error('No active tab. Open the video or lecture first.');
          if(tab.url?.startsWith('chrome://') || tab.url?.startsWith('chrome-extension://')) throw new Error('Choose a regular browser tab, then click the extension toolbar icon.');
          try {streamId = await chrome.tabCapture.getMediaStreamId({targetTabId:tab.id});}
          catch(e) {throw new Error('Click the Arabic Live toolbar icon on the tab you want to capture, then try again. '+e.message);}
          title=tab.title || 'Browser tab';
        }
        return await sendEngine({type:'start',source:msg.source,streamId,title});
      }
      case 'stop': return await sendEngine({type:'stop'});
      case 'release': {
        const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[chrome.runtime.getURL('engine.html')]});
        if(contexts.length){const reply=await sendEngine({type:'canRelease'}); if(!reply?.ok) return reply; await chrome.offscreen.closeDocument();}
        latest=null; return {ok:true};
      }
      case 'history': await saved.catch(()=>{}); return {ok:true,history:(await chrome.storage.local.get('history')).history||[]};
      case 'delete': await saved.catch(()=>{}); {const {history=[]}=await chrome.storage.local.get('history'); await chrome.storage.local.set({history:history.filter(x=>x.id!==msg.id)}); } return {ok:true};
      default: throw new Error('Unknown command.');
    }
  })().then(respond,e=>respond({ok:false,error:e.message||String(e)}));
  return true;
});
