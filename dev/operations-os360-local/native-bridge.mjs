import {nativeRequest,nativeSession,nativeToken,assertNativeIsolation} from './native-runtime.mjs';
/** Same-origin transport only: authorization and data decisions belong to native services/RLS. */
export function nativeBridge(runtime,origin,{edge}={}){
 assertNativeIsolation(runtime);const expectedHost=new URL(origin).host;
 return async(req,res)=>{
  const json=(v,status=200)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(v));};
  res.setHeader('Cache-Control','no-store');
  try{
   if(req.headers.host!==expectedHost||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers.origin&&req.headers.origin!==origin)return json({message:'Solo collaudo locale, stessa origine'},403);
   const url=new URL(req.url,origin),path=url.pathname.replace(/^\/__os360/,'');
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>52*1024*1024)return json({message:'Richiesta troppo grande'},413);chunks.push(chunk);}const body=chunks.length?Buffer.concat(chunks):undefined;
   if(path==='/local/health'&&req.method==='GET'){const [auth,rest,storage]=await Promise.all([nativeRequest(runtime,runtime.ports.auth,'/health'),nativeRequest(runtime,runtime.ports.rest,'/'),nativeRequest(runtime,runtime.ports.storage,'/status')]);const ready=auth.status===200&&rest.status===200&&storage.status===200;return json({native:true,ready,company_id:runtime.companyId,external_calls:false},ready?200:503);}
   if(path==='/local/actors'&&req.method==='GET')return json(runtime.actors.map(({key,id,label,company_id,route})=>({key,id,label,company_id,route})));
   if(path==='/local/session'&&req.method==='POST'){const input=JSON.parse(body?.toString()??'{}');return json(await nativeSession(runtime,input.actor));}
   if(path.startsWith('/functions/v1/')){
    const name=path.slice('/functions/v1/'.length);if(edge&&['process-automation','parse-rapportino-ai','whatsapp-send','create-customer','mappa-operativa'].includes(name)){const answer=await edge(name,new Request(origin+url.pathname,{method:req.method,headers:req.headers,body:!['GET','HEAD'].includes(req.method)?body:undefined}));res.statusCode=answer.status;answer.headers.forEach((v,k)=>{if(!['content-encoding','content-length','transfer-encoding'].includes(k))res.setHeader(k,v);});res.end(Buffer.from(await answer.arrayBuffer()));return;}
    return json({message:'Servizio non collegato nel collaudo locale. Nessuna chiamata a provider esterni.'},501);
   }
   const match=/^\/(auth|rest|storage)\/v1(\/.*|$)/.exec(path);if(!match)return json({message:'Percorso locale non disponibile'},404);
   const [,_kind,suffix]=match;const result=await nativeRequest(runtime,runtime.ports[_kind],(suffix||'/')+url.search,req.method,body,req.headers);res.statusCode=result.status;for(const[k,v]of Object.entries(result.headers))res.setHeader(k,v);res.end(result.body);
  }catch{json({message:'Servizio nativo locale non disponibile. Nessun inoltro online.'},503);}
 };
}
export function nativePublicKey(runtime){return nativeToken(runtime,'anon');}
