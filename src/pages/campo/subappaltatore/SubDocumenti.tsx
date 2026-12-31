import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { IconaFile } from "@/components/shared/caricamento/FileCaricamento";
import { SuggerimentoDocumento } from "@/components/subappaltatori/SuggerimentoDocumento";
import { ScambiDitta } from "@/components/subappaltatori/ScambiDitta";
import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Documenti subappaltatore — caricamento e gestione documenti propri.
 *
 * Dal 26/11/2026 (piano campo completo, fase 0.2) i documenti vanno nel fascicolo della ditta
 * (`subappaltatori_documenti`, bucket `subappaltatori-documenti`, percorso «azienda/ditta/file»): lo stesso
 * che l'ufficio vede nella scheda della ditta e in Sicurezza, con gli avvisi di scadenza. Prima finivano in
 * `documenti_dipendenti`, che l'ufficio non guarda. Un documento nuovo dello stesso tipo supera il vecchio.
 */
import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO, differenceInCalendarDays } from "date-fns";
import {
  FileText, Upload, AlertTriangle, CheckCircle,
  Clock, Loader2, Trash2, Download, X, RefreshCcw,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { apriDocumentoDopoAttesa } from "@/lib/campo/apriDocumento";
import { ACCEPT_DOCUMENTO_PERSONALE, preparaFilePersonale } from "@/lib/documenti/filePersonale";
import { senzaRete } from "@/lib/campo/timbra";
import { toast } from "sonner";
import { PosDellaDitta } from "./PosDellaDitta";
import { inviaDocumentoDitta, statoDocumentiDitta } from "@/lib/campo/documentiDitta";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TIPI_DOCUMENTO = [
  { value: "durc", label: "DURC" },
  { value: "visura", label: "Visura camerale" },
  { value: "patente_crediti", label: "Patente a crediti" },
  { value: "polizza_rc", label: "Polizza RC" },
  { value: "pos", label: "POS" },
  { value: "soa", label: "Attestazione SOA" },
  { value: "formazione_operai", label: "Formazione degli operai" },
  { value: "cassa_edile", label: "Cassa Edile" },
  { value: "documento_identita", label: "Documento d'identità" },
  { value: "altro", label: "Altro" },
];

const PRIVATE_DOC_BUCKET = "subappaltatori-documenti";

/** Riga del fascicolo come la mostra la pagina. */
interface DocumentoDitta { id: string; tipo: string; nome_file: string; url: string | null; data_scadenza: string | null; mio: boolean }

/** Il nome del file dal percorso «azienda/ditta/1732612345-nome.pdf». */
function nomeDaPercorso(percorso: string | null): string {
  const ultimo = (percorso ?? "").split("/").pop() ?? "";
  return ultimo.replace(/^\d+-/, "") || ultimo;
}
const SUB_DOCUMENTI_TIMEOUT_MS = 8000;

function isStoragePath(value: string | null | undefined) {
  return !!value && !/^https?:\/\//i.test(value);
}

async function withTimeout<T>(promise: PromiseLike<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export default function SubDocumenti() {
  const tr = useT();
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const companyId = (profile as any)?.company_id ?? null;
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [tipoDoc, setTipoDoc] = useState("durc");
  const [nomeFile, setNomeFile] = useState("");
  const [dataScadenza, setDataScadenza] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const today = new Date();

  // La mia ditta: la riga di `subappaltatori` collegata al mio accesso.
  const ditta = useQuery({
    queryKey: ["sub-mia-ditta", companyId, user?.id],
    enabled: !!user?.id && !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("subappaltatori").select("id")
        .eq("user_id", user!.id).eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return (data as { id: string } | null)?.id ?? null;
    },
  });
  const dittaId = ditta.data ?? null;

  const { data: documenti = [], isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["sub-documenti", companyId, dittaId],
    queryFn: async (): Promise<DocumentoDitta[]> => {
      if (!companyId || !dittaId) return [];
      const { data, error } = await withTimeout(
        supabase
          .from("subappaltatori_documenti")
          .select("id, tipo, scadenza, storage_path, uploaded_by, created_at")
          .eq("company_id", companyId)
          .eq("subappaltatore_id", dittaId)
          .in("status", ["active", "expired"])
          .order("created_at", { ascending: false }),
        SUB_DOCUMENTI_TIMEOUT_MS,
        "Caricamento documenti troppo lento",
      );
      if (error) throw error;
      return (data ?? []).map(d => ({
        id: d.id, tipo: d.tipo, nome_file: nomeDaPercorso(d.storage_path), url: d.storage_path,
        data_scadenza: d.scadenza, mio: d.uploaded_by === user!.id,
      }));
    },
    enabled: !!user?.id && !!companyId && !!dittaId,
    retry: false,
  });

  const getScadenzaStatus = (dataScad: string | null) => {
    if (!dataScad) return "nessuna";
    const d = parseISO(dataScad);
    const diff = differenceInCalendarDays(d, today);
    if (diff < 0) return "scaduto";
    if (diff <= 30) return "in_scadenza";
    return "valido";
  };

  const invio = useRef<{
    file: File; chiave: string; id: string; path: string; avviato: boolean; caricato: boolean;
  } | null>(null);
  const uploadMutation = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (senzaRete()) throw new Error(tr("Sei senza rete: riprova appena torna il campo."));
      if (!companyId) throw new Error(tr("Azienda non disponibile, ricarica la pagina"));
      if (!dittaId) throw new Error(tr("La tua ditta non è ancora collegata: chiedi all'ufficio."));
      if (!selectedFile) throw new Error(tr("Seleziona un file"));
      const file = preparaFilePersonale(selectedFile, true);

      setUploading(true);
      const nome = (nomeFile.trim() || selectedFile.name).replace(/[^\w.-]+/g, "_").slice(0, 120);
      const ext = file.name.split(".").pop() ?? "pdf";
      const conEstensione = nome.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? nome : `${nome}.${ext}`;
      const chiave = JSON.stringify([companyId, dittaId, user!.id, conEstensione, tipoDoc, dataScadenza]);
      if (invio.current?.file !== selectedFile || invio.current.chiave !== chiave) {
        const id = crypto.randomUUID();
        const prefisso = BigInt("0x" + id.replaceAll("-", "")).toString();
        invio.current = { file: selectedFile, chiave, id, path: [companyId, dittaId, prefisso + "-" + conEstensione].join("/"), avviato: false, caricato: false };
      }
      const { id, path } = invio.current;
      await inviaDocumentoDitta(invio.current, {
        registrato: async () => {
          const { data, error } = await supabase.from("subappaltatori_documenti").select("id")
            .eq("company_id", companyId).eq("subappaltatore_id", dittaId)
            .eq("id", id).eq("storage_path", path).maybeSingle();
          if (error) throw error;
          return !!data;
        },
        carica: async () => {
          const { error } = await supabase.storage.from(PRIVATE_DOC_BUCKET).upload(path, file, { contentType: file.type });
          if (error) throw error;
        },
        registra: async () => {
          const { error } = await supabase.from("subappaltatori_documenti").insert({
            id, company_id: companyId, subappaltatore_id: dittaId, tipo: tipoDoc,
            storage_path: path, scadenza: dataScadenza || null, uploaded_by: user!.id,
          });
          if (error) throw error;
        },
      });
    },
    onSuccess: () => {
      invio.current = null;
      toast.success(tr("Documento caricato"));
      setShowForm(false);
      setSelectedFile(null);
      setNomeFile("");
      setDataScadenza("");
      setTipoDoc("durc");
      qc.invalidateQueries({ queryKey: ["sub-documenti", companyId, dittaId] });
    },
    onError: (err: any) => toast.error(err.message ?? tr("Errore nel caricamento")),
    onSettled: () => setUploading(false),
  });

  const deleteMutation = useMutation({
    mutationFn: async (doc: DocumentoDitta) => {
      const { data, error } = await supabase
        .from("subappaltatori_documenti")
        .delete()
        .eq("id", doc.id)
        .eq("uploaded_by", user!.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("non rimosso");
      if (doc.url && isStoragePath(doc.url)) await supabase.storage.from(PRIVATE_DOC_BUCKET).remove([doc.url]);
    },
    onSuccess: () => {
      toast.success(tr("Documento rimosso"));
      qc.invalidateQueries({ queryKey: ["sub-documenti"] });
    },
    onError: () => toast.error(tr("Errore nella rimozione")),
  });

  const [cercaDoc,setCercaDoc]=useState("");
  const [urgenti,setUrgenti]=useState(false);
  const mostrati=documenti.filter(doc=>{
    const tipo=TIPI_DOCUMENTO.find(t=>t.value===doc.tipo)?.label;
    return (!urgenti||["scaduto","in_scadenza"].includes(getScadenzaStatus(doc.data_scadenza)))
      && [doc.nome_file,tipo?tr(tipo):doc.tipo].join(" ").toLowerCase().includes(cercaDoc.trim().toLowerCase());
  });
  const scadutiCount = documenti.filter((d: any) => getScadenzaStatus(d.data_scadenza) === "scaduto").length;
  const inScadenzaCount = documenti.filter((d: any) => getScadenzaStatus(d.data_scadenza) === "in_scadenza").length;

  const openDocumento = async (url: string) => {
    // Il link a scadenza arriva dopo un'attesa: la scheda va aperta prima (sul telefono, dopo l'attesa, la blocca).
    const aperto = await apriDocumentoDopoAttesa(async () => {
      if (!isStoragePath(url)) return url;
      const { data, error } = await supabase.storage.from(PRIVATE_DOC_BUCKET).createSignedUrl(url, 60 * 5);
      return error ? null : data?.signedUrl;
    });
    if (!aperto) toast.error(tr("Impossibile aprire il documento"));
  };

  // Niente h-full + scroll interno: il <main> della shell è l'unico scroller
  // mobile (il suo pb-28 dà già aria sopra la bottom nav).
  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="bg-muted border-b border-border px-4 py-3 flex items-center justify-between">
        <p className="font-bold text-foreground">{tr("I miei documenti")}</p>
        <button
          disabled={!dittaId||ditta.isError} onClick={() => setShowForm(true)}
          className="flex items-center gap-1.5 bg-primary text-primary-foreground font-semibold px-3 py-1.5 rounded-xl text-sm"
        >
          <Upload className="w-4 h-4" />
          {tr("Carica")}
        </button>
      </div>

      <div className="px-4 py-4 space-y-4">
        {dittaId&&!ditta.isError&&<ScambiDitta key={dittaId} ambito="app" id={dittaId} files={documenti} carica={()=>setShowForm(true)}/>}
        {/* Cosa manca per entrare in cantiere (piano campo completo 3.1). */}
        {dittaId&&!ditta.isError&&!isLoading && !isError && (() => {
          const stati = statoDocumentiDitta(documenti, format(today, "yyyy-MM-dd"));
          const daFare = stati.filter(d => d.stato !== "ok");
          return (
            <section aria-label={tr("Per entrare in cantiere")} className={cn("rounded-2xl border p-3", daFare.length ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50")}>
              <p className="text-sm font-semibold">{daFare.length ? tr("Documenti da controllare") : tr("Documenti presenti. La verifica spetta all’ufficio.")}</p>
              {daFare.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-sm">
                  {daFare.map(d => (
                    <li key={d.tipo} className="flex items-center justify-between gap-2">
                      <button type="button" className="min-h-11 text-start font-semibold underline" disabled={uploading||uploadMutation.isPending} onClick={()=>{
                        if(selectedFile&&!window.confirm(tr("Sostituire il file selezionato?")))return;
                        setSelectedFile(null);setNomeFile("");setDataScadenza("");setTipoDoc(d.tipo);setShowForm(true);
                      }}>{tr(d.label)} · {tr("Carica")}</button>
                      <span className={cn("text-xs font-semibold", d.stato === "in_scadenza" ? "text-amber-800" : "text-red-700")}>
                        {d.stato==="senza_data"?tr("scadenza mancante"):d.stato === "manca" ? tr("da caricare") : d.stato === "scaduto" ? tr("scaduto") : tr("scade presto")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })()}
        {companyId && user?.id && <PosDellaDitta companyId={companyId} userId={user.id} />}
        {/* Alert scadenze */}
        {scadutiCount > 0 && (
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-500/30 rounded-xl">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <p className="text-xs text-red-600">
              {tr(scadutiCount > 1 ? "{n} documenti scaduti" : "{n} documento scaduto", { n: scadutiCount })}
            </p>
          </div>
        )}
        {inScadenzaCount > 0 && (
          <div className="flex items-center gap-2 p-3 bg-primary/10 border border-primary/20 rounded-xl">
            <Clock className="w-4 h-4 text-primary shrink-0" />
            <p className="text-xs text-primary">
              {tr(inScadenzaCount > 1 ? "{n} documenti in scadenza entro 30 giorni" : "{n} documento in scadenza entro 30 giorni", { n: inScadenzaCount })}
            </p>
          </div>
        )}

        {ditta.isError?<p role="alert">{tr("Impossibile identificare la ditta. Contatta l’ufficio o riprova.")} <button type="button" onClick={()=>void ditta.refetch()}>{tr("Riprova")}</button></p>:ditta.isLoading?<p role="status">{tr("Carico…")}</p>:!dittaId?<p>{tr("La tua ditta non è ancora collegata: chiedi all'ufficio.")}</p>:isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{tr("Documenti non caricati")}</p>
                <p className="mt-1 text-xs leading-relaxed">
                  {(error as Error)?.message === "Caricamento documenti troppo lento" ? tr("Caricamento documenti troppo lento")
                    : (error as Error)?.message || tr("La richiesta non ha risposto in tempo.")} {tr("Riprova quando la rete e' stabile.")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-background px-3 text-xs font-bold text-amber-900 shadow-sm disabled:opacity-60"
            >
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
              {tr("Riprova")}
            </button>
          </div>
        ) : documenti.length === 0 ? (
          <div className="flex flex-col items-center py-16 gap-3 text-center">
            <FileText className="w-10 h-10 text-muted-foreground" />
            <p className="text-muted-foreground text-sm">{tr("Nessun documento caricato")}</p>
            <button
              onClick={() => setShowForm(true)}
              className="text-primary text-sm font-medium"
            >
              {tr("Carica il primo documento →")}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <input type="search" className="min-h-12 w-full rounded-xl border bg-background px-3" aria-label={tr("Cerca file o tipo di documento")} placeholder={tr("Cerca file o tipo di documento")} value={cercaDoc} onChange={e=>setCercaDoc(e.target.value)}/>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={urgenti} onChange={e=>setUrgenti(e.target.checked)}/>{tr("Scaduti o in scadenza entro 30 giorni")}</label>
            {!mostrati.length&&<button type="button" className="min-h-11 text-sm font-medium text-primary" onClick={()=>{setCercaDoc("");setUrgenti(false)}}>{tr("Nessun risultato · Azzera filtri")}</button>}
            {mostrati.map((doc) => {
              const status = getScadenzaStatus(doc.data_scadenza);
              const etichettaTipo = TIPI_DOCUMENTO.find(t => t.value === doc.tipo)?.label;
              const tipoLabel = etichettaTipo ? tr(etichettaTipo) : doc.tipo;
              return (
                <div
                  key={doc.id}
                  className={cn(
                    "bg-muted border rounded-2xl p-4",
                    status === "scaduto" ? "border-red-500/30" :
                    status === "in_scadenza" ? "border-primary/30" :
                    "border-border"
                  )}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center shrink-0 mt-0.5">
                        <FileText className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-foreground truncate" dir="auto">{doc.nome_file}</p>
                        <p className="text-xs text-muted-foreground">{tipoLabel}</p>
                        {doc.data_scadenza && (
                          <p className={cn(
                            "text-xs mt-0.5",
                            status === "scaduto" ? "text-red-600" :
                            status === "in_scadenza" ? "text-primary" :
                            "text-muted-foreground"
                          )}>
                            {tr("Scade: {data}", { data: format(parseISO(doc.data_scadenza), "d MMM yyyy", { locale: dateFnsCampo() }) })}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0 ml-2">
                      {/* Status badge */}
                      {status === "scaduto" && (
                        <span className="flex items-center gap-1 text-[10px] bg-red-500/20 text-red-600 border border-red-500/20 rounded-full px-2 py-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          {tr("Scaduto")}
                        </span>
                      )}
                      {status === "in_scadenza" && (
                        <span className="flex items-center gap-1 text-[10px] bg-primary/10 text-primary border border-primary/20 rounded-full px-2 py-0.5">
                          <Clock className="w-3 h-3" />
                          {tr("In scadenza")}
                        </span>
                      )}
                      {status === "valido" && (
                        <span className="flex items-center gap-1 text-[10px] bg-green-500/20 text-green-600 border border-green-500/20 rounded-full px-2 py-0.5">
                          <CheckCircle className="w-3 h-3" />
                          {tr("Valido")}
                        </span>
                      )}

                      {/* Actions */}
                      <div className="flex gap-1">
                        {doc.url && (
                          <button
                            aria-label={tr("Apri documento")+" "+doc.nome_file} title={tr("Apri documento")}
                            onClick={() => openDocumento(doc.url)}
                            className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center"
                          >
                            <Download className="w-3.5 h-3.5 text-muted-foreground" />
                          </button>
                        )}
                        {/* Si toglie solo quello caricato da sé: il resto lo gestisce l'ufficio. */}
                        {doc.mio && (
                          <button
                            onClick={() => deleteMutation.mutate(doc)}
                            disabled={deleteMutation.isPending}
                            aria-label={tr("Rimuovi documento")}
                            className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-600" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upload form overlay */}
      {showForm && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-end">
          <div
            className="max-h-[95dvh] overflow-y-auto w-full bg-background rounded-t-3xl border-t border-border px-4 pt-4"
            style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}
          >
            <div className="flex items-center justify-between mb-4">
              <p className="font-bold text-foreground">{tr("Carica documento")}</p>
              <button aria-label={tr("Chiudi")} disabled={uploadMutation.isPending || uploading} onClick={() => setShowForm(false)} className="w-8 h-8 flex items-center justify-center rounded-xl bg-muted">
                <X className="w-4 h-4 text-foreground" />
              </button>
            </div>

            <fieldset disabled={uploadMutation.isPending || uploading} className="min-w-0 space-y-3">
              {/* Tipo */}
              <div>
                <label className="block text-xs text-muted-foreground mb-1">{tr("Tipo documento")}</label>
                <UniformSelect
                  value={tipoDoc}
                  onChange={e => setTipoDoc(e.target.value)}
                  className="w-full bg-muted border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none"
                >
                  {TIPI_DOCUMENTO.map(t => (
                    <option key={t.value} value={t.value}>{tr(t.label)}</option>
                  ))}
                </UniformSelect>
              </div>

              {/* Scadenza */}
              <div>
                {tipoDoc==="durc"&&!dataScadenza&&<p role="status" className="mb-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-950">{tr("Indica la scadenza del DURC per visualizzare gli avvisi. Senza data l’ufficio dovrà completarla.")}</p>}
                <label className="block text-xs text-muted-foreground mb-1">{tr("Data scadenza (opzionale)")}</label>
                <input
                  type="date"
                  value={dataScadenza}
                  onChange={e => setDataScadenza(e.target.value)}
                  className="w-full bg-muted border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none"
                />
              </div>

              {/* File selector */}
              <input
                ref={fileRef}
                type="file"
                accept={`${ACCEPT_DOCUMENTO_PERSONALE},.doc,.docx`}
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    setSelectedFile(f);
                    if (!nomeFile) setNomeFile(f.name.replace(/\.[^.]+$/, ""));
                  }
                }}
              />

              <SuggerimentoDocumento file={selectedFile} tipi={Object.fromEntries(TIPI_DOCUMENTO.map(x=>[x.value,x.label]))}
                tipo={tipoDoc} senzaData={!dataScadenza} applica={(tipo,data)=>{setTipoDoc(tipo);if(data)setDataScadenza(data)}}/>
              {selectedFile ? (
                <div className="flex items-center gap-2 p-3 bg-muted border border-border rounded-xl">
                  <IconaFile nome={selectedFile.name} file={selectedFile} />
                  <p className="text-sm text-foreground flex-1 truncate" dir="auto">{selectedFile.name}</p>
                  <button type="button" aria-label={tr("Rimuovi file")} onClick={() => {setSelectedFile(null);setNomeFile("");setDataScadenza("");}}>
                    <X className="w-4 h-4 text-muted-foreground" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => fileRef.current?.click()}
                  type="button"
                  className={areaCaricamento(false, "flex w-full flex-col items-center gap-2 p-5 active:border-primary")}
                >
                  <FogliCaricamento />
                  <p className="text-sm font-medium">{tr("Tocca per selezionare file")}</p>
                  <p className="text-xs text-muted-foreground">{tr("PDF, foto, DOC o DOCX · massimo 15 MB")}</p>
                </button>
              )}

              {uploadMutation.isError && <p role="alert" className="text-sm text-amber-800">{tr("Invio non confermato. Riprova senza cambiare file o dati per verificare la consegna.")}</p>}
              <button
                onClick={() => uploadMutation.mutate()}
                disabled={!selectedFile || uploading || uploadMutation.isPending}
                className="w-full bg-primary text-primary-foreground font-bold py-3.5 rounded-xl disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
                {uploadMutation.isError ? tr("Riprova") : tr("CARICA DOCUMENTO")}
              </button>
            </fieldset>
          </div>
        </div>
      )}
    </div>
  );
}
