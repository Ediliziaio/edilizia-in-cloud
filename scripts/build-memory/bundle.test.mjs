import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { bundleInvocation,resourceViolation,processTreeRss,processTreePids,signalProcessTree } from './bundle.mjs';
const root=resolve(import.meta.dirname,'../..');
test('launcher preserves Vite arguments as separate values and uses Bun small-memory mode',()=>{
 const call=bundleInvocation(root,['--mode','development','--config','a config.ts'],{EIC_BUN_BIN:'/custom/bun'});
 assert.equal(call.command,'/custom/bun');assert.deepEqual(call.args.slice(-5),['build','--mode','development','--config','a config.ts']);assert.equal(call.args[0],'--smol');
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
