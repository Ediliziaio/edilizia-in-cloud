import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription } from '@/components/ui/dialog';
import { ConversazioniAziendali } from './ConversazioniAziendali';
import type { DocumentoConversazione, Interlocutore } from '@/lib/conversazioni/aziendali';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
export function ConversazioniDocumentoDialog({open,onOpenChange,companyId,persona,documento,onScrivi}:{open:boolean;onOpenChange:(open:boolean)=>void;companyId:string;persona:Interlocutore;documento:DocumentoConversazione;onScrivi:()=>void}) {
 const t=useT();
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="flex h-[min(90dvh,900px)] max-w-[min(1440px,96vw)] flex-col gap-3 rounded-2xl p-4"><DialogHeader><DialogTitle>{t('Conversazioni')} · {documento.numero}</DialogTitle><DialogDescription>{persona.nome}</DialogDescription></DialogHeader><div className="min-h-0 flex-1"><ConversazioniAziendali key={`${companyId}:${persona.id}:${documento.id}`} companyId={companyId} iniziale={persona} documento={documento} onScriviDocumento={()=>{onOpenChange(false);onScrivi();}}/></div></DialogContent></Dialog>;
}
