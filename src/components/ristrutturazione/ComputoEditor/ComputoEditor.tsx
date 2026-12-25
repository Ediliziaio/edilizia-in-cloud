import { useCompletamentoProgressivo } from '@/hooks/useCompletamentoProgressivo';
import { sostituisciPrezzoDaListino } from "@/lib/preventivi/sostituisciPrezzoDaListino";
import { ProgressionePreventivoProvider, DaCompletarePreventivo, RiepilogoProgressivo } from "@/components/preventivi/ProgressioneVoceEditor";
import { identitaVoceProgressiva, riepilogoProgressivo } from "@/lib/preventivi/progressioneVoce";
/**
 * ComputoEditor — il cuore del verticale: editor del computo metrico.
 *
 * Assembla la tabella a capitoli (`ComputoCapitoliRistrutturazione`, stesso
 * pattern degli altri sette moduli edili) raggruppando le `RstComputoVoce[]`
 * per `capitolo_nome`. I totali non sono qui: li mostra l'anteprima a destra
 * del preventivo (`components/preventivatore`), che si ricalcola a ogni modifica.
 *
 * Contratto: stato controllato `value: RstComputoVoce[]` + `onChange`. I capitoli
 * "vuoti" (creati ma senza voci) non possono vivere nel flat array → li teniamo
 * in uno stato locale di soli NOMI (`emptyCapitoli`) così restano visibili e
 * ordinati finché non ricevono la prima voce.
 */
