// One reader; bounded memory and explicit overflow error instead of silently dropping audio.
export class AudioQueue {
  constructor(maxSamples=16000*180){this.blocks=[];this.offset=0;this.length=0;this.ended=false;this.maxSamples=maxSamples;this.waiters=[];}
  push(block){if(this.ended||!block.length)return;if(this.length+block.length>this.maxSamples)throw new Error('Inference is more than 3 minutes behind audio. Try Whisper or shorter sessions.');this.blocks.push(block);this.length+=block.length;this.wake();}
  end(){this.ended=true;this.wake();}
  wake(){for(const w of this.waiters.splice(0))w();}
  async wait(n=1){while(this.length<n&&!this.ended)await new Promise(r=>this.waiters.push(r));return this.length;}
  take(n){n=Math.min(n,this.length);const out=new Float32Array(n);let pos=0;while(pos<n){const head=this.blocks[0];const count=Math.min(n-pos,head.length-this.offset);out.set(head.subarray(this.offset,this.offset+count),pos);pos+=count;this.offset+=count;this.length-=count;if(this.offset===head.length){this.blocks.shift();this.offset=0;}}return out;}
}
