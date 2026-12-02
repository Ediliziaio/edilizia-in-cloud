import {it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import {assertCommercialStorageActor} from '../../../supabase/functions/_shared/commercialStorage';
it('does not disclose buffered OCR text when source access is revoked during extraction',async()=>{
 const source=readFileSync('supabase/functions/silvio-extract-pdf/index.ts','utf8');const ast=ts.createSourceFile('edge.ts',source,ts.ScriptTarget.Latest,true);
 const statement=ast.statements.find(n=>ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(ast)==='Deno.serve') as ts.ExpressionStatement;
 const fn=(statement.expression as ts.CallExpression).arguments[0].getText(ast);const compiled=ts.transpileModule(`const handler=${fn};`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 let allowed=true;const rpc=vi.fn(async()=>({data:{allowed},error:null as null}));const download=vi.fn(async()=>({data:new Blob(['%PDF-private']),error:null as null}));const db={rpc,storage:{from:()=>({download})}};
 const handler=vm.runInNewContext(compiled+';handler',{Request,Response,Blob,Date,JSON,String,Number,Math,crypto:webcrypto,console:{warn(){}},Deno:{env:{get:()=> 'isolated-test'}},getCorsHeaders:()=>({}),chiamataInternaValida:()=>true,createClient:()=>db,requireCompanyAccess:async()=>{},assertCommercialStorageActor,nomeBucketSicuro:()=>true,percorsoStorageSicuro:()=>true,extractPdfWithCoverage:async()=>{allowed=false;return{text:'PRIVATE OCR BUFFER',coverage:{pages_total:1,text_truncated:false,pages_ocr:[] as number[],pages_unreadable:[] as number[]}};},erroreAiPerUtente:()=>null as null,errorResponse:(error:string,status:number)=>new Response(JSON.stringify({error}),{status}),jsonResponse:(body:unknown,status:number)=>new Response(JSON.stringify(body),{status})});
 const result=await handler(new Request('https://isolated.test',{method:'POST',body:JSON.stringify({company_id:'company',per_utente:'actor',storage_path:'company/private.pdf',bucket:'silvio-uploads'})}));
 expect(download).toHaveBeenCalledOnce();expect(rpc).toHaveBeenCalledTimes(2);expect(result.status).toBe(500);expect(await result.text()).not.toContain('PRIVATE OCR BUFFER');
});
