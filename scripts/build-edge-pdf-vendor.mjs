/** Pinned, reproducible PDF modules. No user documents or hosted operations. */
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {relative} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const req=createRequire(import.meta.url);
const verify=process.argv.includes('--verify');
const dest=join(root,'supabase/functions/_shared/vendor/pdf');
const temp=mkdtempSync(join(tmpdir(),'eic-pdf-vendor-'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const sri='sha512-6H0Gv1nna+wmrr3CakaKlZ4rbrL8hvGIFAgg4YcoFuGC0HC4B2DVjXEGTFjJEjLlf8nYi3C3/MYRcM5bNx0elA==';
function packageRoot(name){let p=dirname(req.resolve(name));for(;;){const f=join(p,'package.json');if(existsSync(f)&&JSON.parse(readFileSync(f)).name===name)return p;const next=dirname(p);if(next===p)throw Error(`Package missing: ${name}`);p=next;}}
const libs=[
  {name:'pdfmake',version:'0.3.9',file:'pdfMake.mjs',entry:'export {default} from "pdfmake/build/pdfmake.js";'},
  {name:'pdfmake',version:'0.3.9',file:'pdfFonts.mjs',entry:'export {default} from "pdfmake/build/vfs_fonts.js";'},
  {name:'fontkit',version:'2.0.4',file:'fontkit.mjs',entry:'export {create} from "fontkit";'},
  {name:'pdf-lib',version:'1.17.1',file:'pdfLib.mjs',entry:'export * from "pdf-lib";'},
];
const manifest={pdfjs:{version:'4.0.379',integrity:sri},libraries:[],files:{}};
const put=(name,bytes)=>{
  const b=Buffer.from(bytes);manifest.files[name]={bytes:b.length,sha256:hash(b)};
  if(verify){if(!existsSync(join(dest,name))||!readFileSync(join(dest,name)).equals(b))throw Error(`Vendor differs: ${name}`);}
  else{mkdirSync(dirname(join(dest,name)),{recursive:true});writeFileSync(join(dest,name),b);}
};
try{
  const response=await fetch('https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-4.0.379.tgz');
  if(!response.ok)throw Error(`PDF.js package HTTP ${response.status}`);
  const archive=Buffer.from(await response.arrayBuffer());
  if('sha512-'+createHash('sha512').update(archive).digest('base64')!==sri)throw Error('PDF.js package integrity mismatch');
  const tgz=join(temp,'package.tgz');writeFileSync(tgz,archive);
  for(const name of ['pdf.mjs','pdf.worker.mjs'])put('pdfjs/'+name,execFileSync('tar',['-xOf',tgz,'package/legacy/build/'+name],{maxBuffer:8*1024*1024}));
  put('pdfjs/LICENSE',execFileSync('tar',['-xOf',tgz,'package/LICENSE'],{maxBuffer:128*1024}));
  const licenses=new Map();
  for(const lib of libs){
    const pkg=JSON.parse(readFileSync(join(packageRoot(lib.name),'package.json')));
    if(pkg.version!==lib.version)throw Error(`Expected ${lib.name}@${lib.version}, found ${pkg.version}`);
    const result=await build({stdin:{contents:lib.entry,resolveDir:root,sourcefile:'edge-pdf-vendor.ts'},absWorkingDir:root,bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022',write:false,metafile:true,preserveSymlinks:true,legalComments:'eof',logLevel:'silent'});
    const header=lib.name==='pdf-lib'?'// @ts-self-types="./types/pdf-lib/index.d.ts"\n':'';
    put(lib.file,Buffer.concat([Buffer.from(header),result.outputFiles[0].contents]));manifest.libraries.push({name:lib.name,version:lib.version,file:lib.file});
    for(const input of Object.keys(result.metafile.inputs)){
      if(!input.includes('node_modules/'))continue;
      let dir=dirname(resolve(root,input));
      while(dir!==dirname(dir)&&!existsSync(join(dir,'package.json')))dir=dirname(dir);
      if(!existsSync(join(dir,'package.json')))continue;
      const meta=JSON.parse(readFileSync(join(dir,'package.json')));const key=meta.name+'@'+meta.version;
      if(licenses.has(key))continue;
      const license=['LICENSE','LICENSE.md','LICENSE.txt','LICENSE-MIT','license','license.md'].find(n=>existsSync(join(dir,n)));
      if(license)licenses.set(key,readFileSync(join(dir,license),'utf8'));
    }
  }
  // Preserve the publisher's actual declarations without importing its entire
  // npm package at runtime. Only module paths and comments are transformed.
  const typeRoots=[['pdf-lib',join(packageRoot('pdf-lib'),'cjs')],['standard-fonts',join(packageRoot('@pdf-lib/standard-fonts'),'lib')]];
  const typePath=file=>{for(const [name,base] of typeRoots){const r=relative(base,file);if(!r.startsWith('..'))return `types/${name}/${r}`;}throw Error(`Unexpected type dependency ${file}`);};
  const seen=new Set();
  function declarations(file){
    if(seen.has(file))return;seen.add(file);
    const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
    const edits=[];
    function rewrite(spec){
      const resolved=ts.resolveModuleName(spec.text,file,{moduleResolution:ts.ModuleResolutionKind.Node10},ts.sys).resolvedModule?.resolvedFileName;
      if(!resolved?.endsWith('.d.ts'))throw Error(`Unresolved declaration ${spec.text}`);
      let target=relative(dirname(typePath(file)),typePath(resolved));if(!target.startsWith('.'))target='./'+target;
      edits.push([spec.getStart(source)+1,spec.end-1,target]);declarations(resolved);
    }
    function visit(node){
      if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))rewrite(node.moduleSpecifier);
      if(ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)&&ts.isStringLiteral(node.argument.literal))rewrite(node.argument.literal);
      ts.forEachChild(node,visit);
    }
    visit(source);
    let text=source.text;for(const [a,b,target] of edits.sort((a,b)=>b[0]-a[0]))text=text.slice(0,a)+target+text.slice(b);
    const normalized=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed}).printFile(ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS));
    put(typePath(file),normalized);
  }
  declarations(join(packageRoot('pdf-lib'),'cjs/index.d.ts'));
  // TypeScript's application compiler resolves .mjs through .d.mts, whereas
  // Deno also understands @ts-self-types. Keep both consumers type checked.
  put('pdfLib.d.mts','export * from "./types/pdf-lib/index.d.ts";\n');
  put('pdfjs/pdf.d.mts',`/** PDF.js 4.0.379 surface consumed by the private server reader. */
import type { PdfDocumentLike } from "../../../pdfLettura.ts";
export const GlobalWorkerOptions: { workerSrc: string };
export const OPS: Readonly<Record<string, number>>;
export function getDocument(options: {
  data: Uint8Array;
  useSystemFonts: boolean;
  disableFontFace: boolean;
  isEvalSupported: boolean;
  verbosity: number;
}): { promise: Promise<PdfDocumentLike>; destroy(): Promise<void> };
`);
  // The reader installs this namespace opaquely; it does not call the worker.
  put('pdfjs/pdf.worker.d.mts','export const WorkerMessageHandler: unknown;\n');
  put('LICENSES.txt',[...licenses].sort(([a],[b])=>a.localeCompare(b)).map(([n,l])=>`${n}\n${l}`).join('\n\n'));
  const serialized=JSON.stringify(manifest,null,2)+'\n';
  if(verify){if(readFileSync(join(dest,'manifest.json'),'utf8')!==serialized)throw Error('Vendor manifest differs');}
  else writeFileSync(join(dest,'manifest.json'),serialized);
  console.log(JSON.stringify({ok:true,verify,files:Object.keys(manifest.files).length,bytes:Object.values(manifest.files).reduce((n,f)=>n+f.bytes,0)}));
}finally{rmSync(temp,{recursive:true,force:true});}
