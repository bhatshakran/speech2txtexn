import { cp, mkdir, rm, readdir, access, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { RUNTIME_FILES } from '../src/runtime-config.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out=resolve(root,'dist'), temp=resolve(root,'.dist-build');
const hf=resolve(root,'node_modules/@huggingface/transformers');
const readJSON=async p=>JSON.parse(await readFile(p,'utf8'));
const hfPkg=await readJSON(resolve(hf,'package.json')).catch(()=>{throw new Error('Install dependencies first: npm install');});
const req=createRequire(resolve(hf,'package.json'));
let ort=dirname(req.resolve('onnxruntime-web'));
while(true){const p=await readJSON(resolve(ort,'package.json')).catch(()=>null);if(p?.name==='onnxruntime-web')break;const parent=dirname(ort);if(parent===ort)throw new Error('Cannot locate onnxruntime-web package');ort=parent;}
const ortPkg=await readJSON(resolve(ort,'package.json'));
if(hfPkg.version!=='4.3.2'||ortPkg.version!==hfPkg.dependencies['onnxruntime-web'])throw new Error(`Runtime version mismatch: Transformers ${hfPkg.version}, ONNX ${ortPkg.version}. Reinstall dependencies.`);
// Keep exact-version ORT assets together. Do not mix copies from different versions.
for(const f of RUNTIME_FILES){const file=resolve(f==='transformers.web.js'?hf:ort,'dist',f);await access(file).catch(()=>{throw new Error('Missing required runtime file: '+file);});if((await stat(file)).size===0)throw new Error('Empty runtime file: '+file);}
await rm(temp,{recursive:true,force:true});await cp(resolve(root,'src'),temp,{recursive:true});
const vendor=resolve(temp,'vendor');await mkdir(vendor,{recursive:true});
await cp(resolve(hf,'dist'),vendor,{recursive:true,filter:p=>!p.endsWith('.map')&&!/transformers\.node\./.test(p)});
for(const f of await readdir(resolve(ort,'dist'))){if(/\.wasm$|\.mjs$/.test(f))await cp(resolve(ort,'dist',f),resolve(vendor,f));}
for(const [pkg,license] of [[hf,'transformers-LICENSE'],[ort,'onnxruntime-LICENSE']]){try{await cp(resolve(pkg,'LICENSE'),resolve(vendor,license));}catch{}}
await writeFile(resolve(vendor,'runtime-info.json'),JSON.stringify({transformers:hfPkg.version,onnxruntime:ortPkg.version,required:RUNTIME_FILES},null,2));
await rm(out,{recursive:true,force:true});await cp(temp,out,{recursive:true});await rm(temp,{recursive:true,force:true});
console.log('Built dist/ with Transformers '+hfPkg.version+' and ONNX Runtime '+ortPkg.version+'. All required local runtime files present.');
console.log('Load dist/ in chrome://extensions and run Check WebGPU before downloading models.');
