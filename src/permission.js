const result=document.getElementById('result');
document.getElementById('grant').onclick=async()=>{try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());result.textContent='Permission granted. Return to your lecture or the side panel and start listening.';}catch(e){result.textContent=e.message+' — check Chrome microphone permissions and OS privacy settings.';}};
document.getElementById('close').onclick=()=>window.close();
