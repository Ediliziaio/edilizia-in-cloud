import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {expect,it} from 'vitest';
import {proxyCommercialStorageReads} from '../../../supabase/functions/_shared/commercialStorage';
it('requireAuth derives the delegated actor from the verified JWT and routes reads through that JWT',async()=>{
 const calls:any[]=[] as any[];
 const api=(name:string)=>({from:()=>({download(){return name},upload(){return name}})});
 const anon={auth:{getClaims:async()=>({data:{claims:{sub:'verified-user'}},error:null as null})},storage:api('jwt')};
 const admin={storage:api('service'),rpc(){return this===admin}};
 const code=ts.transpileModule(readFileSync('supabase/functions/_shared/auth.ts','utf8').replace(/^import .*;\n/gm,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const exports:any={};vm.runInNewContext(code,{exports,Response,proxyCommercialStorageReads,Deno:{env:{get:(k:string)=>k}},createClient:(...args:any[])=>{calls.push(args);return calls.length===1?anon:admin}});
 const result=await exports.requireAuth(new Request('https://fixture.invalid',{headers:{Authorization:'Bearer fixture','x-commercial-actor':'forged-admin'}}),{});
 expect(result.userId).toBe('verified-user');expect(calls[1][2].global.headers['x-commercial-actor']).toBe('verified-user');
 expect(result.supabaseAdmin.storage.from('quote-pdfs').download()).toBe('jwt');expect(result.supabaseAdmin.storage.from('quote-pdfs').upload()).toBe('service');expect(result.supabaseAdmin.rpc()).toBe(true);
 expect(calls[0][2].global.headers.Authorization).toBe('Bearer fixture');
});
