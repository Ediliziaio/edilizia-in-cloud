import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require=createRequire(import.meta.url);
const loadConfig=require('tailwindcss/loadConfig');
const glob=require('fast-glob');
const tailwind=require('tailwindcss');
const postcss=require('postcss');
const root=resolve(import.meta.dirname,'../..');
const config=loadConfig(resolve(root,'tailwind.config.ts'));
const selected=new Set(glob.sync(config.content,{cwd:root,onlyFiles:true}).map(p=>p.replace(/^\.\//,'')));
test('all production TypeScript components and class maps remain in the CSS scan',()=>{
 const files=glob.sync('src/**/*.{ts,tsx}',{cwd:root,onlyFiles:true});
 const excluded=p=>p.startsWith('src/test/')||p.startsWith('src/lib/campo/lingua/dizionari/')||p==='src/integrations/supabase/types.ts'||p.endsWith('.d.ts')||/\.(test|spec)\.tsx?$/.test(p);
 const missing=files.filter(p=>!excluded(p)&&!selected.has(p));
 assert.deepEqual(missing,[],'the optimization must not exclude product components or data/template class maps');
 assert.ok(selected.has('src/data/blogPosts.ts'));
 assert.ok(selected.has('src/data/wndArticleTemplates.ts'));
});
test('translation corpora, tests and generated type declarations do not enter Tailwind candidate extraction',()=>{
 for(const p of selected){
  assert.ok(!p.startsWith('src/lib/campo/lingua/dizionari/'),p);
  assert.ok(!p.startsWith('src/test/'),p);
  assert.notEqual(p,'src/integrations/supabase/types.ts');
  assert.ok(!p.endsWith('.d.ts'),p);
 }
 assert.ok(selected.size>1000,'the product scan must not be reduced to a smoke-test subset');
});
test('responsive, dark, branding and state animation utilities still compile',async()=>{
 const content=[{raw:'<div class="flex grid sm:grid-cols-2 bg-eic-orange/10 data-[state=open]:animate-in dark:bg-background rtl:pl-2"></div>',extension:'html'}];
 const {css}=await postcss([tailwind({...config,content})]).process('@tailwind utilities;',{from:undefined});
 for(const token of ['.flex','.grid','.sm\\:grid-cols-2','.bg-eic-orange\\/10','.data-\\[state\\=open\\]\\:animate-in','.dark\\:bg-background','.rtl\\:pl-2'])assert.ok(css.includes(token),token);
});
