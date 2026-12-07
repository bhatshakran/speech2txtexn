// Collect roughly 100 ms of mono audio at the AudioContext's native rate.
class PCMCollector extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new Float32Array(Math.round(sampleRate/10));this.pos=0;}
  process(inputs){
    const channels=inputs[0];if(!channels?.length)return true;
    for(let i=0;i<channels[0].length;i++){
      let v=0;for(const ch of channels)v+=ch[i]||0;this.buffer[this.pos++]=v/channels.length;
      if(this.pos===this.buffer.length){this.port.postMessage(this.buffer,[this.buffer.buffer]);this.buffer=new Float32Array(Math.round(sampleRate/10));this.pos=0;}
    }
    return true;
  }
}
registerProcessor('pcm-collector', PCMCollector);
