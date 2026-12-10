import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resolve,join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync } from 'node:fs';
import { defaultBuildRuntime,bundleInvocation,resourceViolation,processTreeRss,processTreePids,signalProcessTree,runBundle } from './bundle.mjs';
const root=resolve(import.meta.dirname,'../..');
test('launcher preserves Vite arguments as separate values and uses Bun small-memory mode',()=>{
 const call=bundleInvocation(root,['--mode','development','--config','a config.ts'],{EIC_BUILD_RUNTIME:'bun',EIC_BUN_BIN:'/custom/bun'});
 assert.equal(call.command,'/custom/bun');assert.deepEqual(call.args.slice(-5),['build','--mode','development','--config','a config.ts']);assert.equal(call.args[0],'--smol');
});
test('explicit Node runtime uses the installed Vite CLI, configured heap and separate user arguments',()=>{
 const args=['--mode','development','--config','a config.ts'];
 const node=bundleInvocation(root,args,{EIC_BUILD_RUNTIME:'node',BUILD_HEAP_MB:'12288',EIC_BUN_BIN:'/unused/bun'});
 const bun=bundleInvocation(root,args,{EIC_BUILD_RUNTIME:'bun'});
 assert.equal(node.runtime,'node');assert.equal(node.command,process.versions.bun?'node':process.execPath);assert.equal(node.heapMb,12288);
 assert.equal(node.args[0],'--max-old-space-size=12288');assert.equal(node.args[1],bun.args[1]);
 assert.deepEqual(node.args.slice(2),['build',...args]);assert.equal(bun.runtime,'bun');assert.equal(bun.heapMb,null);
 assert.equal(bundleInvocation(root,[],{EIC_BUILD_RUNTIME:'node'}).args[0],'--max-old-space-size=8192');
});
test('invalid explicit runtime or Node heap fails before starting a build; no automatic fallback',()=>{
 for(const runtime of ['automatic','Node','', 'node --extra'])assert.throws(()=>bundleInvocation(root,[],{EIC_BUILD_RUNTIME:runtime}),/EIC_BUILD_RUNTIME non valido/);
 for(const heap of ['0','-1','abc','1.5',''])assert.throws(()=>bundleInvocation(root,[],{EIC_BUILD_RUNTIME:'node',BUILD_HEAP_MB:heap}),/BUILD_HEAP_MB/);
});
test('resource guard fails safely on exhausted disk or memory, not for normal peak',()=>{
 const base={rssBytes:5e9,freeBytes:2e9,maxRssBytes:7.5e9,minFreeBytes:1e9};
 assert.equal(resourceViolation(base),null);assert.match(resourceViolation({...base,rssBytes:8e9}),/memoria/);assert.match(resourceViolation({...base,freeBytes:0.9e9}),/disco/);
});

test('memory guard includes descendant workers but excludes unrelated processes',()=>{
 assert.equal(processTreeRss('1 0 100\n2 1 200\n3 2 300\n4 0 900',1),600*1024);
});

test('macOS missing-group EPERM after success is harmless only when no build processes remain',()=>{
 const signals=[];
 signalProcessTree(101,'SIGKILL',{platform:'darwin',snapshot:()=>"200 1 200",kill:(pid,signal)=>{signals.push([pid,signal]);if(pid<0)throw Object.assign(new Error('group unavailable'),{code:'EPERM'});}});
 assert.deepEqual(signals,[[-101,'SIGKILL']]);
});
test('EPERM group fallback still terminates actual descendants and orphaned group members',()=>{
 const signals=[];
 signalProcessTree(101,'SIGTERM',{platform:'darwin',snapshot:()=>"101 50 101\n102 101 101\n103 1 101\n200 1 200",kill:(pid,signal)=>{signals.push([pid,signal]);if(pid<0)throw Object.assign(new Error('group unavailable'),{code:'EPERM'});}});
 assert.deepEqual(signals.map(([pid])=>pid),[-101,103,102,101]);
 assert.deepEqual(processTreePids('101 50 101\n102 101 101\n103 1 101\n200 1 200',101),[103,102,101]);
});

test('Node selection runs the resolved CLI without Bun and persists actual runtime metadata',async()=>{
 const fixture=mkdtempSync(resolve(root,'work/node-runtime-test-'));
 try {
  const vite=join(fixture,'node_modules/vite');mkdirSync(join(vite,'bin'),{recursive:true});
  writeFileSync(join(fixture,'package.json'),'{}');writeFileSync(join(vite,'package.json'),' {"name":"vite","type":"module"}');
  writeFileSync(join(vite,'bin/vite.js'),`import {strict as assert} from 'node:assert';assert.equal(process.versions.bun,undefined);assert.deepEqual(process.argv.slice(2),['build','--mode','development']);assert.ok(process.execArgv.includes('--max-old-space-size=64'));setTimeout(()=>{},650);`);
  const file=join(fixture,'metrics.json');
  await runBundle({root:fixture,args:['--mode','development'],env:{...process.env,EIC_BUILD_RUNTIME:'node',BUILD_HEAP_MB:'64',BUILD_MAX_RSS_MB:'128',EIC_BUN_BIN:'/must-not-be-used',EIC_BUILD_METRICS_FILE:file}});
  const metrics=JSON.parse(readFileSync(file,'utf8'));
  const nodeVersion=spawnSync(process.versions.bun?'node':process.execPath,['--version'],{encoding:'utf8'}).stdout.trim();
  assert.equal(metrics.runtime,`Node ${nodeVersion}`);assert.equal(metrics.runtimeName,'node');assert.equal(metrics.heapMb,64);assert.equal(metrics.exitCode,0);
 }finally{rmSync(fixture,{recursive:true,force:true});}
});

test('8 GB Mac selects the native complete build before starting; CI and overrides are stable',()=>{
 const mac={platform:'darwin',memoryBytes:8*1024**3};
 assert.equal(defaultBuildRuntime({},mac),'rolldown');
 assert.equal(defaultBuildRuntime({CI:'true'},mac),'bun');
 assert.equal(defaultBuildRuntime({EIC_BUILD_RUNTIME:'node'},mac),'node');
 assert.equal(defaultBuildRuntime({},{platform:'linux',memoryBytes:8*1024**3}),'bun');
 const native=bundleInvocation(root,['--outDir','work/check'],{},mac);
 assert.equal(native.heapMb,3072);assert.equal(native.runtime,'rolldown');
 assert.deepEqual(native.args.slice(1),[resolve(root,'tools/local-build/build.mjs'),'--outDir','dist','--outDir','work/check']);
});
