import { statoDocumentoPersonale } from "@/lib/personale/statoDocumentoPersonale";
import { UniformSelect } from "@/components/ui/uniform-select";
import { QualificheAddetto } from "@/components/sicurezza/QualificheAddetto";
/**
 * HrDocumentiSection — documenti, certificati e scadenze di un dipendente.
 * Contratto, visita medica, corsi sicurezza, idoneità, patente, DURC... con
 * data di rilascio/scadenza, file caricato e "avvisa N giorni prima".
 * Le scadenze fanno scattare l'avviso giornaliero all'admin (hr-check-scadenze).
 */
import { useMemo, useRef, useState } from "react";
import {
  useHrDocumenti, useUpsertHrDocumento, useDeleteHrDocumento, uploadHrFile, getHrFileUrl,
} from "@/hooks/useHrDocumenti";
import type { HrDocumento } from "@/types/hrDocumenti";
import { CATEGORIA_DOC, STATO_BADGE, categoriaLabel } from "@/types/hrDocumenti";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";
import { RinnovoDocumento } from "@/components/hr/RinnovoDocumento";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { FileText, Plus, Download, Pencil, Archive, Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { apriDocumentoDopoAttesa } from "@/lib/campo/apriDocumento";
import { preparaFilePersonale, ACCEPT_DOCUMENTO_PERSONALE } from "@/lib/documenti/filePersonale";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

interface Props { profiloId: string; companyId: string; }

const EMPTY: Partial<HrDocumento> = { categoria: "contratto", alert_giorni_prima: 30 };

export function HrDocumentiSection({ profiloId, companyId }: Props) {
  const t = useT();
  const [archiviati,setArchiviati]=useState(false);
  const { data: docs = [], isLoading, isError, refetch } = useHrDocumenti(profiloId,archiviati);
  const stati = useMemo(() => statiDocumenti(docs), [docs]);
  // Quelli già rinnovati in fondo: in cima resta quello che vale o che c'è da rifare.
  const inFila = useMemo(() => [...docs].sort((a, b) => Number(stati.get(a.id)?.stato === "sostituito") - Number(stati.get(b.id)?.stato === "sostituito")), [docs, stati]);
  const permissions = usePermissions();
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || (permissions.canEditPersone && !azioneNegata(permissions, "can_view_persone.5")));
  const isMobile = useIsMobile();
  const upsert = useUpsertHrDocumento(profiloId,{silenzioso:true});
  const del = useDeleteHrDocumento(profiloId);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<HrDocumento>>(EMPTY);
  const [files, setFiles] = useState<File[]>([]);
  const uploaded=useRef(new Map<File,{id:string;path:string;name:string;leggibilita?:"leggibile"|"protetto"|"da_verificare"}>());
  const fileIds=useRef(new Map<File,string>());
  const draftId=useRef(crypto.randomUUID());
  const [uploading, setUploading] = useState(false);
  const [documentoInApertura, setDocumentoInApertura] = useState<string | null>(null);

  const openNew = () => { setForm(EMPTY); setFiles([]);uploaded.current.clear();fileIds.current.clear();draftId.current=crypto.randomUUID(); setOpen(true); };
  const openEdit = (d: HrDocumento) => { setForm(d); setFiles([]);uploaded.current.clear();fileIds.current.clear();draftId.current=crypto.randomUUID(); setOpen(true); };

  const set = <K extends keyof HrDocumento,>(k: K, v: HrDocumento[K]) => setForm((f) => ({ ...f, [k]: v }));

  const onCategoria = (value: string) => {
    const cat = CATEGORIA_DOC.find((c) => c.value === value);
    if(!cat)return;
    setForm((f) => ({ ...f, categoria: cat.value, alert_giorni_prima: f.id ? f.alert_giorni_prima : (cat?.alert ?? 30) }));
  };

  const save = async () => {
    if (!canEdit) return;
    try {
      setUploading(true);
      files.forEach(f=>preparaFilePersonale(f,true));
      const queue=files.length?files:[null];
      for(let index=0;index<queue.length;index++){
        const file=queue[index];
        const patch:Partial<HrDocumento>={...form,id:file?(fileIds.current.get(file)??crypto.randomUUID()):(form.id??draftId.current)};if(file)fileIds.current.set(file,patch.id!);
        if(file){
          let up=uploaded.current.get(file);
          if(!up){const result=await uploadHrFile(companyId,profiloId,file,true);up={...result,id:patch.id??crypto.randomUUID()};uploaded.current.set(file,up);}
          patch.id=up.id;patch.file_path=up.path;patch.file_name=up.name;patch.leggibilita_file=up.leggibilita;
          if(patch.id!==form.id){delete patch.registro_revisione;delete patch.versioni;}
          if(!patch.titolo||patch.titolo===form.file_name)patch.titolo=file.name;
        }
        await upsert.mutateAsync(patch);
        if(file)setFiles(remaining=>remaining.filter(f=>f!==file));
      }
      toast.success(queue.length===1?t("Documento salvato"):`${queue.length} documenti salvati`);
      setOpen(false);
    } catch (e) {
      toast.error(messaggioErrore(e, t("Errore upload")));
    } finally { setUploading(false); }
  };

  const download = async (d: HrDocumento) => {
    if (!d.file_path || documentoInApertura) return;
    setDocumentoInApertura(d.id);
    try {
      const aperto = await apriDocumentoDopoAttesa(() => getHrFileUrl(d.file_path!), d.file_name ?? undefined);
      if (!aperto) toast.error(t("File non disponibile. Riprova."));
    } finally { setDocumentoInApertura(null); }
  };

  return (
    <div className="space-y-3">
      <QualificheAddetto key={companyId+profiloId} companyId={companyId} tipo="hr" personaId={profiloId} />
      {/* Mobile: niente titolo (lo dice già la scheda), il bottone riempie la riga. */}
      <div className="flex items-center justify-between">
        <div><h3 className="text-sm font-semibold text-foreground">{t("Documenti e scadenze")}</h3><p className="mt-1 text-xs text-muted-foreground">Originali conservati, anche dopo una sostituzione.</p></div>
        <Button type="button" disabled={!canEdit || isError} size="sm" variant="outline" onClick={openNew} className="max-sm:flex-1"><Plus className="h-4 w-4 mr-1" />{t("Aggiungi")}</Button>
      </div>

      <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={archiviati} onChange={e=>setArchiviati(e.target.checked)}/>Mostra anche gli archiviati</label>
      {isLoading ? (
        <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : isError ? <HrQueryError label={t("Documenti della persona non disponibili")} onRetry={refetch} /> : docs.length === 0 ? (
        <div className="text-center py-8 text-sm text-muted-foreground max-sm:py-2 max-sm:text-xs">
          <FileText className="h-8 w-8 mx-auto mb-2 opacity-40 max-sm:hidden" />
          <span className="max-sm:hidden">{t("Nessun documento. Carica contratto, visita medica, corsi sicurezza…")}</span>
          <span className="sm:hidden">{t("Nessun documento")}</span>
        </div>
      ) : (
        // Mobile: righe da ~52px (documento, scadenza, stato a destra); si tocca
        // la riga per modificarlo; il file si apre anche in sola lettura, senza entrare in modifica.
        <div className="space-y-2 max-sm:space-y-0 max-sm:divide-y max-sm:divide-border max-sm:overflow-hidden max-sm:rounded-lg max-sm:border">
          {inFila.map((d) => {
            const { stato, sostituitoDa, forseDa } = stati.get(d.id)!;
            const sb = sostituitoDa ? STATO_BADGE.sostituito : statoDocumentoPersonale(d) ?? STATO_BADGE[stato];
            const rinnovo = sostituitoDa ?? forseDa;
            return (
              <div
                key={d.id}
                className="flex items-start gap-2 rounded-lg border p-3 max-sm:items-center max-sm:rounded-none max-sm:border-0 max-sm:px-3 max-sm:py-2.5 max-sm:active:bg-muted"
                onClick={isMobile && canEdit ? () => openEdit(d) : undefined}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap max-sm:flex-nowrap">
                    {d.archiviato&&<Badge variant="outline">Archiviato</Badge>}
                    <span className="font-medium text-sm max-sm:truncate max-sm:text-[13px] max-sm:font-semibold max-sm:leading-tight">
                      {t(categoriaLabel(d.categoria))}
                      {d.titolo && <span className="font-normal text-muted-foreground sm:hidden"> · {d.titolo}</span>}
                    </span>
                    {d.titolo && <span className="text-xs text-muted-foreground max-sm:hidden">· {d.titolo}</span>}
                    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${sb.cls} max-sm:hidden`}>{t(sb.label)}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 max-sm:mt-0.5 max-sm:truncate max-sm:text-[11px] max-sm:leading-tight">
                    {d.data_scadenza ? <>{t("Scadenza")} <b>{formatDateShort(d.data_scadenza)}</b></> : t("Scadenza non indicata")}
                    <span className="max-sm:hidden">
                      {d.data_rilascio && <>{" "}{t("· rilascio {data_rilascio}", { data_rilascio: formatDateShort(d.data_rilascio) })}</>}
                      {d.ente && <> · {d.ente}</>}
                    </span>
                  </div>
                  {rinnovo && <RinnovoDocumento rinnovo={rinnovo} certo={!!sostituitoDa} />}
                  {!!d.versioni?.length&&d.versioni.length>1&&<details className="mt-2 text-xs text-muted-foreground" onClick={e=>e.stopPropagation()}><summary className="cursor-pointer">Versioni precedenti ({d.versioni.length-1})</summary><ul className="mt-1 space-y-1">{d.versioni.slice(0,-1).reverse().map((v,i)=><li key={i}><button type="button" className="text-primary underline" disabled={!v.file_path} onClick={()=>void download({...d,file_path:v.file_path,file_name:v.file_name})}>{v.file_name??'Documento senza allegato'}</button> · {v.updated_at?formatDateShort(v.updated_at):"—"}</li>)}</ul></details>}
                </div>
                {/* Stato a parole (solo il colore del testo del badge); «Senza scadenza» lo dice già la riga sotto. */}
                {(stato !== "senza_scadenza" || !!statoDocumentoPersonale(d)) && (
                  <span className={`shrink-0 text-[11px] font-medium sm:hidden ${sb.cls.split(" ").filter((c) => c.startsWith("text-")).join(" ")}`}>{t(sb.label)}</span>
                )}
                <div className="flex items-center gap-1 shrink-0">
                  {d.file_path && (
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8 max-sm:h-11 max-sm:w-11" disabled={documentoInApertura !== null}
                      onClick={(event) => { event.stopPropagation(); void download(d); }} title={t("Apri documento")}
                      aria-label={t("Apri {nome}", { nome: d.file_name || d.titolo || t(categoriaLabel(d.categoria)) })}>
                      {documentoInApertura === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    </Button>
                  )}
                  <Button type="button" disabled={!canEdit} size="icon" variant="ghost" className="h-8 w-8 max-sm:hidden" onClick={() => openEdit(d)} title={t("Modifica")} aria-label={t("Modifica")}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  {d.archiviato?<Button type="button" size="sm" variant="outline" disabled={!canEdit||upsert.isPending} onClick={()=>void upsert.mutateAsync({...d,archiviato:false}).then(()=>toast.success("Documento ripristinato")).catch(():void=>{})}>Ripristina</Button>:<AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" disabled={!canEdit} size="icon" variant="ghost" className="h-8 w-8 text-destructive max-sm:hidden" title={t("Archivia")} aria-label={t("Archivia")}>
                        <Archive className="h-4 w-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t("Archiviare il documento?")}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t("{documento}. Originale e versioni restano conservati e puoi ripristinarlo.", { documento: `${t(categoriaLabel(d.categoria))}${d.titolo ? ` · ${d.titolo}` : ""}` })}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => del.mutate(d)}>{t("Archivia")}</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={open && canEdit} onOpenChange={value=>{if(!uploading)setOpen(value);}}>
        {/* Mobile: categoria, titolo, date e file; ente, preavviso (resta quello
            della categoria) e note si compilano al computer. */}
        <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl">
          <DialogHeader><DialogTitle>{form.id ? t("Modifica documento") : t("Nuovo documento")}</DialogTitle></DialogHeader>
          <fieldset disabled={uploading||upsert.isPending} className="space-y-3">
            <div>
              <Label htmlFor="hr-doc-categoria">{t("Categoria")}</Label>
              <UniformSelect id="hr-doc-categoria" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.categoria ?? "contratto"} onChange={(e) => onCategoria(e.target.value)}>
                {CATEGORIA_DOC.map((c) => <option key={c.value} value={c.value}>{t(c.label)}</option>)}
              </UniformSelect>
            </div>
            {(form.categoria==='idoneita'||form.categoria==='visita_medica')&&<p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">{form.categoria==='idoneita'?'Carica il solo giudizio di idoneità alla mansione, senza diagnosi o cartelle cliniche.':'Usa questa voce per la convocazione alla visita. Il giudizio del medico va nella categoria Idoneità.'}</p>}
            <div>
              <Label htmlFor="hr-doc-titolo">{t("Titolo / descrizione")}</Label>
              <Input id="hr-doc-titolo" value={form.titolo ?? ""} onChange={(e) => set("titolo", e.target.value)} placeholder={t("es. Corso primo soccorso")} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="hr-doc-rilascio">{t("Data rilascio")}</Label>
                <Input id="hr-doc-rilascio" type="date" value={form.data_rilascio ?? ""} onInput={(e)=>set("data_rilascio",e.currentTarget.value)} onChange={(e) => set("data_rilascio", e.target.value)} />
              </div>
              <div>
                <Label htmlFor="hr-doc-scadenza">{t("Data scadenza")}</Label>
                <Input id="hr-doc-scadenza" type="date" value={form.data_scadenza ?? ""} onInput={(e)=>{const value=e.currentTarget.value;setForm(f=>({...f,data_scadenza:value||null,scadenza_tipo:value?"data":"da_verificare"}));}} onChange={(e) => setForm(f=>({...f,data_scadenza:e.target.value||null,scadenza_tipo:e.target.value?"data":"da_verificare"}))} />
              </div>
              <div>
                <Label htmlFor="hr-doc-ente">{t("Ente / rilasciato da")}</Label>
                <Input id="hr-doc-ente" value={form.ente ?? ""} onChange={(e) => set("ente", e.target.value)} />
              </div>
              <div>
                <Label htmlFor="hr-doc-alert">{t("Avvisa giorni prima")}</Label>
                <Input id="hr-doc-alert" type="number" min={0} value={form.alert_giorni_prima ?? 30}
                  onChange={(e) => set("alert_giorni_prima", Number(e.target.value))} />
              </div>
            </div>
            <div>
              <Label htmlFor="hr-doc-file">{t("File")} {form.file_name && <span className="text-xs text-muted-foreground">{t("(attuale: {file_name})", { file_name: String(form.file_name ?? "") })}</span>}</Label>
              <div className="flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-muted-foreground shrink-0" />
                <Input id="hr-doc-file" aria-label="Scegli documenti" type="file" multiple accept={ACCEPT_DOCUMENTO_PERSONALE+",.doc,.docx,.xls,.xlsx"} onChange={(e) => {const selected=Array.from(e.target.files??[]);selected.forEach((f,i)=>fileIds.current.set(f,i===0&&form.id?form.id:crypto.randomUUID()));setFiles(selected);}} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t("PDF, foto, Word o Excel: massimo 15 MB per file. Puoi scegliere più documenti.")}</p>
            </div>
            {files.length>0&&<ul className="rounded-lg bg-muted/40 p-3 text-xs">{files.map((f,i)=><li key={i}>{f.name} · {(f.size/1024).toFixed(0)} KB</li>)}</ul>}
            <div><Label htmlFor="doc-scadenza-tipo">Scadenza</Label><UniformSelect id="doc-scadenza-tipo" value={form.scadenza_tipo??(form.data_scadenza?'data':'da_verificare')} onChange={e=>{set('scadenza_tipo',e.target.value as NonNullable<HrDocumento['scadenza_tipo']>);if(e.target.value!=='data')set('data_scadenza',null);}}><option value="da_verificare">Da verificare</option><option value="data">Data indicata</option><option value="non_prevista">Non prevista (motiva nelle note)</option></UniformSelect></div>
            <div>
              <Label htmlFor="hr-doc-note">{t("Note")}</Label>
              <Textarea id="hr-doc-note" rows={2} value={form.note ?? ""} onChange={(e) => set("note", e.target.value)} />
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} className="max-sm:hidden">{t("Annulla")}</Button>
            <Button type="button" onClick={save} disabled={!canEdit || uploading || upsert.isPending || (form.scadenza_tipo==='non_prevista'&&!form.note?.trim())}>
              {(uploading || upsert.isPending) && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}{t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
