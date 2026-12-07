// A real compute dispatch and readback, not just a navigator.gpu feature check.
export async function checkWebGPU(gpu=globalThis.navigator?.gpu) {
  let device, data, readback, stage='API';
  const info={available:false,stage,secureContext:globalThis.isSecureContext??null};
  try {
    if(!gpu) throw new Error(info.secureContext===false?'WebGPU requires a secure context. Run this from the installed extension or a local trusted file.':'navigator.gpu is unavailable. Enable Chrome graphics acceleration and restart.');
    stage='adapter';
    const adapter=await gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter) throw new Error('No WebGPU adapter found. Check chrome://gpu and your graphics driver.');
    const ai=adapter.info||{};
    info.adapter={vendor:ai.vendor||'',architecture:ai.architecture||'',device:ai.device||'',description:ai.description||'',fallback:ai.isFallbackAdapter??adapter.isFallbackAdapter??null};
    info.shaderF16=adapter.features.has('shader-f16');
    info.maxBufferMB=Math.floor(adapter.limits.maxBufferSize/1048576);
    info.maxStorageBufferMB=Math.floor(adapter.limits.maxStorageBufferBindingSize/1048576);
    stage='device';device=await adapter.requestDevice();
    stage='compute';
    const usage=globalThis.GPUBufferUsage, mode=globalThis.GPUMapMode;
    data=device.createBuffer({size:4,usage:usage.STORAGE|usage.COPY_SRC|usage.COPY_DST});
    readback=device.createBuffer({size:4,usage:usage.COPY_DST|usage.MAP_READ});
    const shader=device.createShaderModule({code:'@group(0) @binding(0) var<storage, read_write> x: array<u32>; @compute @workgroup_size(1) fn main() { x[0] = 42u; }'});
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'main'}});
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:data}}]});
    const encoder=device.createCommandEncoder();const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(data,0,readback,0,4);
    device.queue.submit([encoder.finish()]);await readback.mapAsync(mode.READ);
    const result=new Uint32Array(readback.getMappedRange())[0];readback.unmap();
    if(result!==42)throw new Error('Compute readback returned '+result+' instead of 42.');
    return {...info,available:true,stage:'passed',computeResult:result};
  }catch(e){return {...info,stage,error:e?.message||String(e)};}
  finally{try{readback?.destroy();data?.destroy();device?.destroy();}catch{}}
}
