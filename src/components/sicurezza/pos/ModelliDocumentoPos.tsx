import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileDown, FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useDocumentoTemplates } from "@/hooks/useDocumentoTemplates";
import { useDocumentoTemplateFile } from "@/hooks/useDocumentoTemplateFile";
import { usePosTemplateDocumento } from "@/hooks/usePosTemplateDocumento";
import { TemplatePdfPositions } from "@/components/documenti/TemplatePdfPositions";
import { compilaModelloPos, leggiSegnapostiPos, preparaCampiModelloPos } from "@/lib/sicurezza/posTemplateCompilazione";
import { variabiliTemplatePos } from "@/lib/sicurezza/posTemplateVariabili";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { slugCampo } from "@/lib/documenti/templateCompilazione";
import type { BozzaWordPos } from "@/lib/sicurezza/posDocx";
import type { DocumentoTemplate } from "@/types/fea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ModelliDocumentoPosProps {
  companyId: string;
  posId: string;
  dati: BozzaWordPos;
  puoScrivere: boolean;
}
const messaggio = (e: unknown) => e instanceof Error ? e.message : "Operazione sul modello non riuscita. Riprova.";

/** No template query or file download until explicitly opened by an authorized user. */
export function ModelliDocumentoPos(props: ModelliDocumentoPosProps) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permessi = usePermissions();
  const [aperto, setAperto] = useState(false);
  const puoLeggere = companyId === props.companyId && !!props.posId && (permessi.isAdmin || permessi.canViewSicurezzaCantiere);
  const scrittura = puoLeggere && props.puoScrivere && !permessi.solaLettura;
  const contesto = `${companyId}:${props.posId}:${puoLeggere}:${scrittura}`;
  const corrente = useRef(contesto);
  useLayoutEffect(() => { corrente.current = contesto; }, [contesto]);
  const montato = useRef(true);
  useEffect(() => { montato.current = true; return () => { montato.current = false; }; }, []);
  const autorizza = (scrive = false) => {
    if (!montato.current || corrente.current !== contesto || !puoLeggere || scrive && !scrittura) throw new Error("Azienda, documento o permessi sono cambiati. Riapri il modello nel contesto corretto.");
  };
  if (!puoLeggere) return null;
  return <Dialog open={aperto} onOpenChange={setAperto}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline"><FileUp className="mr-1 size-4" aria-hidden="true" />{t("Usa modello aziendale")}</Button></DialogTrigger>
    {aperto && <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("Modello aziendale POS")}</DialogTitle>
        <DialogDescription>{t("Compila il modello del consulente con i dati della bozza, senza AI. La copia resta da verificare e non sostituisce il POS emesso.")}</DialogDescription>
      </DialogHeader>
      <SceltaModello key={contesto} {...props} scrittura={scrittura} autorizza={autorizza} />
    </DialogContent>}
  </Dialog>;
}

function SceltaModello({ companyId, posId, dati, scrittura, autorizza }: ModelliDocumentoPosProps & { scrittura: boolean; autorizza: (scrittura?: boolean) => void }) {
  const t = useT();
  const elenco = useDocumentoTemplates();
  const gestione = usePosTemplateDocumento(companyId, null, autorizza);
  const [id, setId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [nome, setNome] = useState("");
  const [vuoto, setVuoto] = useState(false);
  const [errore, setErrore] = useState("");
  const modelli = elenco.templates.filter(m => m.company_id === companyId && m.tipo_doc === "pos" && m.attivo);
  const selezionato = modelli.find(m => m.id === id);
  async function carica() {
    if (!file || !nome.trim() || !vuoto) return;
    setErrore("");
    try {
      autorizza(true);
      const modelloId = await gestione.carica(file, nome);
      autorizza(true); setId(modelloId); setFile(null); setNome(""); setVuoto(false);
      await elenco.refetch();
    } catch (e) { try { autorizza(); setErrore(messaggio(e)); } catch { /* old context */ } }
  }
  return <div className="space-y-5">
    {elenco.isLoading ? <p role="status">{t("Caricamento modelli…")}</p> : elenco.error ? <p role="alert">{t("Non riesco a caricare i modelli.")} <button type="button" className="underline" onClick={() => void elenco.refetch()}>{t("Riprova")}</button></p> : <>
      <Label htmlFor="pos-modello-scelta">{t("Modello da compilare")}</Label>
      <UniformSelect id="pos-modello-scelta" className="w-full rounded-md border p-2" value={id} onChange={e => setId(e.target.value)}>
        <option value="">{t("Scegli un modello POS")}</option>
        {modelli.map(m => <option key={m.id} value={m.id}>{m.nome} · {m.file_type.toUpperCase()}</option>)}
      </UniformSelect>
      {!modelli.length && <p className="text-sm text-muted-foreground">{t("Non ci sono ancora modelli POS aziendali.")}</p>}
    </>}
    {scrittura && <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("Carica un modello del consulente")}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">{t("DOCX con segnaposti {{nome_campo}}, oppure PDF da mappare visivamente. Fino a 10 MB. L’originale resta nell’archivio privato dell’azienda.")}</p>
        <Label htmlFor="pos-modello-file">{t("File del modello")}</Label>
        <Input id="pos-modello-file" type="file" accept=".pdf,.docx" disabled={gestione.busy} onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); setNome(f?.name.replace(/\.(pdf|docx)$/i, "") ?? ""); setVuoto(false); }} />
        <Label htmlFor="pos-modello-nome">{t("Nome del modello")}</Label><Input id="pos-modello-nome" value={nome} disabled={gestione.busy} onChange={e => setNome(e.target.value)} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={vuoto} disabled={gestione.busy} onChange={e => setVuoto(e.target.checked)} />{t("Il file è un modello da compilare, privo di firme e approvazioni.")}</label>
        <Button type="button" variant="outline" disabled={!file || !nome.trim() || !vuoto || gestione.busy} onClick={() => void carica()}>{gestione.busy && <Loader2 className="mr-1 size-4 animate-spin" />}{t("Salva modello aziendale")}</Button>
        {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      </div>
    </details>}
    {selezionato && <CompilaModello key={`${companyId}:${posId}:${selezionato.id}:${selezionato.file_url}:${scrittura}`} template={selezionato} companyId={companyId} dati={dati} scrittura={scrittura} autorizza={autorizza} />}
  </div>;
}

