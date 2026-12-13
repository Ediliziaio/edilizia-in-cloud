import { useCompletamentoProgressivo } from '@/hooks/useCompletamentoProgressivo';
import { sostituisciPrezzoDaListino } from "@/lib/preventivi/sostituisciPrezzoDaListino";
import { ProgressionePreventivoProvider, DaCompletarePreventivo, RiepilogoProgressivo } from "@/components/preventivi/ProgressioneVoceEditor";
import { identitaVoceProgressiva, riepilogoProgressivo } from "@/lib/preventivi/progressioneVoce";
/**
 * ComputoEditor — il cuore del verticale: editor del computo metrico.
 *
 * Assembla le `CapitoloSection` raggruppando le `RstComputoVoce[]` per
 * `capitolo_nome`. I totali non sono qui: li mostra l'anteprima a destra del
 * preventivo (`components/preventivatore`), che si ricalcola a ogni modifica.
 *
 * Contratto: stato controllato `value: RstComputoVoce[]` + `onChange`. I capitoli
 * "vuoti" (creati ma senza voci) non possono vivere nel flat array → li teniamo
 * in uno stato locale di soli NOMI (`emptyCapitoli`) così restano visibili e
 * ordinati finché non ricevono la prima voce.
 *
 * Purezza React: il modello a capitoli è un `useMemo`; nessun setState
 * in effect/render; gli id draft (nuove voci/capitoli) nascono solo da handler.
 */
import { useMemo, useState, useCallback, useRef, useLayoutEffect, type ReactNode } from "react";
import { Plus, Calculator, Sparkles, Undo2, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { RstComputoVoce } from "@/types/ristrutturazione";
import { toast } from "sonner";
import { chiaviCapitoli, esitoRinomina, passaChiave } from "@/lib/moduli/capitoliComputo";
import { usePuoVedereImpresa } from "@/components/preventivatore/usePuoVedereImpresa";
import CapitoloSection from "./CapitoloSection";
import AbbinaPrezziRst from "./AbbinaPrezziRst";
import { usePrezzoDiZona } from "@/hooks/usePrezzoDiZona";
import { useCodiciPrezzarioListino } from "@/hooks/useCodiciPrezzarioListino";
import { PrezzoDiZonaRiepilogo } from "@/components/prezzario/PrezzoDiZonaRiepilogo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  value: RstComputoVoce[];
  onChange: (voci: RstComputoVoce[]) => void;
  progettoId: string;
  companyId: string;
  /** Azioni extra da mostrare nella stessa riga del Prezzario (Silvio AI/Importa voci dallo step). */
  azioniExtra?: ReactNode;
}

/** Capitolo derivato (raggruppamento per nome, ordine preservato). */
interface CapitoloGroup {
  nome: string;
  voci: RstComputoVoce[];
}

const DEFAULT_CAPITOLO = "Generale";

