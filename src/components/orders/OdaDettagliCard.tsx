import { PAGAMENTI_FORNITORI, etichettaPagamentoFornitore } from "@/lib/impostazioni/pagamentiFornitori";
import { useState, type FormEvent, type ReactNode } from "react";
import { CreditCard, Loader2, Pencil, Save } from "lucide-react";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DestinazioneDocumento } from "@/components/documentiOperativi/DestinazioneDocumento";
import { CLAUSOLE_INVERSIONE, type ClausolaInversione, type DocumentoOperativo, testoInversioneContabile } from "@/lib/documentiOperativi/modello";
import { TERMINI_PRESET } from "@/lib/terminiPagamento";
import { isValidEmail } from "@/lib/email/preferencesValidators";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { aggiornamentoDettagliOda } from "@/lib/orders/dettagliDocumentoOda";
import { OfficeSelect } from "./OfficeSelect";
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DialogContentOperativo } from "./generali/design/ContestoOperativo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OdaDettagliCard({documento,fornitore,orderId,internalNotes,condizioniFornitore,paymentMethod,canEdit,aliquotaFornitore,onImpostaIvaRighe,onSave,onEditingChange}: {
  documento:DocumentoOperativo; /** Il fornitore già scritto nella pagina: il destinatario si ripete solo se è un altro. */ fornitore?:{nome?:string | null;email?:string | null}; orderId:string | null; internalNotes:string | null; condizioniFornitore:string;
  paymentMethod?:string | null; canEdit:boolean; aliquotaFornitore?:number | null; onImpostaIvaRighe?:(aliquota:number)=>Promise<unknown>; onSave:(patch:TablesUpdate<"purchase_orders">)=>Promise<unknown>; onEditingChange?:(editing:boolean)=>void;
}) {
  const t = useT();
  const [editing,setEditing] = useState(false);
  const cambiaEditing = (v:boolean) => {setEditing(v);onEditingChange?.(v);};
  const dato = (label:string,value?:ReactNode) => value == null || value === "" || value === "—" ? null : <div><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-slate-800">{value}</dd></div>;
  return <><QuoteCard title={t("Dettagli ordine e pagamento")} icon={<CreditCard className="h-4 w-4" />} action={canEdit && !editing && <Button size="sm" variant="outline" onClick={()=>cambiaEditing(true)}><Pencil className="h-3.5 w-3.5" />{t("Modifica dettagli")}</Button>}>
      <div className="mb-4 rounded-lg border bg-slate-50 px-4 py-3">
        <p className="text-xs text-slate-500">{t("Condizioni di pagamento dell’ordine")}</p>
        <p className="mt-1 whitespace-pre-wrap text-sm font-semibold text-slate-900">{documento.pagamento || condizioniFornitore}</p>
        {documento.pagamento && documento.pagamento !== condizioniFornitore && <p className="mt-2 text-xs text-slate-500">{t("Anagrafica fornitore: {condizioni}", { condizioni: condizioniFornitore })}</p>}
      </div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        {dato(t("Metodo di pagamento"),t(etichettaPagamentoFornitore(paymentMethod ?? null)))}
        {dato(t("Tipo documento"),documento.tipo === "servizi" ? t("Ordine di servizi e lavori") : t("Ordine materiali"))}
        {documento.inversioneContabile && dato("IVA",testoInversioneContabile(documento))}
        {/* Date e fornitore sono già in «Info ordine» e nel riquadro del fornitore: qui solo un destinatario diverso. */}
        {documento.destinatario.nome !== fornitore?.nome && dato(t("Destinatario"),documento.destinatario.nome)}{documento.destinatario.email !== fornitore?.email && dato(t("Email destinatario"),documento.destinatario.email)}{dato(t("Nostro codice cliente"),documento.codiceCliente)}
        {dato(t("Referente fornitore"),[documento.referente,documento.referenteEmail,documento.referenteTelefono].filter(Boolean).join("\n"))}
        {dato(t("Riferimento preventivo / documento"),documento.riferimento)}
        {dato(t("Consegna / ritiro"),({cantiere:t("Cantiere della commessa"),magazzino:t("Nostro magazzino"),ritiro:t("Ritiro dal fornitore"),altro:t("Altro indirizzo")})[documento.destinazioneTipo || "altro"])}
        {dato(t("Indirizzo di destinazione"),documento.luogo)}{dato(t("Referente per la consegna"),documento.referenteConsegna)}{dato(t("Istruzioni di consegna"),documento.noteConsegna)}
      </dl>
      {(documento.condizioni || internalNotes) && <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">{dato(t("Condizioni aggiuntive"),documento.condizioni)}{dato(t("Note interne (escluse da PDF ed email)"),internalNotes)}</dl>}
  </QuoteCard>
  {editing && <Dialog open onOpenChange={cambiaEditing}>
    <DialogContentOperativo struttura="contenuta">
      <DialogHeader><DialogTitle>{t("Dettagli ordine e pagamento")}</DialogTitle><DialogDescription>{t("Condizioni, destinatario e istruzioni di consegna dell’ordine.")}</DialogDescription></DialogHeader>
      <DettagliForm documento={documento} orderId={orderId} internalNotes={internalNotes} condizioniFornitore={condizioniFornitore} paymentMethod={paymentMethod} aliquotaFornitore={aliquotaFornitore} onImpostaIvaRighe={onImpostaIvaRighe} onSave={async patch=>{await onSave(patch);cambiaEditing(false);}} onCancel={()=>cambiaEditing(false)} />
    </DialogContentOperativo>
  </Dialog>}</>;
}

function DettagliForm({documento,orderId,internalNotes,condizioniFornitore,paymentMethod,aliquotaFornitore,onImpostaIvaRighe,onSave,onCancel}: {
 documento:DocumentoOperativo;orderId:string | null;internalNotes:string | null;condizioniFornitore:string;paymentMethod?:string | null;aliquotaFornitore?:number | null;onImpostaIvaRighe?:(aliquota:number)=>Promise<unknown>;
 onSave:(patch:TablesUpdate<"purchase_orders">)=>Promise<unknown>;onCancel:()=>void;
}) {
 const tr = useT();
 const [d,setD]=useState(documento);
 const [metodo,setMetodo]=useState(paymentMethod || "");
 const [noteInterne,setNoteInterne]=useState(internalNotes || "");
 const [aliquotaRipristino,setAliquotaRipristino]=useState(String(aliquotaFornitore || 22));
 const inversioneCambiata=!!d.inversioneContabile !== !!documento.inversioneContabile;
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState<string | null>(null);
 const cambia=<K extends keyof DocumentoOperativo>(key:K,value:DocumentoOperativo[K])=>setD(prev=>({...prev,[key]:value}));
 const salva=async(e:FormEvent)=>{
  e.preventDefault();if(saving)return;
  if(!d.destinatario.nome.trim() || !d.data) {setError(tr("Inserisci il destinatario e la data di emissione."));return;}
  if([d.destinatario.email,d.referenteEmail].some(email=>email?.trim() && !isValidEmail(email.trim()))) {setError(tr("Controlla gli indirizzi email del destinatario e del referente."));return;}
  const aliquota=d.inversioneContabile ? 0 : Number(aliquotaRipristino);
  if(inversioneCambiata && (!Number.isFinite(aliquota) || aliquota<0 || aliquota>100)) {setError(tr("Indica un’aliquota IVA tra 0 e 100."));return;}
  setSaving(true);setError(null);
  // Prima le righe: se il secondo passo fallisce, le modifiche restano qui e si riprova.
  try {if(inversioneCambiata) await onImpostaIvaRighe?.(aliquota);await onSave(aggiornamentoDettagliOda(d,noteInterne,metodo));}
  catch {setError(tr("Dettagli non salvati. Le modifiche sono ancora qui: riprova."));setSaving(false);}
 };
 const campo=(label:string,key:"data"|"consegna"|"riferimento"|"codiceCliente"|"referente"|"referenteEmail"|"referenteTelefono",type="text")=><div><Label htmlFor={`oda-${key}`}>{label}</Label><Input id={`oda-${key}`} type={type} maxLength={1000} value={d[key] || ""} onChange={e=>cambia(key,e.target.value)} /></div>;
 return <form onSubmit={salva} className="commessa-modal-form">
  <p className="text-sm text-slate-500">{tr("Questi dati si salvano sull’ordine e vengono ripresi nel PDF e nelle email. L’anagrafica del fornitore si modifica nel riquadro Fornitore.")}</p>
  <div className="commessa-modal-body"><fieldset disabled={saving} className="min-w-0 space-y-5">
   <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-4">
    <Label htmlFor="oda-metodo-pagamento">{tr("Metodo di pagamento")}</Label>
    <OfficeSelect id="oda-metodo-pagamento" label={tr("Metodo di pagamento")} value={metodo} onValueChange={setMetodo} className="mb-3 mt-1"
     options={[{value:"",label:tr("Da concordare")},...(metodo && !PAGAMENTI_FORNITORI.some(m=>m.value === metodo) ? [{value:metodo,label:etichettaPagamentoFornitore(metodo)}] : []),...PAGAMENTI_FORNITORI.map(m=>({value:m.value,label:tr(m.label)}))]} />
    <Label htmlFor="oda-pagamento">{tr("Condizioni di pagamento dell’ordine")}</Label><Textarea id="oda-pagamento" value={d.pagamento || ""} maxLength={4000} onChange={e=>cambia("pagamento",e.target.value)} />
    <p className="mt-2 text-xs text-slate-500">{tr("Concordato con il fornitore: {condizioni}", { condizioni: condizioniFornitore })}</p>
    <Button type="button" variant="ghost" size="sm" className="mt-1 px-0 text-orange-800" onClick={()=>cambia("pagamento",condizioniFornitore)}>{tr("Usa condizioni del fornitore")}</Button>
    <div className="mt-2 flex flex-wrap gap-1.5">{TERMINI_PRESET.map(t=><button type="button" key={t} className="rounded-full border border-orange-100 bg-white px-2 py-1 text-xs text-slate-600 hover:border-orange-300" onClick={()=>cambia("pagamento",t)}>{t}</button>)}</div>
   </div>
   <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    <div><Label htmlFor="oda-tipo">{tr("Tipo documento")}</Label><OfficeSelect id="oda-tipo" label={tr("Tipo documento")} value={d.tipo} onValueChange={v=>cambia("tipo",v === "servizi" ? "servizi" : "materiali")}
     options={[{value:"materiali",label:tr("Ordine materiali")},{value:"servizi",label:tr("Ordine di servizi e lavori")}]} /></div>
    {campo(tr("Data emissione"),"data","date")}{campo(tr("Consegna prevista"),"consegna","date")}
    <div><Label htmlFor="oda-destinatario">{tr("Destinatario")}</Label><Input id="oda-destinatario" required value={d.destinatario.nome} onChange={e=>cambia("destinatario",{...d.destinatario,nome:e.target.value})} /></div>
    <div><Label htmlFor="oda-destinatario-email">{tr("Email destinatario")}</Label><Input id="oda-destinatario-email" type="email" value={d.destinatario.email || ""} onChange={e=>cambia("destinatario",{...d.destinatario,email:e.target.value})} /></div>
    {campo(tr("Nostro codice cliente"),"codiceCliente")}
    <div className="sm:col-span-2"><Label htmlFor="oda-destinatario-indirizzo">{tr("Sede del destinatario")}</Label><Input id="oda-destinatario-indirizzo" value={d.destinatario.indirizzo || ""} onChange={e=>cambia("destinatario",{...d.destinatario,indirizzo:e.target.value})} /></div>
    <div><Label htmlFor="oda-destinatario-iva">{tr("Partita IVA destinatario")}</Label><Input id="oda-destinatario-iva" value={d.destinatario.partitaIva || ""} onChange={e=>cambia("destinatario",{...d.destinatario,partitaIva:e.target.value})} /></div>
    {campo(tr("Nome referente fornitore"),"referente")}{campo(tr("Email referente fornitore"),"referenteEmail","email")}{campo(tr("Telefono referente fornitore"),"referenteTelefono","tel")}
    {campo(tr("Riferimento preventivo / documento"),"riferimento")}
   </div>
   <div className="rounded-xl border border-slate-200 p-4">
    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={!!d.inversioneContabile} onChange={e=>cambia("inversioneContabile",e.target.checked)} />{tr("Reverse charge (inversione contabile)")}</label>
    <p className="mt-1 text-xs text-slate-500">{tr("Tutte le righe dell’ordine passano a IVA zero e la dicitura compare a video, sul PDF e nell’email. Di norma vale per le prestazioni, non per la semplice fornitura di materiali: nel dubbio chiedi al commercialista.")}</p>
    {d.inversioneContabile && <div className="mt-3 max-w-md"><Label htmlFor="oda-clausola">{tr("Norma citata sul documento")}</Label><OfficeSelect id="oda-clausola" label={tr("Norma citata sul documento")} value={d.clausolaInversione ?? ""} onValueChange={v=>cambia("clausolaInversione",(v || null) as ClausolaInversione | null)} options={[{value:"",label:"Art. 17 c. 6, senza indicare la lettera"},...CLAUSOLE_INVERSIONE.map(c=>({value:c.value,label:c.label}))]} /></div>}
    {inversioneCambiata && !d.inversioneContabile && <div className="mt-3 max-w-[12rem]"><Label htmlFor="oda-aliquota-ripristino">{tr("Aliquota IVA da rimettere")}</Label><Input id="oda-aliquota-ripristino" type="number" min="0" max="100" value={aliquotaRipristino} onChange={e=>setAliquotaRipristino(e.target.value)} /></div>}
   </div>
   <DestinazioneDocumento documento={d} commessaId={orderId} onChange={patch=>setD(prev=>({...prev,...patch}))} />
   <div className="grid gap-4 sm:grid-cols-2">
    <div><Label htmlFor="oda-note-consegna">{tr("Istruzioni per consegna o accesso")}</Label><Textarea id="oda-note-consegna" value={d.noteConsegna || ""} maxLength={10000} onChange={e=>cambia("noteConsegna",e.target.value)} /></div>
    <div><Label htmlFor="oda-condizioni">{tr("Condizioni aggiuntive per il destinatario")}</Label><Textarea id="oda-condizioni" value={d.condizioni || ""} maxLength={10000} onChange={e=>cambia("condizioni",e.target.value)} /></div>
    <div><Label htmlFor="oda-note">{tr("Note dell’ordine per il destinatario")}</Label><Textarea id="oda-note" value={d.note || ""} maxLength={10000} onChange={e=>cambia("note",e.target.value)} /></div>
    <div><Label htmlFor="oda-note-interne">{tr("Note interne (escluse da PDF ed email)")}</Label><Textarea id="oda-note-interne" value={noteInterne} maxLength={10000} onChange={e=>setNoteInterne(e.target.value)} /></div>
   </div>
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!d.noteNelMessaggio} onChange={e=>cambia("noteNelMessaggio",e.target.checked)} />{tr("Riporta le note anche nel messaggio che accompagna il PDF")}</label>
   {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
   </fieldset></div>
   <div className="commessa-inline-actions"><Button type="button" disabled={saving} variant="ghost" onClick={onCancel}>{tr("Annulla")}</Button><Button type="submit" disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{tr("Salva dettagli ordine")}</Button></div>
 </form>;
}