function CompilaModello({ template, companyId, dati, scrittura, autorizza }: {
  template: DocumentoTemplate; companyId: string; dati: BozzaWordPos; scrittura: boolean; autorizza: (scrittura?: boolean) => void;
}) {
  const t = useT();
  const file = useDocumentoTemplateFile(template);
  const gestione = usePosTemplateDocumento(companyId, template.id, autorizza);
  const fields = gestione.fields.filter(f => f.company_id === companyId && f.template_id === template.id);
  const [lettura, setLettura] = useState<{ fonte: Uint8Array; nomi: string[] | null; errore: string } | null>(null);
  const letturaCorrente = lettura && lettura.fonte === file.data ? lettura : null;
  const segnaposti = letturaCorrente?.nomi ?? null;
  const letturaErrore = letturaCorrente?.errore ?? "";
  const [mappe, setMappe] = useState<Record<string, string>>({});
  const [manuali, setManuali] = useState<Record<string, string>>({});
  const [campoNome, setCampoNome] = useState("");
  const [errore, setErrore] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const [esito, setEsito] = useState("");
  const lock = useRef(false);
  const snapshot = JSON.stringify([dati, template.id, template.file_url, template.updated_at, fields, manuali]);
  const corrente = useRef(snapshot);
  useLayoutEffect(() => { corrente.current = snapshot; }, [snapshot]);
  const montato = useRef(true);
  useEffect(() => { montato.current = true; return () => { montato.current = false; }; }, []);
  const variabili = variabiliTemplatePos(dati);
  useEffect(() => {
    if (template.file_type !== "docx" || !file.data) return;
    let valido = true;
    const fonte = file.data;
    void leggiSegnapostiPos(fonte).then(nomi => { if (valido) setLettura({ fonte, nomi, errore: "" }); }).catch(e => { if (valido) setLettura({ fonte, nomi: null, errore: messaggio(e) }); });
    return () => { valido = false; };
  }, [file.data, template.file_type]);
  const nomi = template.file_type === "docx" ? segnaposti ?? [] : fields.map(f => f.nome);
  const mappa = (nome: string) => {
    if (Object.hasOwn(mappe, nome)) return mappe[nome];
    const campo = fields.find(f => f.nome === nome);
    return campo ? campo.fonte_pos ?? "" : variabili.some(v => v.id === nome) ? nome : "";
  };
  const campiAttivi = template.file_type === "docx" ? fields.filter(f => nomi.includes(f.nome)) : fields;
  const daSalvare = nomi.some(nome => { const campo = fields.find(f => f.nome === nome); return !campo || (campo.fonte_pos ?? "") !== mappa(nome); });
  const indisponibile = gestione.isLoading || !!gestione.error || file.isLoading || !!file.error || !!letturaErrore || template.file_type === "docx" && segnaposti === null;
  let mancanti = 0;
  try { mancanti = preparaCampiModelloPos(campiAttivi, dati, manuali).filter(c => c.mancante).length; } catch { /* actionable message at export */ }

  async function operazione(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setInCorso(true); setErrore(""); setEsito("");
    try { autorizza(); await fn(); }
    catch (e) { if (montato.current) { try { autorizza(); setErrore(messaggio(e)); } catch { /* old context */ } } }
    finally { lock.current = false; if (montato.current) setInCorso(false); }
  }
  const configura = () => operazione(async () => {
    autorizza(true);
    await gestione.salvaCampi(nomi.map(nome => ({ nome, etichetta: fields.find(f => f.nome === nome)?.etichetta ?? nome.replaceAll("_", " "), fonte_pos: mappa(nome) || null })));
    autorizza(true); setEsito("Associazioni salvate per i prossimi POS.");
  });
  const scarica = () => operazione(async () => {
    if (!file.data || indisponibile || daSalvare) throw new Error("Completa e salva la mappatura del modello prima di scaricare.");
    const atteso = snapshot;
    const risultato = await compilaModelloPos({ template, fields: campiAttivi, companyId, bytes: file.data, dati: structuredClone(dati), manuali });
    autorizza();
    if (!montato.current || corrente.current !== atteso) throw new Error("La bozza è cambiata durante la preparazione. Scarica nuovamente la copia aggiornata.");
    const salvato = await salvaDocumento(new Blob([risultato.bytes as Uint8Array<ArrayBuffer>], { type: risultato.mime }), risultato.nome);
    if (montato.current && salvato) setEsito("Copia di lavoro scaricata. Il POS nel gestionale e gli originali emessi non sono stati modificati.");
  });
  return <section className="space-y-4 rounded-lg border p-4">
    <div><h3 className="font-medium">{t("Associa i campi al POS")}</h3><p className="text-xs text-muted-foreground">{t("Scegli una voce della bozza oppure compila il valore solo per questa copia. I dati mancanti restano indicati nel documento.")}</p></div>
    {(file.error || gestione.error || letturaErrore) && <p role="alert" className="text-sm text-destructive">{letturaErrore || t("File o campi non disponibili.")} <button type="button" className="underline" onClick={() => { void file.refetch(); void gestione.refetch(); }}>{t("Riprova")}</button></p>}
    {indisponibile && !letturaErrore && !file.error && !gestione.error && <p role="status">{t("Lettura del modello…")}</p>}
    <div className="space-y-3">
      {nomi.map(nome => {
        const campo = fields.find(f => f.nome === nome);
        const fonte = variabili.find(v => v.id === mappa(nome));
        return <div key={nome} className="grid gap-2 rounded-md bg-muted/30 p-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor={`pos-fonte-${nome}`}>{campo?.etichetta ?? nome.replaceAll("_", " ")}</Label><p className="text-xs text-muted-foreground">{`{{${nome}}}`}</p>
            <UniformSelect id={`pos-fonte-${nome}`} className="w-full rounded-md border bg-background p-2 text-sm" value={mappa(nome)} disabled={!scrittura || inCorso} onChange={e => setMappe(v => ({ ...v, [nome]: e.target.value }))}>
              <option value="">{t("Inserimento manuale")}</option>
              {variabili.map(v => <option key={v.id} value={v.id}>{t(v.etichetta)}</option>)}
            </UniformSelect>
          </div>
          <div className="min-w-0 text-sm">{mappa(nome) ? <><p className="text-xs text-muted-foreground">{t("Dalla bozza POS")}</p><p className="max-h-28 overflow-auto whitespace-pre-wrap break-words">{fonte?.valore || t("Dato mancante: da completare")}</p></> : <><Label htmlFor={`pos-manuale-${nome}`}>{t("Valore per questa copia")}</Label><Textarea id={`pos-manuale-${nome}`} rows={2} maxLength={15000} value={manuali[nome] ?? ""} disabled={inCorso} onChange={e => setManuali(v => ({ ...v, [nome]: e.target.value }))} /></>}</div>
        </div>;
      })}
    </div>
    {scrittura && template.file_type === "pdf" && <div className="flex flex-wrap items-end gap-2"><div className="flex-1"><Label htmlFor="pos-campo-pdf">{t("Nuovo campo PDF")}</Label><Input id="pos-campo-pdf" value={campoNome} onChange={e => setCampoNome(e.target.value)} disabled={inCorso} /></div><Button type="button" variant="outline" disabled={!slugCampo(campoNome) || inCorso || fields.some(f => f.nome === slugCampo(campoNome))} onClick={() => void operazione(async () => { await gestione.salvaCampi([{ nome: slugCampo(campoNome), etichetta: campoNome, fonte_pos: null }]); autorizza(true); setCampoNome(""); })}>{t("Aggiungi campo")}</Button></div>}
    {scrittura && daSalvare && <Button type="button" variant="outline" disabled={inCorso || indisponibile} onClick={() => void configura()}>{t("Salva associazioni del modello")}</Button>}
    {scrittura && template.file_type === "pdf" && fields.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">{t("Posiziona i campi sul PDF")}</summary><TemplatePdfPositions template={template} fields={fields} busy={gestione.busy || inCorso} onPosition={(id, posizioni) => { void operazione(async () => { await gestione.salvaPosizioni(id, posizioni); }); }} /></details>}
    {fields.length > 0 && <p className="text-xs text-muted-foreground">{t("{n} campi da completare nella copia di lavoro.", { n: mancanti })}</p>}
    <Button type="button" disabled={inCorso || indisponibile || daSalvare || !campiAttivi.length} onClick={() => void scarica()}>{inCorso ? <Loader2 className="mr-1 size-4 animate-spin" /> : <FileDown className="mr-1 size-4" />}{t("Scarica copia da modello")}</Button>
    {errore && <p role="alert" className="whitespace-pre-wrap text-sm text-destructive">{errore}</p>}
    {esito && <p role="status" className="text-sm">{t(esito)}</p>}
  </section>;
}
