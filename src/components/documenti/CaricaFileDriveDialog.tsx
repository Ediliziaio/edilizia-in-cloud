import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { avanzamentoFile } from "@/components/shared/caricamento/tipoFile";
import { AvvisoDoppione } from "@/components/shared/caricamento/AvvisoDoppione";
import { useSottofondo } from "@/lib/caricamenti/useSottofondo";
import { cartellaDalNome } from "@/lib/documenti/cartellaDalNome";
import { RigaFile } from "@/components/shared/caricamento/FileCaricamento";
import { useRef, useState, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { UniformSelect } from "@/components/ui/uniform-select";
import { oggettoGiaCaricato } from "@/lib/commesse/caricaAllegatoConProgresso";
import { caricaConRipresa } from "@/lib/commesse/caricaConRipresa";
import { ACCEPT_INPUT, estensione, problemaFile } from "@/lib/commesse/documentiCommessa";
import { SMART_ACCEPTED_EXT, SMART_IMPORT_MAX_SIZE } from "@/lib/documenti/smartDocumentImport";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { fmtBytes } from "@/components/orders/filePreviewUtils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const BUCKET = "eic-drive";
type Stato = "attesa" | "invio" | "salvataggio" | "salvato" | "errore";
interface Voce { id: string; file: File; stato: Stato; percentuale: number; errore?: string; senzaRete?: boolean; sostituisci?: boolean }
interface Trasferimento { inviato: boolean; tentato: boolean; destinazione?: { folder_id: string | null; shared: boolean } }
interface Props {
  open: boolean;
  companyId: string;
  userId: string;
  iniziali: File[];
  cartelle: { id: string; name: string }[];
  cartellaIniziale: string | null;
  onClose: () => void;
  /** `inSottofondo`: il pop-up era già chiuso, la pagina non deve cambiare cartella sotto chi lavora. */
  onArchiviati: (folderId: string | null, inSottofondo: boolean) => void;
  onAnalizza: (file: File) => void;
  analizzati: ReadonlySet<File>;
}

const prepara = (files: File[]): Voce[] => files.filter(file => !problemaFile(file)).map(file => ({
  id: crypto.randomUUID(), file, stato: "attesa", percentuale: 0,
}));

function analizzabile(file: File) {
  const ext = estensione(file.name);
  return file.size <= SMART_IMPORT_MAX_SIZE && SMART_ACCEPTED_EXT.some(ammessa => ammessa.replace(/^\./, "") === ext);
}

export function CaricaFileDriveDialog({ open, companyId, userId, iniziali, cartelle, cartellaIniziale, onClose, onArchiviati, onAnalizza, analizzati }: Props) {
  const t = useT();
  const [voci, setVoci] = useState(() => prepara(iniziali));
  /** null = nessuno l'ha scelta: vale quella proposta dal nome dei file. */
  const [sceltaCartella, setSceltaCartella] = useState<string | null>(cartellaIniziale);
  const proposta = sceltaCartella === null ? cartellaDalNome(voci.map(v => v.file.name), cartelle) : null;
  const cartella = sceltaCartella ?? proposta ?? "";
  const queryClient = useQueryClient();
  const sottofondo = useSottofondo();
  const tolti = useRef(new Set<string>());
  const nomi = [...new Set(voci.map(v => v.file.name))].sort();
  const { data: esistenti } = useQuery({
    queryKey: ["drive-nomi", companyId, cartella, nomi],
    enabled: nomi.length > 0,
    staleTime: 0,
    queryFn: async () => {
      const base = supabase.from("media_library_files").select("id, name").eq("company_id", companyId).is("trashed_at", null).in("name", nomi);
      const { data, error } = await (cartella ? base.eq("folder_id", cartella) : base.is("folder_id", null));
      if (error) throw error;
      return data as { id: string; name: string }[];
    },
  });
  const doppioneDi = (v: Voce) => v.stato === "salvato" ? undefined : esistenti?.find(e => e.name === v.file.name && e.id !== v.id);
  const [condiviso, setCondiviso] = useState(false);
  const [modalita, setModalita] = useState<"archivia" | "analizza">("archivia");
  const [inCorso, setInCorso] = useState(false);
  const [trascina, setTrascina] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const occupato = useRef(false);
  const interruttori = useRef(new Map<string, AbortController>());
  const trasferimenti = useRef(new Map<string, Trasferimento>());

  function aggiungi(files: File[]) {
    if (occupato.current) return;
    for (const file of files) {
      const errore = problemaFile(file);
      if (errore) toast.error(errore);
    }
    const nuovi = prepara(files);
    setVoci(prev => [...prev, ...nuovi]);
  }

  function aggiorna(id: string, modifica: Partial<Voce>) {
    setVoci(prev => prev.map(v => v.id === id ? { ...v, ...modifica } : v));
    // Gli stessi passi per l'indicatore, che li mostra quando il pop-up è chiuso.
    if (modifica.stato === "salvato" || modifica.stato === "errore") sottofondo.segna(id, { stato: modifica.stato === "salvato" ? "fatto" : "errore", errore: modifica.errore, annulla: undefined });
    else if (modifica.stato === "salvataggio") sottofondo.segna(id, { percentuale: 100, stato: "invio", annulla: undefined });
    else if (modifica.percentuale !== undefined || modifica.senzaRete !== undefined) sottofondo.segna(id, { stato: modifica.senzaRete ? "rete" : "invio", ...(modifica.percentuale !== undefined ? { percentuale: modifica.percentuale } : {}) });
  }

  function inCoda(voce: Voce) {
    const interruttore = new AbortController();
    interruttori.current.set(voce.id, interruttore);
    sottofondo.segna(voce.id, {
      nome: voce.file.name, byte: voce.file.size, percentuale: null, stato: "invio", errore: undefined,
      annulla: () => interruttore.abort(),
      riprova: () => { inCoda(voce); void archiviaUno(voce).then(destinazione => { if (destinazione !== undefined) onArchiviati(destinazione, true); }); },
    });
  }

  async function togliVecchio(vecchio: { id: string; name: string }) {
    if (tolti.current.has(vecchio.id)) return;
    tolti.current.add(vecchio.id);
    const { data, error } = await supabase.from("media_library_files").update({ trashed_at: new Date().toISOString() } as never).eq("id", vecchio.id).eq("company_id", companyId).select("id");
    if (error || !data?.length) toast.error(t("Il file vecchio non è stato tolto: ora ci sono entrambi"), { description: vecchio.name });
  }

  async function archiviaUno(voce: Voce) {
    const { id, file } = voce;
    const percorso = `${companyId}/${userId}/${id}`;
    const trasferimento = trasferimenti.current.get(id) ?? { inviato: false, tentato: false };
    trasferimenti.current.set(id, trasferimento);
    const interruttore = interruttori.current.get(id) ?? new AbortController();
    try {
      // Fermato dall'indicatore mentre aspettava il suo turno.
      if (interruttore.signal.aborted) throw new Error(t("Caricamento interrotto"));
      if (!trasferimento.inviato) {
        aggiorna(id, { stato: "invio", percentuale: 0, errore: undefined });
        const riprova = trasferimento.tentato;
        trasferimento.tentato = true;
        try {
          await caricaConRipresa(BUCKET, percorso, file, {
            segnale: interruttore.signal,
            progresso: percentuale => aggiorna(id, { percentuale, senzaRete: false }),
            inAttesaDiRete: () => aggiorna(id, { senzaRete: true }),
          });
        } catch (errore) {
          if (!riprova || !oggettoGiaCaricato(errore)) throw interruttore.signal.aborted ? new Error(t("Caricamento interrotto")) : errore;
        } finally {
          interruttori.current.delete(id);
        }
        trasferimento.inviato = true;
      }
      aggiorna(id, { stato: "salvataggio", errore: undefined });
      trasferimento.destinazione ??= { folder_id: cartella || null, shared: condiviso };
      const { error } = await supabase.from("media_library_files").insert({
        id, company_id: companyId, storage_path: percorso, name: file.name,
        mime_type: file.type || "application/octet-stream", size_bytes: file.size, ...trasferimento.destinazione,
      });
      if (error?.code === "23505") {
        const esistente = await supabase.from("media_library_files").select("id")
          .eq("company_id", companyId).eq("id", id).eq("storage_path", percorso).maybeSingle();
        if (!esistente.data) throw error;
      } else if (error) {
        if (/^(22|23|42)/.test(error.code)) trasferimento.destinazione = undefined;
        throw error;
      }
      trasferimenti.current.delete(id);
      const vecchio = voce.sostituisci ? doppioneDi(voce) : undefined;
      if (vecchio) await togliVecchio(vecchio);
      aggiorna(id, { stato: "salvato", percentuale: 100 });
      return trasferimento.destinazione.folder_id;
    } catch (errore) {
      const dettaglio = errore as { code?: string; statusCode?: number; message?: string };
      const messaggio = dettaglio?.code === "42501" || dettaglio?.statusCode === 403
        ? t("Verifica i permessi e che la cartella sia ancora attiva.")
        : /network|timeout|fetch/i.test(dettaglio?.message ?? "") ? t("Connessione interrotta. Riprova il file.")
          : dettaglio?.message || t("Archiviazione non riuscita.");
      aggiorna(id, { stato: "errore", errore: messaggio });
      // A pop-up chiuso, chi ha fermato il file sa già com'è andata.
      if (interruttore.signal.aborted && !sottofondo.aperto()) sottofondo.togli(id);
      return undefined;
    }
  }

  const completati = voci.filter(v => v.stato === "salvato").length;
  const inAttesa = voci.filter(v => (v.stato === "attesa" || v.stato === "errore") && !analizzati.has(v.file));
  async function archivia() {
    if (occupato.current || !inAttesa.length) return;
    setInCorso(true);
    occupato.current = true;
    const coda = [...inAttesa];
    coda.forEach(inCoda);
    const destinazioni = new Set<string | null>();
    try {
      await Promise.all(Array.from({ length: Math.min(3, coda.length) }, async () => {
        for (let voce = coda.shift(); voce; voce = coda.shift()) {
          const destinazione = await archiviaUno(voce);
          if (destinazione !== undefined) destinazioni.add(destinazione);
        }
      }));
      if (destinazioni.size) onArchiviati(destinazioni.size === 1 ? destinazioni.values().next().value ?? null : null, !sottofondo.aperto());
      void queryClient.invalidateQueries({ queryKey: ["drive-nomi", companyId] });
    } finally {
      occupato.current = false;
      setInCorso(false);
    }
  }

  const totaleArchivio = voci.filter(voce => !analizzati.has(voce.file)).length;
  const fileDrag = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return <Dialog open={open} onOpenChange={stato => { if (!stato) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col">
      <DialogHeader><DialogTitle>{t("Carica nel Drive")}</DialogTitle><DialogDescription>{t("Archivia più file insieme o passali a Silvio per analizzarli uno alla volta.")}</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("Modalità di caricamento")}>
        <Button type="button" variant={modalita === "archivia" ? "scelta" : "outline"} aria-pressed={modalita === "archivia"} disabled={inCorso} onClick={() => setModalita("archivia")}>{t("Archivia")}</Button>
        <Button type="button" variant={modalita === "analizza" ? "scelta" : "outline"} aria-pressed={modalita === "analizza"} disabled={inCorso} onClick={() => setModalita("analizza")}><Sparkles className="mr-2 h-4 w-4" />{t("Analizza con Silvio")}</Button>
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT_INPUT} className="hidden" onChange={event => { aggiungi(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      <div onDragOver={event => { if (fileDrag(event)) { event.preventDefault(); event.stopPropagation(); setTrascina(!inCorso); } }}
        onDragLeave={() => setTrascina(false)} onDrop={event => { event.preventDefault(); event.stopPropagation(); setTrascina(false); aggiungi(Array.from(event.dataTransfer.files)); }}>
        <button type="button" disabled={inCorso} onClick={() => input.current?.click()}
          className={areaCaricamento(trascina, `flex w-full items-center justify-center text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60 ${voci.length ? "gap-3 px-4 py-2.5" : "flex-col gap-2 px-4 py-8"}`)}>
          <FogliCaricamento piccoli={voci.length > 0} />{trascina ? t("Lascia qui i file") : t("Seleziona o trascina i file")}
        </button>
      </div>
      {modalita === "archivia" && <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="drive-archivia-cartella">{t("Cartella di destinazione")}</label>
        <UniformSelect id="drive-archivia-cartella" className="w-full rounded-md border bg-background p-2 text-sm" value={cartella} disabled={inCorso} onChange={event => setSceltaCartella(event.target.value)}>
          <option value="">{t("Archivio generale")}</option>
          {cartelle.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </UniformSelect>
        {proposta && <p className="text-xs text-muted-foreground">{t("Proposta dal nome del file")}</p>}
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={condiviso} disabled={inCorso} onCheckedChange={value => setCondiviso(value === true)} /> {t("Condividi con chi ha accesso al Drive aziendale")}</label>
        <p className="text-xs text-muted-foreground">{t("Con la condivisione disattivata, i file sono visibili a te e agli amministratori.")}</p>
      </div>}
      {voci.length > 0 && <ul className="min-h-16 divide-y overflow-y-auto rounded-xl border">
        {voci.map(voce => {
          const giaAnalizzato = analizzati.has(voce.file);
          const fatto = voce.stato === "salvato" || giaAnalizzato;
          return <li key={voce.id} className="flex flex-wrap items-center gap-2.5 p-2.5">
            <RigaFile nome={voce.file.name} file={voce.file} stato={fatto ? "fatto" : voce.stato === "errore" ? "errore" : voce.stato === "attesa" ? "attesa" : "caricamento"}
              percentuale={voce.stato === "invio" ? Math.min(voce.percentuale, 99) : null} etichettaBarra={t("Caricamento {name}", { name: String(voce.file.name ?? "") })}
              dettaglio={giaAnalizzato ? t("Analizzato con Silvio") : voce.errore ?? (voce.stato === "salvataggio" ? t("Salvataggio in archivio…") : voce.stato === "invio" ? voce.senzaRete ? t("Rete assente: riprendo da solo appena torna") : avanzamentoFile(voce.percentuale, voce.file.size) : fmtBytes(voce.file.size))} />
            {modalita === "analizza" && !fatto && <Button type="button" size="sm" variant="outline" disabled={inCorso || !analizzabile(voce.file)} title={analizzabile(voce.file) ? undefined : t("Formato o dimensione non supportati da Silvio")} onClick={() => onAnalizza(voce.file)}>{t("Analizza")}</Button>}
            {!fatto && (voce.stato === "invio" && voce.percentuale < 100
              ? <Button type="button" size="icon" variant="ghost" title={t("Annulla caricamento")} aria-label={`${t("Annulla caricamento")}: ${voce.file.name}`} onClick={() => interruttori.current.get(voce.id)?.abort()}><X className="h-4 w-4" /></Button>
              : <Button type="button" size="icon" variant="ghost" disabled={inCorso} aria-label={t("Togli {name}", { name: String(voce.file.name ?? "") })} onClick={() => setVoci(prev => prev.filter(v => v.id !== voce.id))}><X className="h-4 w-4" /></Button>)}
            {modalita === "archivia" && !fatto && (voce.stato === "attesa" || voce.stato === "errore") && doppioneDi(voce) && <AvvisoDoppione nome={voce.file.name} sostituisci={!!voce.sostituisci} disabled={inCorso}
              conseguenza={t("il vecchio va nel cestino a caricamento riuscito")}
              onScegli={sostituisci => aggiorna(voce.id, { sostituisci })} onSalta={() => setVoci(prev => prev.filter(v => v.id !== voce.id))} />}
          </li>;
        })}
      </ul>}
      {modalita === "archivia" && (completati > 0 || inCorso) && <div className="space-y-1.5" role="status">
        <p className="text-sm font-medium">{inCorso ? t("Caricamento in corso · {completati} di {totaleArchivio} archiviati", { completati: String(completati ?? ""), totaleArchivio: String(totaleArchivio ?? "") }) : inAttesa.length ? t("{completati} file archiviati · {n} da riprovare", { completati: String(completati ?? ""), n: inAttesa.length }) : t("{completati} file archiviati", { completati: String(completati ?? "") })}</p>
        <Progress className="h-2" indicatorClassName={!inCorso && !inAttesa.length ? "bg-emerald-600" : undefined} value={totaleArchivio ? 100 * completati / totaleArchivio : 0} aria-label={t("Avanzamento archivio")} />
      </div>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{inCorso ? t("Continua in sottofondo") : t("Chiudi caricamento")}</Button>
        {modalita === "archivia" && (inAttesa.length > 0 || inCorso) && <Button type="button" disabled={inCorso} onClick={() => void archivia()}>
          {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{inCorso ? t("Caricamento…") : inAttesa.every(v => v.stato === "errore") ? t("Riprova {n} file", { n: inAttesa.length }) : t("Archivia {n} file", { n: inAttesa.length })}
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