import { useMemo, useState, useCallback, useRef, useLayoutEffect, type ReactNode } from "react";
import { Calculator, Sparkles, Undo2, Eye, EyeOff, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import type { RstComputoVoce } from "@/types/ristrutturazione";
import { toast } from "sonner";
import { chiaviCapitoli, esitoRinomina, passaChiave } from "@/lib/moduli/capitoliComputo";
import { usePuoVedereImpresa } from "@/components/preventivatore/usePuoVedereImpresa";
import { calcRigaImporto } from "@/lib/ristrutturazione/calcoli";
import AddVocePicker from "./AddVocePicker";
import AbbinaPrezziRst from "./AbbinaPrezziRst";
import ComputoCapitoliRistrutturazione from "./ComputoCapitoliRistrutturazione";
import { pickedToComputoVoce, type PickedVoce } from "./types";
import { usePrezzoDiZona } from "@/hooks/usePrezzoDiZona";
import { useCodiciPrezzarioListino } from "@/hooks/useCodiciPrezzarioListino";
import { PrezzoDiZonaRiepilogo } from "@/components/prezzario/PrezzoDiZonaRiepilogo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { KitNelComputo } from "@/components/listino/KitNelComputo";
import type { AmbitoKit } from "@/lib/listino/ambitoKit";

interface Props {
  value: RstComputoVoce[];
  onChange: (voci: RstComputoVoce[]) => void;
  progettoId: string;
  companyId: string;
  /** Azioni extra da mostrare nella stessa riga del Prezzario (Silvio AI/Importa voci dallo step). */
  azioniExtra?: ReactNode;
  /** Il preventivatore, per proporre i suoi kit (Listino → Kit e pacchetti, «Si usa in»). Assente: niente pulsante «Kit». */
  kitDove?: AmbitoKit;
  /** Proposte sopra le voci (misure e avvisi del passo 2). Scrivono da qui, così «Annulla ultima modifica» le comprende. */
  avvisi?: (cambia: (voci: RstComputoVoce[]) => void) => ReactNode;
}

/** Capitolo derivato (raggruppamento per nome, ordine preservato). */
interface CapitoloGroup {
  nome: string;
  voci: RstComputoVoce[];
}

const DEFAULT_CAPITOLO = "Generale";

export default function ComputoEditor({
  value, onChange, progettoId, companyId, azioniExtra, kitDove, avvisi,
}: Props) {
  const t = useT();
  const { richiestaDato, richiediDato, datoPuntato } = useCompletamentoProgressivo();
  // Costi e margine (per riga) li vede solo chi ha il permesso, come la vista «Impresa» dell'anteprima.
  const puoVedereImpresa = usePuoVedereImpresa();
  const [showMargine, setShowMargine] = useState(false);
  const [globalPickerOpen, setGlobalPickerOpen] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [targetPrezzo, setTargetPrezzo] = useState<string|null>(null);
  // Capitoli creati ma ancora senza voci (solo nomi, ordine d'inserimento).
  const [emptyCapitoli, setEmptyCapitoli] = useState<string[]>([]);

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

  /** "Voce libera" dal footer del capitolo (stile Computo metrico): aggiunge una riga vuota. */
  const addVoceLibera = useCallback(
    (capitolo: string) => {
      const draft = pickedToComputoVoce(
        { descrizione: "", unita_misura: "cad", prezzo_unitario: 0, costo_materiali: 0, costo_manodopera: 0 },
        { progetto_id: progettoId, company_id: companyId, capitolo_nome: capitolo, ordine: value.length },
      );
      setEmptyCapitoli((prev) => prev.filter((n) => n !== capitolo));
      onChangeConStorico([...value, draft].map((v, i) => ({ ...v, ordine: i })));
      return draft.id;
    },
    [value, onChangeConStorico, progettoId, companyId],
  );

  const totaleLavori = value.reduce((s, v) => s + (v.opzionale ? 0 : calcRigaImporto(v) ?? 0), 0);
  const vociProgressive=value.map(v=>({id:identitaVoceProgressiva(v),nome:v.descrizione,progressione:v.progressione_dati}));
  const riepilogo=riepilogoProgressivo(value.filter(v=>!v.opzionale).map(v=>({id:identitaVoceProgressiva(v),quantita:v.quantita,prezzo:v.prezzo_unitario,costoUnitario:v.costo_materiali==null||v.costo_manodopera==null?null:v.costo_materiali+v.costo_manodopera,scontoPct:v.sconto_pct,progressione:v.progressione_dati})));
  return (
    <ProgressionePreventivoProvider value={{voci:vociProgressive,vediCosti:puoVedereImpresa,richiestaDato,datoPuntato,onListino:id=>{setTargetPrezzo(id);setGlobalPickerOpen(true);}}}><div className="min-w-0 space-y-3">
      {/* Toolbar — una sola riga: titolo + totale a sinistra, "Da completare" a destra. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-orange-600 max-sm:hidden">
            <Calculator className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">{t("Lavorazioni")}</h3>
          <p className="text-xs text-slate-500">
            {nVoci} {nVoci === 1 ? t("voce") : t("voci")}
            {!!nVoci && <> · {t("Totale lavori")} <strong className="text-slate-800">{formatCurrency(totaleLavori)}</strong></>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DaCompletarePreventivo documento={t("Preventivo")+" "+progettoId} voci={vociProgressive} vediCosti={puoVedereImpresa} onApri={richiediDato}/>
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
              {kitDove && (
                <Button size="sm" variant="outline" className="bg-white" onClick={() => setKitOpen(true)}>
                  <Package className="mr-1 h-3.5 w-3.5 text-orange-500" />{t("Kit")}
                </Button>
              )}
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

      {avvisi?.(onChangeConStorico)}

      <ComputoCapitoliRistrutturazione
        value={value}
        onChange={onChangeConStorico}
        emptyCapitoli={emptyCapitoli}
        onCapitoli={setEmptyCapitoli}
        onRename={renameCapitolo}
        onEliminaCapitolo={deleteCapitolo}
        onAdd={addVoceLibera}
        progettoId={progettoId}
        companyId={companyId}
        conCosti={puoVedereImpresa}
        showMargine={showMargine}
      />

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
      {kitDove && (
        <KitNelComputo
          open={kitOpen}
          onOpenChange={setKitOpen}
          dove={kitDove}
          onAggiungi={(voci, kit) => {
            // Un capitolo col nome del kit; lo sconto del kit va su ogni riga.
            const sconto = Math.min(Math.max(Number(kit.sconto_bundle_pct) || 0, 0), 100);
            const nuove = voci.map((picked, n) => ({
              ...pickedToComputoVoce(picked, { progetto_id: progettoId, company_id: companyId, capitolo_nome: kit.nome, ordine: value.length + n }),
              sconto_pct: sconto,
            }));
            onChangeConStorico([...value, ...nuove].map((v, i) => ({ ...v, ordine: i })));
            toast.success(t("Kit «{nome}»: {n} voci aggiunte al computo", { nome: kit.nome, n: nuove.length }));
          }}
        />
      )}
    </div></ProgressionePreventivoProvider>
  );
}
