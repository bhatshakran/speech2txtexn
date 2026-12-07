export const RATE = 16000;
// Streaming linear resampling. Preserve phase and one sample across block boundaries.
export class Resampler {
  constructor(inputRate, outputRate=RATE){this.step=inputRate/outputRate;this.phase=0;this.tail=null;}
  push(block){
    if(!block.length)return new Float32Array();
    if(this.step===1)return block.slice();
    const a=new Float32Array(block.length+(this.tail===null?0:1));
    if(this.tail!==null){a[0]=this.tail;a.set(block,1);}else a.set(block);
    const out=[];
    while(this.phase<a.length-1){const i=Math.floor(this.phase), f=this.phase-i;out.push(a[i]*(1-f)+a[i+1]*f);this.phase+=this.step;}
    this.phase-=a.length-1; this.tail=a[a.length-1];return Float32Array.from(out);
  }
}
export function rms(x){let sum=0;for(const n of x)sum+=n*n;return Math.sqrt(sum/Math.max(1,x.length));}
export function concat(a,b){const c=new Float32Array(a.length+b.length);c.set(a);c.set(b,a.length);return c;}
export function formatClock(s){s=Math.max(0,Math.floor(s||0));return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');}
export function srtTime(s){const ms=Math.max(0,Math.round((s||0)*1000));return formatClock(ms/1000)+','+String(ms%1000).padStart(3,'0');}
export function toSrt(segments){return segments.filter(x=>x.text.trim()).map((x,i)=>`${i+1}\n${srtTime(x.start)} --> ${srtTime(Math.max(x.start+.05,x.end))}\n${x.text.trim()}`).join('\n\n')+'\n';}
export function toText(segments){return segments.map(x=>x.text.trim()).filter(Boolean).join('\n');}
