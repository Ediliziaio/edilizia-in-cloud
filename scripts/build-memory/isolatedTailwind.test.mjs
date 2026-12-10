import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdirSync,mkdtempSync,writeFileSync,readdirSync,rmSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { isolatedTailwind } from './isolatedTailwind.mjs';
const work=resolve(import.meta.dirname,'../../work');mkdirSync(work,{recursive:true});
function fixture(){const dir=mkdtempSync(join(work,'css-worker-test-'));writeFileSync(join(dir,'package.json'),'{"private":true}');writeFileSync(join(dir,'tailwind.config.ts'),`export default {content:[{raw:'<div class="flex sm:grid-cols-2"></div>',extension:'html'}]};`);return dir;}
test('isolated build compiles real Tailwind directives and preserves CSS asset URLs',()=>{
 const dir=fixture();try {
  const file=join(dir,'input.css');const source='@tailwind utilities;\n@font-face{font-family:test;src:url("./local.woff2")}';writeFileSync(file,source);
  const plugin=isolatedTailwind(dir);assert.equal(plugin.apply,'build');
  const result=plugin.transform(source,file);
  assert.ok(result.code.includes('.flex'));assert.ok(result.code.includes('.sm\\:grid-cols-2'));
  assert.ok(result.code.includes('./local.woff2'));assert.ok(!result.code.includes('@tailwind'));
  assert.deepEqual(readdirSync(join(dir,'work/.tailwind-build')),[]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('ordinary CSS is unchanged and failed compilation cleans temporary files',()=>{
 const dir=fixture();try {
  const plugin=isolatedTailwind(dir);assert.equal(plugin.transform('.x{color:red}',join(dir,'normal.css')),null);
  const file=join(dir,'bad.css');writeFileSync(file,'@tailwind utilities;\n.x{@apply nonexistent-utility}');
  assert.throws(()=>plugin.transform('@tailwind utilities;',file));
  assert.deepEqual(readdirSync(join(dir,'work/.tailwind-build')),[]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
