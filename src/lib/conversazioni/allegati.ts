export type AllegatoConversazione={id:string;nome:string;mime?:string;dimensione?:number;url?:string;bucket?:string;path?:string;companyWaMessageId?:string};
export type DettagliMessaggio={allegati:AllegatoConversazione[];mittente?:string;destinatario?:string};
export function urlMediaSicuro(value:unknown):string|undefined {
 if(typeof value!=='string')return;try{const u=new URL(value);if(u.username||u.password)return;if(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))return u.href;}catch{/* A storage path is not a public URL. */}
}
const testo=(v:unknown)=>typeof v==='string'&&v.trim()?v.trim():undefined;
export function leggiAllegati(value:unknown,prefix='file'):AllegatoConversazione[]{
 if(!Array.isArray(value))return [];
 return value.map((v,i)=>{
   const a:Record<string,unknown> = typeof v==='string'
     ? urlMediaSicuro(v) ? {url:v} : {filename:v}
     : v && typeof v==='object' ? v as Record<string,unknown> : {};
   const payload = a.payload && typeof a.payload==='object' ? a.payload as Record<string,unknown> : {};
   const url = urlMediaSicuro(a.url ?? a.file_url ?? payload.url);
   const path = testo(a.storage_path);
   const nome = testo(a.filename) ?? testo(a.name) ?? testo(payload.filename)
     ?? testo(path?.split('/').pop()) ?? testo(url && new URL(url).pathname.split('/').pop()) ?? `Allegato ${i+1}`;
   return {id:`${prefix}:${i}`, nome, mime:testo(a.mime)??testo(a.content_type)??testo(a.mime_type)??testo(a.contentType)??testo(payload.mime_type),
     dimensione:typeof a.size==='number'?a.size:undefined,url,path,bucket:testo(a.bucket)??(path?'email-attachments':undefined)};
 });
}
export function tipoAllegato(a:AllegatoConversazione):'image'|'audio'|'video'|'pdf'|'file'{
 const ext=(a.nome+' '+(a.path??'')+' '+(a.url?.split(/[?#]/)[0]??'')).toLowerCase();const mime=a.mime?.toLowerCase().split(';')[0].trim()??'';
 if(/^image\/(jpeg|png|gif|webp|avif)$/.test(mime)||/\.(jpe?g|png|gif|webp|avif)(?:\s|$)/.test(ext))return 'image';
 if(mime.startsWith('audio/')||mime==='audio'||/\.(mp3|ogg|opus|m4a|aac|wav|amr)(?:\s|$)/.test(ext))return 'audio';
 if(mime.startsWith('video/')||mime==='video'||/\.(mp4|webm|mov|3gp)(?:\s|$)/.test(ext))return 'video';
 if(mime==='application/pdf'||/\.pdf(?:\s|$)/.test(ext))return 'pdf';return 'file';
}
export function allegatoMedia(url:string|null|undefined,testoMessaggio='',id='media',mime?:string,path?:string,bucket?:string):AllegatoConversazione|undefined {
 const detected=(mime==='image'?'image/jpeg':mime==='text'?undefined:mime)??(/\[audio\]/i.test(testoMessaggio)?'audio':/\[immagine\]/i.test(testoMessaggio)?'image/jpeg':/\[video\]/i.test(testoMessaggio)?'video':undefined);
 if(!url&&!path&&!detected?.startsWith('audio')&&!detected?.startsWith('image')&&!detected?.startsWith('video')&&detected!=='document')return;
 const name=path?.split('/').pop();const ext=name?.match(/\.[a-z0-9]{2,5}$/i)?.[0]??'';const friendly=detected?.startsWith('audio')?`Messaggio vocale${ext}`:detected?.startsWith('image')?`Immagine allegata${ext}`:detected?.startsWith('video')?`Video allegato${ext}`:name??'Allegato';return {id,nome:friendly,mime:detected,url:urlMediaSicuro(url),path,bucket};
}
