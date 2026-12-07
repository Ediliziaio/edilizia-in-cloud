/** Local-only execution of the actual edge callback. Auth, ACL, Storage and receipts
 * use real native services. ONLY paid provider/payment operations are fixed fixtures.
 * This scenario does not transcribe the submitted recording. */
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {buildSync} from 'esbuild';
import {createClient} from '@supabase/supabase-js';

function compileExpression(source){return ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/^"use strict";\s*/, '').trim();}
function actualCallback(){
 const source=readFileSync('supabase/functions/parse-rapportino-ai/index.ts','utf8');
 const ast=ts.createSourceFile('edge.ts',source,ts.ScriptTarget.Latest,true);
 const found=ast.statements.filter(n=>ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(ast)==='Deno.serve');
 if(found.length!==1)throw new Error('Actual parse handler must have one Deno.serve callback');
 return compileExpression(found[0].expression.arguments[0].getText(ast));
}
function actualCompanyGuard(){
 const source=readFileSync('supabase/functions/_shared/auth.ts','utf8');
 const ast=ts.createSourceFile('auth.ts',source,ts.ScriptTarget.Latest,true);
 const names=new Set(['requireCompanyAccess','aziendaAccessibile']);
 const declarations=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text));
 if(declarations.length!==2)throw new Error('Actual company guard source changed');
 const code=compileExpression(declarations.map(n=>n.getText(ast).replace(/^export\s+/, '')).join('\n'));
 return new Function(code+'\nreturn requireCompanyAccess;')();
}
function actualProposalHelpers(){
 const out=buildSync({stdin:{contents:'export {normalizeVoiceProposal} from "./shared/campo/voiceProposal.ts";export {registerSafetyAlert} from "./supabase/functions/parse-rapportino-ai/safetyAlert.ts";',resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',write:false,logLevel:'silent'});
 const result={exports:{}};new Function('module','exports',out.outputFiles[0].text)(result,result.exports);return result.exports;
}
export function createNativeParseHandler({origin,anonKey,serviceKey}){
 const url=new URL(origin);
 if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/__os360')throw new Error('Parse scenario supports only the isolated localhost bridge');
 if(!anonKey||!serviceKey)throw new Error('Native service keys required');
 const corsHeaders={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-azienda-scheda','Access-Control-Allow-Methods':'POST, OPTIONS'};
 const deps={SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:serviceKey,Deno:{env:{get:name=>name==='SUPABASE_ANON_KEY'?anonKey:undefined}},
  createClient:(base,key,opts={})=>{if(base!==origin)throw new Error('Remote client prohibited');return createClient(base,key,{...opts,auth:{persistSession:false,autoRefreshToken:false,...opts.auth}});},
  jsonResponse:(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json','x-os360-provider-scenario':'fixed-synthetic-no-transcription'}}),
  corsHeaders,requireCompanyAccess:actualCompanyGuard(),...actualProposalHelpers(),
  MAX_RAPPORTINI_GIORNO:20,DURATA_DICHIARATA_MAX_SEC:180,
  // Explicit local payment/provider fixtures: no card, ledger or external API calls.
  gateAiPayment:async()=>null,precheckCreditoAudio:async()=>({ok:true}),creditDecisionResponse:()=>new Response('Local credit fixture',{status:402}),
  transcribeAudio:async(_bytes,_mime,measure)=>{measure.durata=10;return '[SCENARIO LOCALE FISSO — AUDIO NON TRASCRITTO] Preparazione del cantiere dimostrativo e verifica degli attrezzi.';},
  extractStructuredData:async()=>({lavorazione:'Scenario locale fisso: preparazione cantiere (audio non trascritto)',ore_lavorate:null,materiali:[],team_presenti:[],note:'Prova locale del flusso di salvataggio, con provider simulato. Non rappresenta il contenuto della registrazione.',sicurezza_alert:{rilevato:false,tipo:null,descrizione:null,gravita:null},incidenti_segnalati:[],qualita_auto_valutazione:null,lingua_originale:'it'}),
  chargeAndLogDirect:async()=>{},estimateWhisperCostUsd:()=>0,
 };
 const handler=new Function(...Object.keys(deps),`return ${actualCallback()}`)(...Object.values(deps));
 return async request=>{try{return await handler(request);}catch(error){if(error instanceof Response)return error;throw error;}};
}
