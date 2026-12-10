import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { build } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { clonedPublic,copyPublicTree } from './clonedPublic.mjs';
const work=resolve(import.meta.dirname,'../../work');
test('public copies preserve bytes and source isolation after destination mutation',()=>{
 const dir=mkdtempSync(join(work,'public-copy-test-'));
 try {
  const source=join(dir,'public'),dest=join(dir,'dist');mkdirSync(join(source,'nested'),{recursive:true});
  writeFileSync(join(source,'nested','binary.bin'),Buffer.from([0,255,42]));copyPublicTree(source,dest);
  assert.deepEqual(readFileSync(join(dest,'nested','binary.bin')),Buffer.from([0,255,42]));
  writeFileSync(join(dest,'nested','binary.bin'),'changed');assert.deepEqual(readFileSync(join(source,'nested','binary.bin')),Buffer.from([0,255,42]));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('real Vite output includes all public assets before PWA scans and generated index wins collisions',async()=>{
 const dir=mkdtempSync(join(work,'public-vite-test-'));
 try {
  mkdirSync(join(dir,'public','nested'),{recursive:true});
  writeFileSync(join(dir,'index.html'),'<html><head></head><body>generated<script type="module" src="/main.js"></script></body></html>');
  writeFileSync(join(dir,'main.js'),'document.body.dataset.ready="yes";');
  writeFileSync(join(dir,'public','index.html'),'stale public index');
  writeFileSync(join(dir,'public','nested','asset.txt'),'complete public file');
  await build({root:dir,configFile:false,logLevel:'silent',plugins:[clonedPublic(),VitePWA({registerType:'autoUpdate',injectRegister:false,manifest:false,workbox:{globPatterns:['**/*.{html,js,txt}']}})],build:{outDir:join(dir,'dist'),minify:false}});
  assert.equal(readFileSync(join(dir,'dist','nested','asset.txt'),'utf8'),'complete public file');
  assert.match(readFileSync(join(dir,'dist','index.html'),'utf8'),/generated/);
  assert.match(readFileSync(join(dir,'dist','sw.js'),'utf8'),/nested\/asset\.txt/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('public copy refuses overlapping folders before creating recursive output',()=>{
 const dir=mkdtempSync(join(work,'public-overlap-test-'));
 try {const source=join(dir,'public');mkdirSync(source);writeFileSync(join(source,'x'),'x');
  assert.throws(()=>copyPublicTree(source,source),/overlap/);
  assert.throws(()=>copyPublicTree(source,join(source,'output')),/overlap/);
  assert.throws(()=>copyPublicTree(source,dir),/overlap/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
