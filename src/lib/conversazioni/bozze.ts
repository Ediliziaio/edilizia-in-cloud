export const DRAFT_EVENT = 'conversation-draft-change';
export function segnalaBozza() { window.dispatchEvent(new Event(DRAFT_EVENT)); }

/** Only presence is shared with the inbox; message contents stay in tab-local storage. */
export function chiaviBozze(userId?: string, companyId?: string | null): string {
 if (!userId || !companyId) return '[]';
 const native = `conversation-draft:${userId}:${companyId}:`;
 const partner = `conv-draft:${userId}:${companyId}:`;
 const result = new Set<string>();
 try {
  for (let i=0;i<sessionStorage.length;i++) {
   const key=sessionStorage.key(i); if(!key) continue;
   if(key.startsWith(native)) {
    const [tipo,id,field]=key.slice(native.length).split(':');
    if(tipo&&id&&field&&!['canale','mittente'].includes(field)&&sessionStorage.getItem(key)?.trim()) result.add(`${tipo}:${id}`);
   } else if(key.startsWith(partner)) {
    const [tipo,id]=key.slice(partner.length).split(':');
    try {const draft=JSON.parse(sessionStorage.getItem(key)??'null');if(tipo&&id&&(draft?.subject?.trim()||draft?.body?.trim()||draft?.pendingFileCount>0||draft?.attachments?.length>0)) result.add(`${tipo}:${id}`);} catch { /* Ignore malformed drafts. */ }
   }
  }
 } catch { /* Storage may be disabled. */ }
 return JSON.stringify([...result].sort());
}
