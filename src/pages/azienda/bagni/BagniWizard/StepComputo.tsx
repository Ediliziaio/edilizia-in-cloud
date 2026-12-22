/**
 * StepComputo — lo step "Computo metrico" del wizard Bagni (Task 17).
 *
 * Integra il `ComputoEditor` (Fase 3): carica le voci del progetto come stato
 * controllato iniziale e le salva in modo DEBOUNCED via `useSaveComputo`
 * (replace bulk con ricalcolo importi lato hook). Mostra un indicatore di
 * salvataggio e un hint se in «Manodopera e servizi» non ci sono voci dell'area (link lì).
 * I totali non sono qui: li mostra l'anteprima a destra del preventivo, che riceve
 * le voci a ogni modifica (`onVociChange`).
 *
 * Seeding dello stato (no setState in effect): il componente viene montato dal
 * wizard con `key={progettoId}`, quindi `useState(() => initialComputo)` cattura
 * le voci iniziali una sola volta. L'autosave invalida la query ma NON rimonta
 * (la key è l'id stabile del progetto), così le modifiche locali non si perdono.
 */
import { percorsoManodoperaDelModulo } from "@/lib/tariffe/listinoModulo";
import { lazy, Suspense, useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import type { NativeComputoAiContext } from "@/components/quotes/NativeComputoAiDialog";
import { consentiPreventivoConversazionale } from "@/lib/preventivi/quoteRollout";
const NativeComputoAiDialog = lazy(() => import("@/components/quotes/NativeComputoAiDialog"));
import { toast } from "sonner";
import { Loader2, CheckCircle2, Settings2, Info, FileUp, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ImportaVociDialog } from "@/components/computo/ImportaVociDialog";
import { versoVoceLocale } from "@/lib/computo/importaVoci";
import { VoiceComputoDialog } from "@/components/computo/VoiceComputoDialog";
import { useSaveComputo, useEffectiveCompanyId } from "@/hooks/useBagniProgetto";
import { useListinoVociSearch } from "@/hooks/useBagniListino";
import type { BgnComputoVoce, BgnProgettoMedia, BgnUnitaMisura } from "@/types/bagni";
import type { ComputoVoceLocal } from "@/types/computo";
import ComputoEditor from "@/components/bagni/ComputoEditor/ComputoEditor";
import type { SalesIntervention } from "@/lib/moduli-vendita/areas";
import { LavorazioniDelModello } from "@/components/moduli/InterventoScelto";
import type { StatoSalvataggio } from "@/components/preventivatore";
import { dettagliPerSalvataggio } from "@/lib/computo/vociDettagli";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { quantitaDalLocale } from "@/lib/bagni/catenaSopralluogo";

const numeroLocale = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

interface Props {
  aiContext?: NativeComputoAiContext;
  progettoId: string;
  initialComputo: BgnComputoVoce[];
  /** A ogni modifica: l'anteprima a destra del preventivo si ricalcola con queste voci. */
  onVociChange?: (voci: BgnComputoVoce[]) => void;
  /** Come sta salvando lo step (il suo autosave): il piede del preventivo lo riporta. */
  onStato?: (stato: StatoSalvataggio | null) => void;
  /** Il computo che arriva ha modifiche che il server non ha (il salvataggio all'uscita dal passo non è riuscito): si risalvano. */
  initialDirty?: boolean;
  /** L'intervento della libreria, se il preventivo nasce da un modello. */
  model?: SalesIntervention;
  /** Foto e allegati già caricati nel progetto (StepMedia): l'AI li legge senza un nuovo upload. */
  media?: BgnProgettoMedia[];
  /** Pavimento e rivestimento del locale (passo «Dati del bagno»): riempiono le voci a m² ancora senza quantità. */
  locale?: { pavimentoMq: number | null; rivestimentoMq: number | null; netto: boolean };
}

const LISTINO_SETTINGS_HREF = percorsoManodoperaDelModulo("bgn");

export default function StepComputo({ progettoId, initialComputo, initialDirty = false, onVociChange, onStato, model, aiContext, media, locale }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const saveMut = useSaveComputo(progettoId);

  // Stato controllato del computo, seedato una volta dal server (vedi header).
  const [computo, setComputo] = useState<BgnComputoVoce[]>(() => initialComputo);
  const [dirty, setDirty] = useState(initialDirty);
  const [savedOnce, setSavedOnce] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const nativeAi = !!aiContext && consentiPreventivoConversazionale(companyId);

  // Hint listino vuoto: una ricerca "" restituisce fino a 40 voci → se 0, vuoto.
  const listino = useListinoVociSearch("");
  const listinoVuoto = !listino.isLoading && (listino.data?.length ?? 0) === 0;

  const handleChange = (next: BgnComputoVoce[]) => {
    setComputo(next);
    setDirty(true);
    onVociChange?.(next);
  };

  // Le voci a m² di pavimento e rivestimento senza quantità: il locale le sa, ma le scrive solo chi lo chiede.
  const dalLocale = useMemo(() => (locale ? quantitaDalLocale(computo, locale) : []), [computo, locale]);
  const scriviDalLocale = () => {
    if (!dalLocale.length) return;
    const perId = new Map(dalLocale.map((q) => [q.id, q.quantita]));
    handleChange(computo.map((v) => (perId.has(v.id) ? { ...v, quantita: perId.get(v.id)! } : v)));
    toast.success(t("Quantità scritte su {n} voci: puoi correggerle riga per riga.", { n: dalLocale.length }));
  };

  // Import AI: le voci estratte (già riviste nel modale) → BgnComputoVoce, accodate.
  const handleImportVoci = (estratte: ComputoVoceLocal[]) => {
    if (estratte.length === 0) return;
    const base = computo.length;
    const nuove: BgnComputoVoce[] = estratte.map((v, i): BgnComputoVoce => ({
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `import-${base + i}-${v.id}`,
      progetto_id: progettoId,
      company_id: companyId ?? "",
      capitolo_nome: v.capitolo_nome?.trim() || "Generale",
      descrizione: (v.descrizione_breve || v.descrizione_estesa || "").trim(),
      unita_misura: coerceUnita(v.unita_misura),
      quantita: Number(v.quantita) || 0,
      prezzo_unitario: Number(v.prezzo_unitario_computo) || 0,
      costo_materiali: 0,
      costo_manodopera: 0,
      sconto_pct: 0,
      importo: 0,
      margine_eur: 0,
      margine_pct: 0,
      listino_voce_id: null,
      fonte: v.codice_prezzario?.trim() || null,
      ordine: base + i,
    }));
    handleChange([...computo, ...nuove]);
    toast.success(t("{n} voci importate nel computo", { n: nuove.length }), {
      description: t("Verifica quantità e prezzi prima di salvare."),
    });
  };

  // Mappa lo stato locale nel payload del save (riusato da autosave e flush).
  const toPayload = (rows: BgnComputoVoce[]) =>
    rows.map((v, i) => ({
      capitolo_nome: v.capitolo_nome,
      descrizione: v.descrizione,
      unita_misura: v.unita_misura,
      quantita: v.quantita,
      prezzo_unitario: v.prezzo_unitario,
      costo_materiali: v.costo_materiali,
      costo_manodopera: v.costo_manodopera,
      sconto_pct: v.sconto_pct,
      margine_eur: v.margine_eur,
      margine_pct: v.margine_pct,
      listino_voce_id: v.listino_voce_id,
      fonte: v.fonte,
      famiglia_id: v.famiglia_id ?? null,
      immagine_url: v.immagine_url ?? null,
      descrizione_estesa: v.descrizione_estesa ?? null,
      ...dettagliPerSalvataggio(v),
      ordine: v.ordine ?? i,
    }));

  // Refs sempre allineati a stato/save: servono al flush su unmount per leggere
  // gli ultimi valori senza closure stantie (l'effect di unmount ha deps []).
  // La sync avviene in un effect (mai durante il render → react-hooks/refs).
  const computoRef = useRef(computo);
  const dirtyRef = useRef(dirty);
  const saveRef = useRef(saveMut);
  const statoRef = useRef(onStato);
  useEffect(() => {
    computoRef.current = computo;
    dirtyRef.current = dirty;
    saveRef.current = saveMut;
    statoRef.current = onStato;
  });

  // ─── Autosave debounced (1.2s) ────────────────────────────────────────────
  // `computo` è nelle deps: a ogni modifica il timer si riarma e, allo scadere,
  // salva lo snapshot corrente (debounce naturale sulla "raffica" di edit).
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!dirty) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void (async () => {
        try {
          await saveMut.mutateAsync(toPayload(computo));
          // Salvato solo se nel frattempo il computo non è cambiato: le voci
          // scritte durante la richiesta restano da salvare al giro dopo.
          if (computoRef.current === computo) setDirty(false);
          setSavedOnce(true);
        } catch (e) {
          toast.error(t("Salvataggio computo fallito"), {
            description: e instanceof Error ? e.message : t("Errore sconosciuto"),
          });
        }
      })();
    }, 1200);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [computo, dirty]); // eslint-disable-line react-hooks/exhaustive-deps -- saveMut/toPayload stabili nel debounce; riarmo gestito a mano

  // ─── Flush su unmount ──────────────────────────────────────────────────────
  // Se l'utente naviga ad Economia/PDF entro il debounce (1.2s), le modifiche
  // pendenti non sono ancora salvate (quegli step leggono dalla cache). Alla
  // smontatura cancelliamo il timer e, se "dirty", salviamo subito lo snapshot
  // corrente (deps []: gira SOLO all'unmount → nessun loop/doppio-save).
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        // Il piede del preventivo dice la verità anche dopo l'uscita dal passo: «salvando», poi
        // «salvato», o «modifiche» se non è riuscito (tornando al passo si riprova da sole).
        statoRef.current?.("salvando");
        void saveRef.current.mutateAsync(toPayload(computoRef.current))
          .then(() => statoRef.current?.("salvato"))
          .catch(() => statoRef.current?.("modifiche"));
      } else {
        statoRef.current?.(null);
      }
    };
  }, []);

  // Il piede del preventivo dice com'è davvero il salvataggio: gli riportiamo il nostro.
  const stato: StatoSalvataggio | null = saveMut.isPending ? "salvando" : dirty ? "modifiche" : savedOnce ? "salvato" : null;
  useEffect(() => {
    statoRef.current?.(stato);
  }, [stato]);

  const statusLabel = useMemo(() => {
    if (saveMut.isPending) return { icon: "spin" as const, text: t("Salvataggio…"), cls: "text-muted-foreground" };
    if (dirty) return { icon: "dot" as const, text: t("Modifiche non salvate"), cls: "text-amber-600" };
    if (savedOnce) return { icon: "ok" as const, text: t("Computo salvato"), cls: "text-emerald-600" };
    return null;
  }, [saveMut.isPending, dirty, savedOnce, t]);

  return (
    // Telefono: colonna con spazi fissi, così il titolo nascosto non lascia un buco in cima.
    <div className="space-y-3 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0">
      {/* Header step + stato salvataggio (telefono: solo se c'è uno stato da dire) */}
      <div className={cn("flex flex-wrap items-center justify-between gap-2", !statusLabel && "max-sm:hidden")}>
        {/* Telefono: il titolo lo dice già il passo in alto. */}
        <div className="max-sm:hidden">
          <h2 className="text-sm font-semibold text-slate-900">{t("Computo metrico")}</h2>
          <p className="text-[11px] text-muted-foreground max-sm:hidden">
            {t("Aggiungi capitoli e voci dai listini. I totali si aggiornano in tempo reale e si salvano da soli.")}
          </p>
        </div>
        {statusLabel && (
          <span className={`flex items-center gap-1 text-[11px] ${statusLabel.cls}`}>
            {statusLabel.icon === "spin" && <Loader2 className="h-3 w-3 animate-spin" />}
            {statusLabel.icon === "ok" && <CheckCircle2 className="h-3 w-3" />}
            {statusLabel.icon === "dot" && <span aria-hidden>●</span>}
            {statusLabel.text}
          </span>
        )}
      </div>

      {model && <LavorazioniDelModello intervento={model} />}
      {/* Hint listino vuoto */}
      {/* Telefono no: il listino si imposta da computer, e le voci libere ci sono comunque. */}
      {listinoVuoto && (
        <div className="flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5 max-sm:hidden">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
          <div className="flex-1 text-[11px] text-blue-900">
            <p className="font-medium">{t("In «Manodopera e servizi» non ci sono ancora voci di quest'area.")}</p>
            <p className="text-blue-800/80">
              {t("Puoi comunque comporre il computo con voci libere o prodotti/manodopera. Per velocizzare, aggiungi le lavorazioni in «Manodopera e servizi» con quest'area: compaiono qui da sole.")}
            </p>
            <Link
              to={LISTINO_SETTINGS_HREF}
              className="mt-1 inline-flex items-center gap-1 font-medium text-blue-700 underline-offset-2 hover:underline"
            >
              <Settings2 className="h-3 w-3" /> {t("Apri Manodopera e servizi")}
            </Link>
          </div>
        </div>
      )}

      {locale && dalLocale.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-[11px] text-emerald-950 max-sm:rounded-none max-sm:border-x-0 max-sm:bg-transparent max-sm:px-0">
          <span>{t("{n} voci a m² sono ancora senza quantità.", { n: dalLocale.length })}</span>
          <span className="tabular-nums text-emerald-800">
            {[dalLocale.some((q) => q.tipo === "pavimento") && locale.pavimentoMq ? t("pavimento {mq} m²", { mq: numeroLocale(locale.pavimentoMq) }) : null,
              dalLocale.some((q) => q.tipo === "rivestimento") && locale.rivestimentoMq ? `${t("rivestimento {mq} m²", { mq: numeroLocale(locale.rivestimentoMq) })}${locale.netto ? ` (${t("al netto di porte e finestre")})` : ""}` : null,
            ].filter(Boolean).join(" · ")}
          </span>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={scriviDalLocale}>{t("Scrivi le quantità")}</Button>
          {/* Prima di scrivere si vede dove: una voce presa per sbaglio si nota qui, non nel totale. */}
          <span className="w-full space-y-0.5 text-emerald-900">
            {dalLocale.map((q) => (
              <span key={q.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{computo.find((v) => v.id === q.id)?.descrizione}</span>
                <span className="shrink-0 font-medium tabular-nums">{numeroLocale(q.quantita)} m²</span>
              </span>
            ))}
          </span>
        </p>
      )}

      {/* Editor — "Importa voci"/"Apri Silvio AI" vivono nella riga unica del Prezzario (stile Computo metrico). */}
      {companyId ? (
        <ComputoEditor
          kitDove="bagni"
          value={computo}
          onChange={handleChange}
          progettoId={progettoId}
          companyId={companyId}
          azioniExtra={
            <>
              <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => setImportOpen(true)}>
                <FileUp className="mr-1 h-3.5 w-3.5 text-orange-500" /> {t("Importa voci")}
              </Button>
              <Button type="button" size="sm" className="bg-blue-950 text-white hover:bg-blue-900" onClick={() => setVoiceOpen(true)}>
                <Mic className="mr-1 h-3.5 w-3.5 text-orange-300" /> {nativeAi ? t("Apri Silvio AI") : t("Descrivi a voce (AI)")}
              </Button>
            </>
          }
        />
      ) : (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {t("Caricamento azienda…")}
        </div>
      )}

      {/* Voce/descrizione → voci computo (stessa onConfirmVoci dell'import file) */}
      {nativeAi && voiceOpen ? <Suspense fallback={<p role="status">{t("Apro Silvio AI…")}</p>}><NativeComputoAiDialog context={aiContext!} rows={computo} companyId={companyId!} projectId={progettoId} open={voiceOpen} onOpenChange={setVoiceOpen} onApply={handleChange} /></Suspense> : <VoiceComputoDialog
        open={voiceOpen}
        onOpenChange={setVoiceOpen}
        onConfirmVoci={handleImportVoci}
        tipoLavoro="bagni"
        confirmLabel={t("Aggiungi al computo")}
      />}

      <ImportaVociDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        vociPresenti={computo.length}
        consentiAi
        onAggiungi={voci => handleImportVoci(voci.map(versoVoceLocale))}
        mediaGalleria={media?.map(m => ({ id: m.id, url: m.url, tipo: m.tipo, caption: m.caption }))}
      />
    </div>
  );
}

// Coercizione dell'unità di misura estratta dall'AI (testo libero) → enum BgnUnitaMisura.
function coerceUnita(u: string | null | undefined): BgnUnitaMisura {
  const s = (u ?? "").trim().toLowerCase();
  if (["mq", "m2", "m²", "m^2", "metri quadri", "metri quadrati"].includes(s)) return "mq";
  if (["ml", "m", "mt", "m.l.", "metri", "metro", "metri lineari"].includes(s)) return "ml";
  if (["kg", "kg.", "chilo", "chili", "chilogrammi"].includes(s)) return "kg";
  if (["h", "ora", "ore", "h.", "ora/uomo"].includes(s)) return "h";
  if (["corpo", "a corpo", "acorpo", "a-corpo"].includes(s)) return "a corpo";
  return "cad";
}
