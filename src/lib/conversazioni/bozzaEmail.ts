import { htmlDaTestoEmail,haFormattazioneEmail } from './testoEmail';
import { get,set,del } from 'idb-keyval';
import type { ComposeAttachment,ComposeContext,EmailDraftSnapshot } from '@/pages/azienda/email/components/EmailComposeDialog';
import { segnalaBozza } from './bozze';
const fileCache=new Map<string,File[]>();
const fileWrites=new Map<string,Promise<void>>();
const fileKey=(key:string)=>`conversation-mail-files:${key}`;
export async function leggiFileBozza(key:string):Promise<File[]> {
 if(fileCache.has(key))return fileCache.get(key)!;
 try {const files=await get<File[]>(fileKey(key));if(fileCache.has(key))return fileCache.get(key)!;const valid=Array.isArray(files)?files.filter(f=>f instanceof Blob&&typeof f.name==='string'):[];fileCache.set(key,valid);return valid;}catch{return [];}
}
export function salvaFileBozza(key:string,files:File[]) {
 const previous=fileCache.get(key);
 if(previous===files||(previous?.length===files.length&&previous.every((file,i)=>file===files[i])))return fileWrites.get(key)??Promise.resolve();
 fileCache.set(key,files);
 const write=(fileWrites.get(key)??Promise.resolve()).catch(()=>{}).then(()=>files.length?set(fileKey(key),files):del(fileKey(key)));
 fileWrites.set(key,write);return write;
}
export type BozzaEmail={subject:string;body:string;bodyHtml?:string;to?:string[];cc?:string[];bcc?:string[];accountId?:string;attachments?:ComposeAttachment[];outboxId?:string|null;pendingFileCount?:number};
export async function salvaBozzaEmail(key:string,draft:EmailDraftSnapshot){
 const value:BozzaEmail={subject:draft.subject,body:draft.bodyText,bodyHtml:draft.bodyHtml,to:draft.to,cc:draft.cc,bcc:draft.bcc,accountId:draft.accountId,attachments:draft.attachments,outboxId:draft.outboxId,pendingFileCount:draft.files.length};
 sessionStorage.setItem(key,JSON.stringify(value));segnalaBozza();
 return salvaFileBozza(key,draft.files);
}
export function contestoBozza(draft:BozzaEmail,base:ComposeContext,files:File[],key:string):ComposeContext {
 return {...base,conversationDraftKey:key,initialTo:draft.to??base.initialTo,initialSubject:draft.subject,initialBody:draft.body,initialBodyHtml:haFormattazioneEmail(draft.bodyHtml)?draft.bodyHtml:htmlDaTestoEmail(draft.body),initialCc:draft.cc,initialBcc:draft.bcc,initialAccountId:draft.accountId,initialAttachments:draft.attachments,initialOutboxId:draft.outboxId,documentiDaAllegare:files};
}