export default function ComputoEditor({
  value, onChange, progettoId, companyId, azioniExtra,
}: Props) {
  const t = useT();
  const { richiestaDato, richiediDato, datoPuntato } = useCompletamentoProgressivo();
  const [showMargine, setShowMargine] = useState(false);
  // Costi e margine (per riga) li vede solo chi ha il permesso, come la vista «Impresa» dell'anteprima.
  const puoVedereImpresa = usePuoVedereImpresa();

  // ─── Annulla ultima modifica: cronologia leggera, solo in memoria ──────────
  const [storico, setStorico] = useState<RstComputoVoce[][]>([]);
  const ultimoValue = useRef(value);
  useLayoutEffect(() => { ultimoValue.current = value; }, [value]);
  const onChangeConStorico = useCallback((next: RstComputoVoce[]) => {
    setStorico((h) => [...h.slice(-19), ultimoValue.current]);
    onChange(next);
  }, [onChange]);
  const annullaUltimaModifica = useCallback(() => {
    const precedente = storico.at(-1);
    if (!precedente) return;
    setStorico((h) => h.slice(0, -1));
    onChange(precedente);
  }, [onChange, storico]);
  // ── Prezzo di zona ────────────────────────────────────────────────────────
  // I 363.000 prezzi regionali servivano solo a copiare voci nel listino.
  // Qui diventano il metro accanto al prezzo che si sta proponendo.
  const codiciPerListino = useCodiciPrezzarioListino(
    value.map((v) => v.listino_voce_id ?? null),
  );
  const vociDaConfrontare = useMemo(
    () => value.map((v) => ({
      id: v.id,
      descrizione: v.descrizione,
      unita_misura: v.unita_misura,
      prezzo_unitario: v.prezzo_unitario,
      quantita: v.quantita,
      codicePrezzario: v.listino_voce_id ? codiciPerListino[v.listino_voce_id] ?? null : null,
    })),
    [value, codiciPerListino],
  );
  const prezzoDiZona = usePrezzoDiZona(vociDaConfrontare);
  const confrontiPerVoce = useMemo(
    () => new Map(prezzoDiZona.confronti.map((c) => [c.voceId, c])),
    [prezzoDiZona.confronti],
  );
  const [globalPickerOpen, setGlobalPickerOpen] = useState(false);
  const [targetPrezzo, setTargetPrezzo] = useState<string|null>(null);
  // Capitoli creati ma ancora senza voci (solo nomi, ordine d'inserimento).
  const [emptyCapitoli, setEmptyCapitoli] = useState<string[]>([]);

  // ─── Modello a capitoli (derivato, ordine = prima apparizione) ────────────
  const capitoli = useMemo<CapitoloGroup[]>(() => {
    const order: string[] = [];
    const map = new Map<string, RstComputoVoce[]>();
    for (const v of value) {
      const k = v.capitolo_nome || DEFAULT_CAPITOLO;
      if (!map.has(k)) { map.set(k, []); order.push(k); }
      map.get(k)!.push(v);
    }
    // Capitoli vuoti (in coda, se non già presenti tra quelli con voci).
    for (const name of emptyCapitoli) {
      if (!map.has(name)) { map.set(name, []); order.push(name); }
    }
    return order.map((nome) => ({ nome, voci: map.get(nome) ?? [] }));
  }, [value, emptyCapitoli]);

  // Chiave React per capitolo. Non la posizione (eliminarne uno passava lo stato
  // della sezione a quello dopo) e non il solo nome (rinominarlo rimonterebbe la
  // sezione): un capitolo rinominato tiene la chiave che aveva.
  const [chiaviEreditate, setChiaviEreditate] = useState<ReadonlyMap<string, string>>(() => new Map());
  const chiavi = useMemo(
    () => chiaviCapitoli(capitoli.map((c) => c.nome), chiaviEreditate),
    [capitoli, chiaviEreditate],
  );

  const nVoci = value.length;

  // ─── Mutazioni capitoli ────────────────────────────────────────────────────

  /** Sostituisce le voci di un capitolo nel flat array (preserva l'ordine). */
  const replaceCapitoloVoci = useCallback(
    (nome: string, nextVoci: RstComputoVoce[]) => {
      // Ricostruisce il flat array: per ogni capitolo nell'ordine corrente,
      // usa le nuove voci se è quello toccato, altrimenti le esistenti.
      const order: string[] = [];
      const seen = new Set<string>();
      for (const v of value) {
        const k = v.capitolo_nome || DEFAULT_CAPITOLO;
        if (!seen.has(k)) { seen.add(k); order.push(k); }
      }
      if (!seen.has(nome)) order.push(nome);
      const out: RstComputoVoce[] = [];
      for (const k of order) {
        if (k === nome) {
          out.push(...nextVoci.map((v) => ({ ...v, capitolo_nome: nome })));
        } else {
          out.push(...value.filter((v) => (v.capitolo_nome || DEFAULT_CAPITOLO) === k));
        }
      }
      // Se il capitolo è diventato vuoto, mantienilo visibile (lista nomi).
      setEmptyCapitoli((prev) => {
        const hasVoci = nextVoci.length > 0;
        if (hasVoci) return prev.filter((n) => n !== nome);
        return prev.includes(nome) ? prev : [...prev, nome];
      });
      onChangeConStorico(out.map((v, i) => ({ ...v, ordine: i })));
    },
    [value, onChangeConStorico],
  );

  const addCapitolo = useCallback(() => {
    // Nome univoco "Nuovo capitolo (n)".
    const existing = new Set([
      ...value.map((v) => v.capitolo_nome || DEFAULT_CAPITOLO),
      ...emptyCapitoli,
    ]);
    const base = "Nuovo capitolo";
    let name = base;
    let i = 2;
    while (existing.has(name)) { name = `${base} ${i}`; i += 1; }
    setEmptyCapitoli((prev) => [...prev, name]);
  }, [value, emptyCapitoli]);

  // Arriva a fine scrittura (uscita dal campo o Invio), non a ogni tasto.
  const renameCapitolo = useCallback(
    (oldName: string, newName: string) => {
      const esito = esitoRinomina(oldName, newName, capitoli.map((c) => c.nome));
      if (esito.tipo === "doppione") {
        toast.error(t("Esiste già un capitolo «{nome}»", { nome: String(esito.nome ?? "") }), {
          description: t("Il capitolo tiene il nome di prima: le voci si sarebbero unite."),
        });
        return;
      }
      // Vuoto o invariato: resta il nome di prima, e il campo torna a mostrarlo.
      if (esito.tipo !== "rinomina") return;
      const target = esito.nome;
      const chiave = chiavi[capitoli.findIndex((c) => c.nome === oldName)];
      // Aggiorna le voci del capitolo.
      onChangeConStorico(
        value.map((v) =>
          (v.capitolo_nome || DEFAULT_CAPITOLO) === oldName
            ? { ...v, capitolo_nome: target }
            : v,
        ),
      );
      // Aggiorna anche la lista dei capitoli vuoti.
      setEmptyCapitoli((prev) => prev.map((n) => (n === oldName ? target : n)));
      if (chiave) setChiaviEreditate((prev) => passaChiave(prev, oldName, target, chiave));
    },
    [value, onChangeConStorico, capitoli, chiavi, t],
  );

  const deleteCapitolo = useCallback(
    (nome: string) => {
      setEmptyCapitoli((prev) => prev.filter((n) => n !== nome));
      onChangeConStorico(
        value
          .filter((v) => (v.capitolo_nome || DEFAULT_CAPITOLO) !== nome)
          .map((v, i) => ({ ...v, ordine: i })),
      );
    },
    [value, onChangeConStorico],
  );

  // Picker globale: aggiunge la voce nel suo capitolo suggerito (o "Generale").
  const handleGlobalPick = useCallback(
    (scelte: PickedVoce[]) => {
      if(targetPrezzo){
        const result=sostituisciPrezzoDaListino(value,targetPrezzo,scelte);
        if(result.errore){
          const messaggio=result.errore==='selezione'?t("Scegli una voce"):result.errore==='unita'?t("Unità di misura"):result.errore==='prezzo'?t("Prezzo non valido"):t("Voce non disponibile.");
          toast.error(messaggio);return false;
        }
        onChangeConStorico(result.voci);setTargetPrezzo(null);return;
      }
      const capitoliUsati = new Set<string>();
      const nuove = scelte.map((picked, n) => {
        const cap = picked.capitolo_nome?.trim() || DEFAULT_CAPITOLO;
        capitoliUsati.add(cap);
        return pickedToComputoVoce(picked, {
          progetto_id: progettoId,
          company_id: companyId,
          capitolo_nome: cap,
          ordine: value.length + n,
        });
      });
      setEmptyCapitoli((prev) => prev.filter((n) => !capitoliUsati.has(n)));
      onChangeConStorico([...value, ...nuove].map((v, i) => ({ ...v, ordine: i })));
    },
    [value, onChangeConStorico, progettoId, companyId, targetPrezzo, t],
  );

  const isEmpty = capitoli.length === 0;

  const vociProgressive=value.map(v=>({id:identitaVoceProgressiva(v),nome:v.descrizione,progressione:v.progressione_dati}));
  const riepilogo=riepilogoProgressivo(value.filter(v=>!v.opzionale).map(v=>({id:identitaVoceProgressiva(v),quantita:v.quantita,prezzo:v.prezzo_unitario,costoUnitario:v.costo_materiali==null||v.costo_manodopera==null?null:v.costo_materiali+v.costo_manodopera,scontoPct:v.sconto_pct,progressione:v.progressione_dati})));
  return (
    <ProgressionePreventivoProvider value={{voci:vociProgressive,vediCosti:puoVedereImpresa,richiestaDato,datoPuntato,onListino:id=>{setTargetPrezzo(id);setGlobalPickerOpen(true);}}}><div className="min-w-0 space-y-3">
      {/* Toolbar — sul telefono, a computo vuoto, i due bottoni sono già nel riquadro sotto. */}
      <div className={cn("flex flex-wrap items-center justify-between gap-2", isEmpty && "max-sm:hidden")}>
        <div className="flex items-center gap-2">
          {/* Telefono: il titolo è già quello del passo; resta il conteggio delle voci. */}
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-orange-600 max-sm:hidden">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-900">
              {nVoci > 0
                ? `${t(nVoci === 1 ? "{n} voce" : "{n} voci", { n: nVoci })} · ${t(capitoli.length === 1 ? "{n} capitolo" : "{n} capitoli", { n: capitoli.length })}`
                : t("Componi capitoli e voci dai listini")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
      <DaCompletarePreventivo documento={t("Preventivo")+" "+progettoId} voci={vociProgressive} vediCosti={puoVedereImpresa} onApri={richiediDato}/>
          {/* Telefono no: i margini si guardano dal computer. */}
          {puoVedereImpresa && (
            <button
              type="button"
              onClick={() => setShowMargine((s) => !s)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors max-sm:hidden",
                showMargine
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {showMargine ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {t("Margini")}
            </button>
          )}
        </div>
      </div>

      {companyId && (
        <AbbinaPrezziRst
          companyId={companyId}
          voci={value}
          onChange={onChangeConStorico}
          azioni={
            <>
              {azioniExtra}
              <Button size="sm" variant="outline" className="bg-white" onClick={() => {setTargetPrezzo(null);setGlobalPickerOpen(true);}}>
                <Sparkles className="mr-1 h-3.5 w-3.5 text-orange-500" />{t("Cerca nei listini")}
              </Button>
              <span className="ml-auto flex items-center gap-2">
                <Button variant="outline" size="icon" className="h-9 w-9" title={t("Annulla ultima modifica")} aria-label={t("Annulla ultima modifica")} disabled={!storico.length} onClick={annullaUltimaModifica}>
                  <Undo2 className="h-4 w-4" />
                </Button>
              </span>
            </>
          }
        />
      )}

      {isEmpty ? (
        <EmptyState onAddCapitolo={addCapitolo} onSearch={() => {setTargetPrezzo(null);setGlobalPickerOpen(true);}} />
      ) : (
        <div className="space-y-3">
          {capitoli.map((cap, idx) => (
            // Chiave stabile (vedi chiaviCapitoli): il nome si scrive dentro la
            // sezione e si applica all'uscita dal campo, senza rimontarla.
            <CapitoloSection
              key={chiavi[idx]}
              nome={cap.nome}
              voci={cap.voci}
              accentIndex={idx}
              progettoId={progettoId}
              companyId={companyId}
              showMargine={showMargine}
              conCosti={puoVedereImpresa}
              confronti={confrontiPerVoce}
              onChange={(next) => replaceCapitoloVoci(cap.nome, next)}
              onRename={(newName) => renameCapitolo(cap.nome, newName)}
              onDeleteCapitolo={() => deleteCapitolo(cap.nome)}
            />
          ))}

          <Button
            variant="outline"
            onClick={addCapitolo}
            className="w-full gap-1.5 border-dashed text-muted-foreground hover:border-orange-300 hover:text-orange-700"
          >
            <Plus className="h-4 w-4" /> {t("Aggiungi capitolo")}
          </Button>
        </div>
      )}

      {/* Prezzo di zona: il verdetto sull'intero preventivo (non è un totale: resta qui, sotto il computo). */}
      {nVoci > 0 && (
        <div className="max-sm:hidden">
          <PrezzoDiZonaRiepilogo
            riepilogo={prezzoDiZona.riepilogo}
            fonteLabel={prezzoDiZona.fonteLabel}
            regione={prezzoDiZona.regione}
            isLoading={prezzoDiZona.isLoading}
            indisponibile={prezzoDiZona.indisponibile}
            compatto
          />
        </div>
      )}

      {(!riepilogo.totaleCompleto||!!riepilogo.errors.length||puoVedereImpresa&&(!!riepilogo.vociCostoAperto||!!riepilogo.costiIndicativi))&&<details className="rounded-lg border border-border text-sm">
        <summary className="cursor-pointer px-3 py-2 font-medium text-muted-foreground">{t("Riepilogo economico")}</summary>
        <div className="px-3 pb-3"><RiepilogoProgressivo riepilogo={riepilogo} vediCosti={puoVedereImpresa}/></div>
      </details>}
      {/* Picker globale */}
      <AddVocePicker
        open={globalPickerOpen}
        onOpenChange={open=>{setGlobalPickerOpen(open);if(!open)setTargetPrezzo(null);}}
        onPick={handleGlobalPick}
      vociPresenti={value.map((v) => v.descrizione)}
        capitoliComputo={capitoli.map((c) => c.nome)}
      />
    </div></ProgressionePreventivoProvider>
  );
}

/** Empty-state premium e guidato. */
function EmptyState({ onAddCapitolo, onSearch }: { onAddCapitolo: () => void; onSearch: () => void }) {
  const t = useT();
  return (
    // Telefono: due bottoni e basta (via icona grande e spiegazione).
    <div className="rounded-2xl border border-dashed border-border bg-gradient-to-b from-muted/30 to-transparent px-6 py-10 text-center max-sm:px-3 max-sm:py-4">
      <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-50 text-orange-500 max-sm:hidden">
        <Calculator className="h-7 w-7" />
      </div>
      <h3 className="text-base font-semibold text-slate-900 max-sm:text-sm">{t("Costruisci il computo")}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground max-sm:hidden">
        {t("Organizza il lavoro in capitoli (Demolizioni, Impianti, Finiture…) e pesca le voci dai tuoi listini: lavorazioni, prodotti e manodopera. Tutto si somma in tempo reale.")}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2 max-sm:mt-3 max-sm:flex-nowrap">
        <Button onClick={onAddCapitolo} className="gap-1.5 bg-orange-500 hover:bg-orange-600 max-sm:flex-1 max-sm:px-2">
          <Plus className="h-4 w-4" /> <span className="max-sm:hidden">{t("Aggiungi capitolo")}</span><span className="sm:hidden">{t("Nuovo capitolo")}</span>
        </Button>
        <Button variant="outline" onClick={onSearch} className="gap-1.5 max-sm:flex-1 max-sm:px-2">
          <Sparkles className="h-4 w-4 text-orange-500" /> <span className="max-sm:hidden">{t("Cerca nei listini")}</span><span className="sm:hidden">{t("Dai listini")}</span>
        </Button>
      </div>
    </div>
  );
}
