import { cp, mkdir, rm, readdir, access, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dist');
const hf = resolve(root, 'node_modules/@huggingface/transformers');
try { await access(resolve(hf, 'dist/transformers.web.js')); }
catch { throw new Error('Install dependencies first: npm install'); }
await rm(out, {recursive:true, force:true});
await cp(resolve(root,'src'),out,{recursive:true});
const vendor = resolve(out,'vendor'); await mkdir(vendor,{recursive:true});
// Copy the prebuilt browser distribution and its adjacent runtime assets.
const copyRuntime = async (dir, overwrite=false) => {
  for (const item of await readdir(dir, {withFileTypes:true})) {
    if (!item.isFile() || !/\.(wasm|mjs|js|json|txt)$/.test(item.name) || /\.map$/.test(item.name)) continue;
    const to = resolve(vendor,item.name);
    if (!overwrite) { try { await access(to); continue; } catch {} }
    await cp(resolve(dir,item.name),to);
  }
};
await copyRuntime(resolve(hf,'dist'),true);
// Some releases distribute ORT assets via their onnxruntime-web dependency.
try {
  const req = createRequire(resolve(hf,'package.json'));
  let p = dirname(req.resolve('onnxruntime-web'));
  for(let i=0;i<5;i++,p=dirname(p)) {
    try { const pkg = JSON.parse(await readFile(resolve(p,'package.json'),'utf8')); if(pkg.name==='onnxruntime-web') { await copyRuntime(resolve(p,'dist')); break; } } catch {}
  }
} catch {}
const files = await readdir(vendor);
if (!files.some(f=>f.endsWith('.wasm'))) throw new Error('No local ONNX WASM assets found. Check Transformers.js installation.');
console.log('Built dist/ with '+files.length+' runtime files. Load dist/ using chrome://extensions.');
