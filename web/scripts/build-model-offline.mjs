import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// The build already verified the public replay and the packed map.
let html=await fs.readFile(path.join(web,'dist/index.html'),'utf8');
for(const match of [...html.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/g)]){
 const source=await fs.readFile(path.join(web,'dist',match[1]),'utf8');
 html=html.replace(match[0],()=>`<script type="module">${source.replace(/<\/script/gi,'<\\/script')}</script>`);
}
for(const match of [...html.matchAll(/<link\b[^>]*href="([^"]+\.css)"[^>]*>/g)]){
 html=html.replace(match[0],()=>'<style>__ECO_STYLE__</style>');
 const css=await fs.readFile(path.join(web,'dist',match[1]),'utf8');
 html=html.replace('__ECO_STYLE__',()=>css);
}
if(/<script\b[^>]*src=|<link\b[^>]*rel="stylesheet"/.test(html))throw new Error('Local output still has external startup resources');
const out=path.resolve(web,'../output/EcoBreath未来空气场.html');
await fs.mkdir(path.dirname(out),{recursive:true});await fs.writeFile(out,html);
console.log(JSON.stringify({file:path.basename(out),bytes:Buffer.byteLength(html),serverRequired:false}));
