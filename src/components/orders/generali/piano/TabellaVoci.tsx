// src/components/orders/generali/piano/TabellaVoci.tsx
// Le voci del piano come un foglio di calcolo: costi sopra, ricavi sotto, margine in fondo
// (18/12/2026, richiesta di URBAN VISION: prima quello che si spende, poi quello che rientra).
// Colonne: Voce · Mese · Mesi · (Approvato) · Previsto · Fatturato · Pagato · Da pagare ·
// A finire · Stima finale · Differenza sul previsto. Sui ricavi le stesse colonne si leggono
// Fatturato · Incassato · Da incassare. Il fatturato si apre e mostra le righe da cui viene.
// Su una versione approvata cambia solo l'«a finire» (è una stima, non il budget).
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ModificaVocePianoDialog } from "./ModificaVocePianoDialog";
import { Pencil, ChevronRight, Link2, MoreHorizontal, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AgganciaCategorieDialog } from "@/components/orders/generali/piano/AgganciaCategorieDialog";
import {
  CellaDurata,
  CellaImporto,
  CellaMese,
  CellaTesto,
} from "@/components/orders/generali/piano/Celle";
import {
  TONI,
  dataBreve,
  euro,
  euroSegno,
  nomeMese,
  percentoSegno,
  tonoScostamento,
} from "@/components/orders/generali/piano/formato";
import {
  messaggioPiano,
  useAggiungiVoci,
  useEliminaVoce,
  useModificaVoce,
  type ModificaVoce,
} from "@/hooks/useGeneralePiano";
import type {
  FigliaGenerale,
  ModelloGenerale,
} from "@/lib/orders/commesseGenerali";
import {
  CATEGORIE_COSTO,
  CATEGORIE_PIANO,
  CATEGORIE_RICAVO,
  CHIAVI_REALI,
  categorieDelTipo,
  isCategoriaPiano,
  type CategoriaPiano,
  type TipoVoce,
} from "@/lib/orders/generali/pianoCategorie";
import {
  CATEGORIA_VARIANTI,
  type PianoCalcolato,
  type RigaConfronto,
  type RigaReale,
  type TotaliColonne,
  type VocePiano,
} from "@/lib/orders/generali/pianoConti";
import type { CategoriaAzienda } from "@/lib/orders/generali/pianoLettura";
import { cn } from "@/lib/utils";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { ordinaPer, prossimoOrdinamento, type Ordinamento, type ValoreOrdinabile } from "@/lib/tabelle/ordinamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DA_STIMARE, stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { totaliRigheFiltrate } from "@/lib/orders/generali/filtriGrafici";
import { coloreVoce, filtraPerColore, type ColoreVoce } from "@/lib/orders/generali/coloriVoce";
import { BarraColori, ContaColori, ScelteStato, StatoVoceRiga } from "./ColoriVoce";
import { AliquotaVoceRiga, ScelteAliquota, ScrittaConIva, TestoDiCuiIva } from "./IvaPiano";
import { lordoDi, nettoDaLordo } from "@/lib/orders/generali/pianoIva";
import { CATEGORIE_UNITA, categoriaUnita, type CategoriaUnita } from "@/lib/orders/generali/unita";

export interface PropsTabellaVoci {
  generaleId: string;
  modello: ModelloGenerale;
  versioneId: string;
  piano: PianoCalcolato;
  categorieFiltrate?: string[];
  /** Bozza e permesso di modificare: si cambia tutto. */
  modificabile: boolean;
  /** L'a finire si può scrivere anche sull'approvato. */
  aFinireModificabile: boolean;
  /** Si guarda una revisione: c'è la colonna dell'approvato. */
  conApprovato: boolean;
  figlie: FigliaGenerale[];
  categorieAzienda: CategoriaAzienda[];
  onApriRighe: (titolo: string, righe: RigaReale[]) => void;
  /**
   * Interruttore «Con IVA»: `piano` arriva già in lordo; le celle mostrano e accettano il lordo e
   * salvano il netto. I colori restano decisi sul netto.
   */
  conIva?: boolean;
  /** Con l'IVA: quanta ce n'è nella stima finale, sotto il margine. */
  dicuiIva?: { vendite: number; acquisti: number } | null;
}

const nomeFiglia = (f: FigliaGenerale) =>
  f.codice ? `${f.codice} · ${f.nome}` : f.nome;

/** Un importo nella tabella: lo zero non si scrive, si lascia la lineetta. */
const cifra = (n: number | null | undefined) =>
  n === null || n === undefined || Math.abs(n) < 0.005 ? "—" : euro(n);

/** Una riga che dice qualcosa: un previsto, un reale, un a finire scritto a mano, o reale fuori piano. */
export const rigaPiena = (r: RigaConfronto) =>
  !r.voce ||
  r.previsto > 0.005 ||
  Math.abs(r.reale) > 0.005 ||
  (r.aFinireManuale && Math.abs(r.aFinire) > 0.005);

const ORDINE_CATEGORIE: string[] = [...CATEGORIE_RICAVO, ...CATEGORIE_COSTO];
export const nomeCategoria = (c: string) =>
  c === CATEGORIA_VARIANTI ? "Varianti degli acquirenti" : CATEGORIE_PIANO[c as CategoriaPiano]?.nome ?? CHIAVI_REALI[c] ?? c;

export interface GruppoVoci {
  categoria: string;
  /** Nome da mostrare quando il gruppo non è una categoria del piano (le vendite per tipo di unità). */
  nome?: string;
  righe: RigaConfronto[];
  piene: RigaConfronto[];
  vuote: RigaConfronto[];
  daStimare: number;
}

/** Le righe per categoria, nell'ordine delle categorie del piano; quelle sconosciute in fondo. */
export function gruppiPerCategoria(righe: readonly RigaConfronto[]): GruppoVoci[] {
  const mappa = new Map<string, RigaConfronto[]>();
  for (const r of righe) mappa.set(r.categoria, [...(mappa.get(r.categoria) ?? []), r]);
  const posto = (c: string) => {
    const i = ORDINE_CATEGORIE.indexOf(c);
    return i < 0 ? ORDINE_CATEGORIE.length : i;
  };
  return [...mappa.entries()]
    .sort(([a], [b]) => posto(a) - posto(b))
    .map(([categoria, rr]) => ({
      categoria,
      righe: rr,
      piene: rr.filter(rigaPiena),
      vuote: rr.filter((r) => !rigaPiena(r)),
      daStimare: rr.filter((r) => r.voce && stimaMancante(r.voce)).length,
    }));
}

/**
 * Colonne a scelta e ordinamento col clic sulla testa (07/12/2026, richiesta di Florin: «fai lo
 * stesso anche nel piano economico», come nei costi e negli incassi). «Voce» e il menu restano
 * sempre; le altre si spengono e si spostano. L'ordine vale dentro ogni gruppo, e i gruppi si
 * mettono in fila coi loro totali: ricavi, costi e margine restano dove sono.
 */
export type ChiaveColonnaPiano =
  | "mese" | "mesi" | "approvato" | "previsto" | "reale" | "pagato" | "da_pagare" | "a_finire" | "stima" | "scostamento";

/** Le colonne senza un totale: nelle righe di gruppo e di totale si uniscono all'etichetta. */
const SENZA_TOTALE: ReadonlySet<string> = new Set(["mese", "mesi"]);

/** Il valore con cui si ordina una voce. */
function valoreVoce(r: RigaConfronto, k: string): ValoreOrdinabile {
  switch (k) {
    case "voce": return r.etichetta;
    case "mese": return r.voce?.mese ?? null;
    case "mesi": return r.voce?.durataMesi ?? null;
    case "approvato": return r.approvato;
    case "previsto": return r.previsto;
    case "reale": return r.reale;
    case "pagato": return r.pagato;
    case "da_pagare": return r.daPagare;
    case "a_finire": return r.aFinire;
    case "stima": return r.stima;
    case "scostamento": return r.scostamento;
    default: return null;
  }
}

/** Il valore con cui si ordina un gruppo: il nome o il suo totale; per mese e mesi resta com'è. */
function valoreGruppo(g: GruppoVoci, k: string, nome: string): ValoreOrdinabile {
  if (k === "voce") return nome;
  if (SENZA_TOTALE.has(k)) return null;
  const t = totaliRigheFiltrate(g.righe);
  return k === "approvato" ? t.approvato : k === "previsto" ? t.previsto :  k === "reale" ? t.reale
    : k === "pagato" ? t.pagato : k === "da_pagare" ? t.daPagare
    : k === "a_finire" ? t.aFinire : k === "stima" ? t.stima : k === "scostamento" ? t.scostamento : null;
}

/**
 * Le celle di una riga che comincia con un'etichetta (gruppo, totale, reale fuori piano): mese e
 * mesi subito dopo la voce si uniscono all'etichetta, come prima; spostati altrove restano vuoti.
 */
function celleConEtichetta(
  vis: readonly ChiaveColonnaPiano[],
  etichetta: (colSpan: number) => ReactNode,
  celle: Partial<Record<ChiaveColonnaPiano, ReactNode>>,
) {
  let unite = 0;
  while (unite < vis.length && SENZA_TOTALE.has(vis[unite])) unite++;
  return [
    <Fragment key="__etichetta">{etichetta(1 + unite)}</Fragment>,
    ...vis.slice(unite).map((k) => <Fragment key={k}>{celle[k] ?? <td />}</Fragment>),
  ];
}

/** La differenza sul previsto: l'importo col segno e, accanto, quanto pesa sul previsto. */
function Differenza({ scostamento, previsto }: { scostamento: number; previsto: number }) {
  if (Math.abs(scostamento) < 0.5) return <>—</>;
  const pct = Math.abs(previsto) >= 0.5 ? percentoSegno(scostamento / Math.abs(previsto)) : null;
  return <>{euroSegno(scostamento)}{pct && <span className="ml-1 text-[11px] font-normal opacity-80">{pct}</span>}</>;
}

/** L'ultima data di pagamento fra le righe di una voce: «Ultimo pagamento il …». */
const ultimoPagamento = (righe: readonly RigaReale[]) =>
  righe.map((x) => x.pagatoIl ?? "").filter(Boolean).sort().pop() ?? null;

function TestoTesta({ testo, tono, aiuto }: { testo: string; tono?: keyof typeof TONI; aiuto?: string }) {
  const contenuto = (
    <span className="inline-flex items-center gap-1.5">
      {tono && <span className={cn("h-2 w-2 shrink-0 rounded-full", TONI[tono].punto)} aria-hidden="true" />}
      {testo}
    </span>
  );
  if (!aiuto) return contenuto;
  return (
    <Tooltip>
      <TooltipTrigger asChild><span className="cursor-help">{contenuto}</span></TooltipTrigger>
      <TooltipContent className="max-w-xs">{aiuto}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Le vendite di un'operazione immobiliare per tipo di unità (07/12/2026): su Via Callimaco 28 i
 * ricavi erano 26 righe una sotto l'altra (7 unità, 16 posti auto, 3 posti moto) prima di
 * arrivare ai costi. Si raggruppano come i costi: unità, box e posti auto, posti moto, cantine.
 */
export function gruppiRicavi(righe: readonly RigaConfronto[]): GruppoVoci[] {
  const gruppi = gruppiPerCategoria(righe);
  return gruppi.flatMap((g) => {
    if (g.categoria !== "vendite" || g.righe.length < 6) return [g];
    const perTipo = new Map<CategoriaUnita, RigaConfronto[]>();
    for (const r of g.righe) {
      const c = categoriaUnita({ tipologia: null, sigla: r.voce?.descrizione ?? "" });
      perTipo.set(c, [...(perTipo.get(c) ?? []), r]);
    }
    if (perTipo.size < 2) return [g];
    return [...perTipo.entries()]
      .sort(([a], [b]) => CATEGORIE_UNITA[a].ordine - CATEGORIE_UNITA[b].ordine)
      .map(([c, rr]) => ({
        categoria: `vendite:${c}`,
        nome: CATEGORIE_UNITA[c].nome,
        righe: rr,
        piene: rr.filter(rigaPiena),
        vuote: rr.filter((r) => !rigaPiena(r)),
        daStimare: rr.filter((r) => r.voce && stimaMancante(r.voce)).length,
      }));
  });
}

/** Un gruppo si apre da solo se ha qualcosa da guardare: voci da stimare o uno scostamento. */
// Si apre da solo un gruppo con voci da stimare o con uno scostamento che pesa: almeno 5.000 €
// o il 10% del suo previsto (07/12/2026). Con «qualsiasi scostamento» Costruzione si apriva
// con 29 righe per 1.300 € su 745.000; gli scostamenti piccoli restano nelle schede sopra.
const gruppoDaGuardare = (g: GruppoVoci) => {
  if (g.daStimare > 0) return true;
  const t = totaliRigheFiltrate(g.righe);
  const scarto = Math.abs(t.scostamento);
  return scarto >= 5000 || (scarto >= 0.5 && scarto >= Math.abs(t.previsto) * 0.1);
};

export function TabellaVoci(p: PropsTabellaVoci) {
  const tr = useT();
  const { piano, modificabile, conApprovato, figlie } = p;
  const conFiglie = figlie.length > 0;
  // Niente più colonne «Categoria» e «Commessa» (07/12/2026): ripetevano il nome del gruppo e
  // «Tutte» su ogni riga. Si cambiano dal menu della voce.
  const teste = useMemo(() => {
    const x: Record<string, { testo: string; tono?: keyof typeof TONI; aiuto?: string; className?: string; destra?: boolean }> = {
      voce: { testo: tr("Voce"), className: "min-w-[15rem] px-3" },
      mese: { testo: tr("Mese"), className: "min-w-[6.5rem]", aiuto: tr("Il mese in cui il denaro entra o esce. Serve al flusso di cassa e al rendimento.") },
      mesi: { testo: tr("Mesi"), className: "w-14", destra: true, aiuto: tr("Su quanti mesi si divide l'importo, in parti uguali.") },
      approvato: { testo: tr("Approvato"), destra: true, aiuto: tr("L'importo nella versione approvata, per confronto.") },
      previsto: { testo: tr("Previsto"), tono: "previsto", destra: true, aiuto: tr("L'importo scritto nel piano per questa voce.") },
      reale: { testo: tr("Fatturato"), tono: "reale", destra: true, aiuto: p.conIva
        ? tr("Costi e fatture già registrati sulla generale e sulle sue commesse, con l'IVA dei documenti. Tocca il numero per vedere le righe.")
        : tr("Costi e fatture già registrati sulla generale e sulle sue commesse, al netto dell'IVA. Tocca il numero per vedere le righe.") },
      pagato: { testo: tr("Pagato"), tono: "pagato", destra: true, aiuto: tr("Quanto del fatturato è già uscito dalla banca. Sui ricavi è l'incassato.") },
      da_pagare: { testo: tr("Da pagare"), tono: "daPagare", destra: true, aiuto: tr("Fatturato meno pagato: quello che resta da pagare. Sui ricavi è quanto resta da incassare.") },
      a_finire: { testo: tr("A finire"), tono: "aFinire", destra: true, aiuto: tr("Quello che deve ancora arrivare in fattura. Vuoto = previsto meno fatturato; scrivilo tu se sai che sarà diverso.") },
      stima: { testo: tr("Stima finale"), tono: "stima", destra: true, aiuto: tr("Quanto sarà alla fine: fatturato più a finire.") },
      scostamento: { testo: tr("Differenza sul previsto"), destra: true, aiuto: tr("Stima finale meno previsto, in euro e in percentuale. Sui costi il più è una spesa in più, sui ricavi un guadagno in più.") },
    };
    return x;
  }, [tr, p.conIva]);
  const forma = useMemo<ColonnaTabella[]>(() => [
    { chiave: "voce", etichetta: tr("Voce"), fissa: true, ancorata: "inizio" },
    { chiave: "mese", etichetta: tr("Mese") },
    { chiave: "mesi", etichetta: tr("Mesi") },
    ...(conApprovato ? [{ chiave: "approvato", etichetta: tr("Approvato") }] : []),
    { chiave: "previsto", etichetta: tr("Previsto") },
    { chiave: "reale", etichetta: tr("Fatturato") },
    { chiave: "pagato", etichetta: tr("Pagato") },
    { chiave: "da_pagare", etichetta: tr("Da pagare") },
    { chiave: "a_finire", etichetta: tr("A finire") },
    { chiave: "stima", etichetta: tr("Stima finale") },
    { chiave: "scostamento", etichetta: tr("Differenza sul previsto") },
    { chiave: "azioni", etichetta: tr("Azioni"), fissa: true, ancorata: "fine" },
  ], [tr, conApprovato]);
  const scelta = useColonneTabella("piano_voci", forma);
  // Le colonne fra «Voce» e il menu, nell'ordine scelto.
  const vis = scelta.colonne
    .map((c) => c.chiave)
    .filter((k): k is ChiaveColonnaPiano => k !== "voce" && k !== "azioni");
  const colonne = vis.length + 2;
  const [ordinamento, setOrdinamento] = useState<Ordinamento | null>(null);
  const ordinaVoci = (rr: RigaConfronto[]) => ordinaPer(rr, ordinamento, valoreVoce);
  const ordinaGruppi = (gg: GruppoVoci[]) =>
    ordinamento && !SENZA_TOTALE.has(ordinamento.chiave)
      ? ordinaPer(gg, ordinamento, (g, k) => valoreGruppo(g, k, tr(g.nome ?? nomeCategoria(g.categoria))))
      : gg;
  const aggiungi = useAggiungiVoci(p.generaleId, p.versioneId);
  const [aggancia, setAggancia] = useState<VocePiano | null>(null);
  const modifica = useModificaVoce(p.generaleId, p.versioneId);
  // Gruppi aperti o chiusi a mano. Senza scelta (07/12/2026) i gruppi partono chiusi con i loro
  // totali, e si apre da solo chi ha voci da stimare o uno scostamento: prima erano tutti aperti,
  // 115 righe e 435 campi per arrivare in fondo.
  const [aperti, setAperti] = useState<Record<string, boolean>>({});
  const [colori, setColori] = useState<ColoreVoce[]>([]);
  // Gruppi in cui si vedono anche le voci senza importo.
  const [conVuote, setConVuote] = useState<Record<string, boolean>>({});
  // Altre colonne a destra (07/12/2026): su schermi stretti «Stima finale» restava tagliata e non
  // si capiva che la tabella scorre. Una sfumatura con «scorri» lo dice, e sparisce in fondo.
  const scorrevole = useRef<HTMLDivElement>(null);
  const [altroADestra, setAltroADestra] = useState(false);
  const misura = useCallback(() => {
    const el = scorrevole.current;
    if (el) setAltroADestra(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);
  useEffect(() => {
    const el = scorrevole.current;
    if (!el) return;
    misura();
    if (typeof ResizeObserver === "undefined") return;
    const osserva = new ResizeObserver(misura);
    osserva.observe(el);
    return () => osserva.disconnect();
  }, [misura]);

  const nuovaVoce = (
    tipo: TipoVoce,
    categoria?: CategoriaPiano,
    descrizione?: string,
    modello?: VocePiano,
  ) => {
    const cat: CategoriaPiano =
      categoria ??
      (tipo === "ricavo"
        ? p.modello === "appalto"
          ? "lavori"
          : "vendite"
        : "altri_costi");
    if (tipo === "costo") {
      const chiave = `costo:${cat}`;
      setAperti(x => ({ ...x, [chiave]: true }));
      setConVuote(x => ({ ...x, [chiave]: true }));
    }
    aggiungi.mutate(
      [
        {
          tipo,
          categoria: cat,
          descrizione: descrizione ?? "",
          importo: 0,
          mese: modello ? modello.mese : piano.oggi,
          durataMesi: modello?.durataMesi ?? 1,
          ...(modello ? {nota: DA_STIMARE, figliaId: modello.figliaId} : {}),
        },
      ],
      { onError: (e) => toast.error(messaggioPiano(e, "la voce")) },
    );
  };

  const sezione = (
    tipo: TipoVoce,
    righe: RigaConfronto[],
    totali: TotaliColonne,
  ) => (
    <tbody className="divide-y border-b">
      <tr
        className={`generale-plan-group generale-plan-group--${tipo} bg-muted/40`}
      >
        {/* Sui ricavi le colonne cambiano nome: lo dice la riga che apre la sezione. */}
        {tipo === "ricavo" && celleConEtichetta(vis, (colSpan) => (
          <th colSpan={colSpan} scope="rowgroup" className="px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tr("Ricavi")}
          </th>
        ), {
          pagato: <td className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">{tr("Incassato")}</td>,
          da_pagare: <td className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">{tr("Da incassare")}</td>,
        })}
        {tipo === "ricavo" && <td />}
        {tipo === "costo" && <th
          colSpan={colonne}
          scope="rowgroup"
          className="px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {tr("Costi")}
          {modificabile && tipo === "costo" && (
            <select className="ml-3 max-w-56 rounded border bg-background p-1 text-xs font-normal normal-case" aria-label="Aggiungi costo per categoria"
              disabled={aggiungi.isPending} value="" onChange={e => {
                const categoria = CATEGORIE_COSTO.find(c => c === e.target.value);
                if (categoria) nuovaVoce("costo", categoria);
              }}>
              <option value="" disabled>+ Aggiungi per categoria</option>
              {CATEGORIE_COSTO.filter(c => !p.categorieFiltrate?.length || p.categorieFiltrate.includes(c)).map(c =>
                <option key={c} value={c}>{tr(nomeCategoria(c))}</option>)}
            </select>
          )}
        </th>}
      </tr>
      {righe.length === 0 && (
        <tr>
          <td
            colSpan={colonne}
            className="px-3 py-3 text-sm text-muted-foreground"
          >
            {tipo === "ricavo"
              ? tr("Nessun ricavo nel piano: aggiungi quanto pensi di incassare e quando.")
              : tr("Nessun costo nel piano.")}
          </td>
        </tr>
      )}
      {ordinaGruppi(tipo === "ricavo" ? gruppiRicavi(righe) : gruppiPerCategoria(righe)).map((g, _i, tutti) => {
        const chiave = `${tipo}:${g.categoria}`;
        // Un gruppo solo (i ricavi di un'operazione con poche vendite): niente intestazione.
        const conTesta = tutti.length > 1;
        const aperto = !conTesta || (aperti[chiave] ?? (colori.length > 0 || gruppoDaGuardare(g)));
        const vuoteVisibili = conVuote[chiave] ?? false;
        const riga = (r: RigaConfronto, vuota = false) => (
          <RigaVoce
            key={r.chiave}
            r={r}
            {...p}
            vis={vis}
            pagatoNoto={pagatoNoto}
            vuota={vuota}
            conFiglie={conFiglie}
            onAggancia={setAggancia}
            onNuovaDaFuori={nuovaVoce}
          />
        );
        return [
          conTesta && (
            <RigaGruppo
              key={`testa:${chiave}`}
              gruppo={g}
              aperto={aperto}
              onApri={() => setAperti((x) => ({ ...x, [chiave]: !aperto }))}
              vis={vis}
              pagatoNoto={pagatoNoto}
              tipo={tipo}
            />
          ),
          aperto && modificabile && tipo === "costo" && CATEGORIE_COSTO.some(c => c === g.categoria) && (
            <tr key={`aggiunta:${chiave}`}>
              <td colSpan={colonne}>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs font-medium" disabled={aggiungi.isPending}
                  onClick={() => nuovaVoce("costo", g.categoria as CategoriaPiano)}>
                  <Plus className="mr-1 size-4" /> {tr("Aggiungi voce in {categoria}", { categoria: nomeCategoria(g.categoria) })}
                </Button>
              </td>
            </tr>
          ),
          ...(aperto ? ordinaVoci(g.piene).map((r) => riga(r)) : []),
          aperto && g.vuote.length > 0 && (
            <tr key={`vuote:${chiave}`} className="generale-plan-empty-toggle">
              <td colSpan={colonne}>
                <button
                  type="button"
                  aria-expanded={vuoteVisibili}
                  onClick={() => setConVuote((x) => ({ ...x, [chiave]: !vuoteVisibili }))}
                >
                  <ChevronRight aria-hidden="true" />
                  {vuoteVisibili
                    ? tr(g.vuote.length === 1 ? "Nascondi {n} voce senza importo" : "Nascondi {n} voci senza importo", { n: g.vuote.length })
                    : tr(g.vuote.length === 1 ? "Mostra {n} voce senza importo" : "Mostra {n} voci senza importo", { n: g.vuote.length })}
                  {g.daStimare > 0 && !vuoteVisibili && (
                    <span className="generale-plan-pill">{tr("{n} da stimare", { n: g.daStimare })}</span>
                  )}
                </button>
              </td>
            </tr>
          ),
          ...(aperto && vuoteVisibili ? ordinaVoci(g.vuote).map((r) => riga(r, true)) : []),
        ];
      })}
      {modificabile && !p.categorieFiltrate?.length && (
        <tr>
          <td colSpan={colonne} className="px-2 py-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => nuovaVoce(tipo)}
              disabled={aggiungi.isPending}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />{" "}
              {tipo === "ricavo" ? tr("Aggiungi un ricavo") : tr("Aggiungi un costo")}
            </Button>
          </td>
        </tr>
      )}
      {tipo === "ricavo" && pagatoNoto && !colori.length && Math.abs(piano.confronto.anticipi ?? 0) > 0.005 && (
        <tr className="text-muted-foreground">
          {celleConEtichetta(vis, (colSpan) => (
            <td className="px-3 py-1.5 italic" colSpan={colSpan}>{tr("Caparre e acconti di unità non ancora rogitate")}</td>
          ), {
            pagato: <td className="px-2 py-1 text-right tabular-nums">{euro(piano.confronto.anticipi)}</td>,
          })}
          <td />
        </tr>
      )}
      <RigaTotale
        pagatoNoto={pagatoNoto}
        etichetta={
          tipo === "ricavo"
            ? colori.length ? tr("Totale ricavi filtrati") : tr("Totale ricavi")
            : p.categorieFiltrate?.length || colori.length
              ? tr("Totale costi filtrati")
              : tr("Totale costi")
        }
        t={totali}
        tipo={tipo}
        vis={vis}
      />
    </tbody>
  );

  const pagatoNoto = piano.pagatoNoto !== false;
  const { totali } = piano.confronto;
  const filtro = p.categorieFiltrate ?? [];
  const costiCategoria = filtro.length
    ? piano.confronto.costi.filter((r) => filtro.includes(r.categoria))
    : piano.confronto.costi;
  // Il filtro per colore si somma a quello per categoria; coi colori scelti i gruppi si aprono.
  const costi = filtraPerColore(costiCategoria, colori);
  const ricavi = filtraPerColore(piano.confronto.ricavi, colori);
  const filtrata = filtro.length > 0 || colori.length > 0;
  return (
    <TooltipProvider delayDuration={300}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <BarraColori costi={costiCategoria} ricavi={filtro.length ? [] : piano.confronto.ricavi} attivi={colori} onCambia={setColori} />
        {p.conIva && <ScrittaConIva />}
        <div className="ml-auto max-sm:hidden"><SceltaColonne colonne={scelta} /></div>
      </div>
      <div className="relative">
      <div ref={scorrevole} onScroll={misura} className="generale-plan-table overflow-x-auto rounded-lg border bg-card" role="region" aria-label={tr("Voci del piano")} tabIndex={0}>
        <table className="w-full min-w-[76rem] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              {scelta.colonne.map((c) => {
                if (c.chiave === "azioni") {
                  return (
                    <th key="azioni" className="w-10 px-1">
                      <span className="sr-only">{tr("Azioni")}</span>
                    </th>
                  );
                }
                const h = teste[c.chiave];
                return (
                  <TestaOrdinabile
                    key={c.chiave}
                    chiave={c.chiave}
                    etichetta={<TestoTesta testo={h.testo} tono={h.tono} aiuto={h.aiuto} />}
                    destra={h.destra}
                    ordinamento={ordinamento}
                    onOrdina={(k) => setOrdinamento((o) => prossimoOrdinamento(o, k))}
                    className={cn("whitespace-nowrap px-2 py-2 font-medium", h.className)}
                  />
                );
              })}
            </tr>
          </thead>
          {sezione(
            "costo",
            costi,
            filtrata ? totaliRigheFiltrate(costi) : totali.costi,
          )}
          {!filtro.length &&
            sezione("ricavo", ricavi, colori.length ? totaliRigheFiltrate(ricavi) : totali.ricavi)}
          {!filtrata && (
            <tfoot>
              <RigaTotale
                etichetta={tr("Margine")}
                // Niente venduto: il «margine reale» sarebbe tutta la spesa in negativo (07/12/2026,
                // −739.837 € su Via Callimaco 28). Come nelle altre schede: si calcola quando si vende.
                t={totali.ricavi.reale > 0.005 ? totali.margine : { ...totali.margine, reale: null }}
                pagatoNoto={pagatoNoto && totali.ricavi.reale > 0.005}
                notaReale={totali.ricavi.reale > 0.005 ? undefined : tr("si calcola quando si vende")}
                tipo="margine"
                vis={vis}
                forte
              />
              {p.conIva && p.dicuiIva && (
                <tr className="generale-iva-dicui">
                  <td colSpan={scelta.colonne.length} className="px-3 pb-2 text-right">
                    <TestoDiCuiIva vendite={p.dicuiIva.vendite} acquisti={p.dicuiIva.acquisti} />
                  </td>
                </tr>
              )}
            </tfoot>
          )}
        </table>
        <p className="border-t px-3 py-1.5 text-[11px] leading-snug text-muted-foreground">
          {tr("Fatturato = già registrato · Pagato = già uscito o entrato in banca · A finire = deve ancora arrivare in fattura · Stima finale = fatturato + a finire")}
          {p.conIva && <> · {tr("Con IVA: fatturato e pagato dai documenti; previsto e a finire con l'aliquota della voce (senza aliquota, uguali al netto). I colori si decidono sempre senza IVA.")}</>}
        </p>
        {piano.confronto.vociTolte.length > 0 && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {tr("Rispetto all'approvato questa revisione toglie:")}{" "}
            {piano.confronto.vociTolte
              .map(
                (v) =>
                  `${v.descrizione || tr(CATEGORIE_PIANO[v.categoria].nome)} (${euro(v.importo)})`,
              )
              .join(", ")}
            .
          </p>
        )}
        {aggancia && (
          <AgganciaCategorieDialog
            voce={aggancia}
            categorie={p.categorieAzienda}
            onClose={() => setAggancia(null)}
            onSalva={(categorieCosto) =>
              modifica.mutate(
                { id: aggancia.id, modifica: { categorieCosto } },
                {
                  onSuccess: () => {
                    toast.success(
                      tr("Categorie agganciate: il fatturato è stato riclassificato"),
                    );
                    setAggancia(null);
                  },
                  onError: (e) => toast.error(messaggioPiano(e, "la voce")),
                },
              )
            }
          />
        )}
      </div>
      {altroADestra && (
        <div aria-hidden="true" className="generale-plan-scorri pointer-events-none absolute inset-y-px right-px z-10 flex w-20 items-center justify-end rounded-r-lg pr-2">
          <span className="whitespace-nowrap rounded-full border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm">{tr("scorri →")}</span>
        </div>
      )}
      </div>
    </TooltipProvider>
  );
}

function RigaTotale({
  etichetta,
  t,
  tipo,
  vis,
  forte,
  notaReale,
  pagatoNoto,
}: {
  pagatoNoto: boolean;
  etichetta: string;
  /** Il reale può mancare (null): si scrive «—». */
  t: Omit<TotaliColonne, "reale"> & { reale: number | null };
  notaReale?: string;
  tipo: TipoVoce | "margine";
  vis: readonly ChiaveColonnaPiano[];
  forte?: boolean;
}) {
  return (
    <tr
      className={cn("bg-muted/30 font-medium", forte && "border-t-2 text-base")}
    >
      {celleConEtichetta(vis, (colSpan) => (
        <td className="px-3 py-2" colSpan={colSpan}>
          {etichetta}
        </td>
      ), {
        approvato: <td className="px-2 py-2 text-right tabular-nums">{euro(t.approvato)}</td>,
        previsto: <td className="px-2 py-2 text-right tabular-nums">{cifra(t.previsto)}</td>,
        reale: (
          <td className={cn("px-2 py-2 text-right tabular-nums", TONI.reale.testo)} title={notaReale}>
            {t.reale === null ? <span className="text-muted-foreground">—</span> : cifra(t.reale)}
          </td>
        ),
        pagato: <td className="px-2 py-2 text-right tabular-nums">{pagatoNoto ? cifra(t.pagato) : "—"}</td>,
        da_pagare: <td className={cn("px-2 py-2 text-right tabular-nums", TONI.daPagare.testo)}>{pagatoNoto ? cifra(t.daPagare) : "—"}</td>,
        a_finire: <td className={cn("px-2 py-2 text-right tabular-nums", TONI.aFinire.testo)}>{cifra(t.aFinire)}</td>,
        stima: <td className="px-2 py-2 text-right tabular-nums font-semibold">{cifra(t.stima)}</td>,
        scostamento: (
          <td className={cn("whitespace-nowrap px-2 py-2 text-right tabular-nums", tonoScostamento(t.scostamento, tipo))}>
            <Differenza scostamento={t.scostamento} previsto={t.previsto} />
          </td>
        ),
      })}
      <td />
    </tr>
  );
}

/** L'intestazione di una categoria: nome, quante voci, e i totali del gruppo. Si apre e si chiude. */
function RigaGruppo({
  gruppo,
  aperto,
  onApri,
  vis,
  tipo,
  pagatoNoto,
}: {
  pagatoNoto: boolean;
  gruppo: GruppoVoci;
  aperto: boolean;
  onApri: () => void;
  vis: readonly ChiaveColonnaPiano[];
  tipo: TipoVoce;
}) {
  const tr = useT();
  const t = totaliRigheFiltrate(gruppo.righe);
  const n = gruppo.righe.length;
  return (
    <tr className="generale-plan-cat" data-aperto={aperto || undefined}>
      {celleConEtichetta(vis, (colSpan) => (
        <th scope="rowgroup" colSpan={colSpan} className="text-left">
          <button type="button" aria-expanded={aperto} onClick={onApri}>
            <ChevronRight aria-hidden="true" />
            <span className="generale-plan-cat-name">{tr(gruppo.nome ?? nomeCategoria(gruppo.categoria))}</span>
            <span className="generale-plan-cat-count">
              {tr(n === 1 ? "{n} voce" : "{n} voci", { n })}
            </span>
            {gruppo.daStimare > 0 && (
              <span className="generale-plan-pill">{tr("{n} da stimare", { n: gruppo.daStimare })}</span>
            )}
            {!aperto && <ContaColori righe={gruppo.righe} />}
          </button>
        </th>
      ), {
        approvato: <td className="text-right tabular-nums">{cifra(t.approvato)}</td>,
        previsto: <td className="text-right tabular-nums">{cifra(t.previsto)}</td>,
        reale: <td className={cn("text-right tabular-nums", TONI.reale.testo)}>{cifra(t.reale)}</td>,
        pagato: <td className="text-right tabular-nums">{pagatoNoto ? cifra(t.pagato) : "—"}</td>,
        da_pagare: <td className={cn("text-right tabular-nums", TONI.daPagare.testo)}>{pagatoNoto ? cifra(t.daPagare) : "—"}</td>,
        a_finire: <td className={cn("text-right tabular-nums", TONI.aFinire.testo)}>{cifra(t.aFinire)}</td>,
        stima: <td className="text-right tabular-nums font-semibold">{cifra(t.stima)}</td>,
        scostamento: (
          <td className={cn("whitespace-nowrap text-right tabular-nums", tonoScostamento(t.scostamento, tipo))}>
            <Differenza scostamento={t.scostamento} previsto={t.previsto} />
          </td>
        ),
      })}
      <td />
    </tr>
  );
}

function RigaVoce({
  r,
  vis,
  pagatoNoto,
  vuota = false,
  conFiglie,
  onAggancia,
  onNuovaDaFuori,
  ...p
}: PropsTabellaVoci & {
  r: RigaConfronto;
  vis: readonly ChiaveColonnaPiano[];
  /** Il pagato è arrivato dal database: senza, le sue colonne mostrano la lineetta. */
  pagatoNoto: boolean;
  /** Voce senza importo, mostrata su richiesta: si vede più chiara. */
  vuota?: boolean;
  conFiglie: boolean;
  onAggancia: (v: VocePiano) => void;
  onNuovaDaFuori: (
    tipo: TipoVoce,
    categoria?: CategoriaPiano,
    descrizione?: string,
    modello?: VocePiano,
  ) => void;
}) {
  const tr = useT();
  const modifica = useModificaVoce(p.generaleId, p.versioneId);
  const [edita, setEdita] = useState(false);
  const elimina = useEliminaVoce(p.generaleId, p.versioneId);
  const v = r.voce;
  const meseNonNecessario =
    !!v &&
    !stimaMancante(v) &&
    v.importo === 0 &&
    r.reale === 0 &&
    r.aFinire === 0;
  const salva = (m: ModificaVoce) => {
    if (!v) return;
    modifica.mutate(
      { id: v.id, modifica: m },
      { onError: (e) => toast.error(messaggioPiano(e, "la voce")) },
    );
  };
  const apriReale = () =>
    r.righe.length > 0 &&
    p.onApriRighe(tr("{voce} · fatturato", { voce: r.etichetta }), r.righe);
  const reale = (
    <td className="px-2 py-1 text-right tabular-nums">
      {r.righe.length > 0 ? (
        <button
          type="button"
          onClick={apriReale}
          className={cn(
            "rounded px-1 underline-offset-2 hover:underline",
            TONI.reale.testo,
          )}
        >
          {euro(r.reale)}
        </button>
      ) : (
        <span className="px-1 text-muted-foreground">—</span>
      )}
    </td>
  );
  const dataPagamento = ultimoPagamento(r.righe);
  const pagato = (
    <td
      className="px-2 py-1 text-right tabular-nums"
      title={!pagatoNoto ? tr("Pagamenti non disponibili: riprova tra poco.")
        : dataPagamento ? tr("Ultimo pagamento il {data}", { data: dataBreve(dataPagamento) }) : undefined}
    >
      {pagatoNoto && r.righe.length > 0 ? cifra(r.pagato) : <span className="text-muted-foreground">—</span>}
    </td>
  );
  const daPagare = (
    <td className={cn("px-2 py-1 text-right tabular-nums", TONI.daPagare.testo)}>
      {pagatoNoto && r.righe.length > 0 ? cifra(r.daPagare) : <span className="text-muted-foreground">—</span>}
    </td>
  );
  const fineRiga = {
    stima: (
      <td className="px-2 py-1 text-right tabular-nums font-medium">
        {cifra(r.stima)}
      </td>
    ),
    scostamento: (
      <td
        className={cn(
          "whitespace-nowrap px-2 py-1 text-right tabular-nums",
          tonoScostamento(r.scostamento, r.tipo),
        )}
      >
        <Differenza scostamento={r.scostamento} previsto={r.previsto} />
      </td>
    ),
  };
  const lineetta = <td className="px-2 py-1 text-right text-muted-foreground">—</td>;

  if (!v && r.categoria === CATEGORIA_VARIANTI) {
    // Varianti accettate dagli acquirenti: non erano nel piano, entrano a finire (scheda Unità).
    return (
      <tr className="bg-sky-50/40 dark:bg-sky-500/5">
        {celleConEtichetta(vis, (colSpan) => (
          <td className="px-3 py-1.5 text-muted-foreground" dir="auto" colSpan={colSpan}>
            {r.etichetta}
          </td>
        ), {
          approvato: lineetta,
          previsto: lineetta,
          reale,
          pagato,
          da_pagare: daPagare,
          a_finire: <td className="px-2 py-1 text-right tabular-nums">{cifra(r.aFinire)}</td>,
          ...fineRiga,
        })}
        <td className="px-1 py-1" />
      </tr>
    );
  }

  if (!v) {
    // Reale che nessuna voce raccoglie: si vede, è contato, e si può dargli una voce.
    const categoria =
      isCategoriaPiano(r.categoria) &&
      CATEGORIE_PIANO[r.categoria].tipo === r.tipo
        ? r.categoria
        : undefined;
    return (
      <tr className="bg-amber-50/40 dark:bg-amber-500/5">
        {celleConEtichetta(vis, (colSpan) => (
          <td className="px-3 py-1.5 italic text-muted-foreground" dir="auto" colSpan={colSpan}>
            {r.etichetta}
          </td>
        ), {
          approvato: lineetta,
          previsto: lineetta,
          reale,
          pagato,
          da_pagare: daPagare,
          a_finire: lineetta,
          ...fineRiga,
        })}
        <td className="px-1 py-1">
          {p.modificabile && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label={tr("Crea una voce per {voce}", { voce: r.etichetta })}
                  onClick={() =>
                    onNuovaDaFuori(
                      r.tipo,
                      categoria,
                      CHIAVI_REALI[r.categoria] ?? "",
                    )
                  }
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {tr("Crea una voce che raccolga queste righe")}
              </TooltipContent>
            </Tooltip>
          )}
        </td>
      </tr>
    );
  }

  const nome = r.etichetta;
  const scelteCategoria = categorieDelTipo(v.tipo).map((c) => ({
    valore: c.id,
    nome: tr(c.nome),
  }));
  const scelteFiglia = [
    { valore: "__tutte", nome: tr("Tutte") },
    ...p.figlie.map((f) => ({ valore: f.id, nome: nomeFiglia(f) })),
  ];
  const agganciate = v.categorieCosto.length;
  // Con l'IVA le celle mostrano e accettano il lordo; si salva sempre il netto.
  const aliquota = v.aliquotaIva ?? null;
  const lordo = (n: number) => (p.conIva ? lordoDi(n, aliquota) : n);
  const netto = (n: number) => (p.conIva ? nettoDaLordo(n, aliquota) : n);
  // Spese registrate su una voce senza previsto: il budget non le copre ancora.
  const senzaPrevisto = v.tipo === "costo" && r.previsto < 0.005 && r.reale > 0.005;
  return (
    <tr className={cn("generale-plan-voce hover:bg-muted/30", vuota && "generale-plan-row--empty")} data-colore={coloreVoce(r) ?? undefined}>
      <td className="px-2 py-1">
        <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
        {p.modificabile ? (
          <div className="flex items-center gap-1">
            <Button type="button" size="icon" variant="ghost" className="size-7 shrink-0" disabled={modifica.isPending}
              aria-label={tr("Modifica voce {voce}", { voce: nome })} onClick={() => setEdita(true)}>
              <Pencil className="size-3.5" />
            </Button>
            {edita && <ModificaVocePianoDialog voce={v} chiudi={() => setEdita(false)}
              salva={(patch) => modifica.mutateAsync({ id: v.id, modifica: patch, attendiConferma: true })} />}
          <CellaTesto
            valore={v.descrizione}
            etichetta={tr("Descrizione di {voce}", { voce: nome })}
            placeholder={tr(CATEGORIE_PIANO[v.categoria].nome)}
            onSalva={(descrizione) => salva({ descrizione })}
          />
          </div>
        ) : (
          <span className="px-1.5" dir="auto">{nome}</span>
        )}
        </div>
        <StatoVoceRiga r={r} nome={nome} modificabile={p.aFinireModificabile} pagatoNoto={pagatoNoto} onSalva={(stato) => salva({ stato })} />
        {p.conIva && <AliquotaVoceRiga r={r} nome={nome} modificabile={p.aFinireModificabile} onSalva={(aliquotaIva) => salva({ aliquotaIva })} />}
        </div>
        {/* Solo se la voce raccoglie il reale di una commessa sola: «Tutte» non si scrive. */}
        {conFiglie && v.figliaId && (
          <p className="px-1.5 text-[11px] text-muted-foreground">
            {tr("solo {commessa}", { commessa: p.figlie.find((f) => f.id === v.figliaId)?.codice ?? "—" })}
          </p>
        )}
      </td>
      {vis.map((k) => (
        <Fragment key={k}>
          {{
            mese: (
      <td className="px-1 py-1">
        {p.modificabile ? (
          <CellaMese
            valore={v.mese}
            partenza={p.piano.oggi}
            etichetta={tr("Mese di {voce}", { voce: nome })}
            onSalva={(mese) => salva({ mese })}
          />
        ) : (
          <span
            className={cn(
              "whitespace-nowrap px-1.5",
              !v.mese &&
                !meseNonNecessario &&
                "text-amber-700 dark:text-amber-400",
            )}
          >
            {v.mese
              ? nomeMese(v.mese)
              : meseNonNecessario
                ? tr("Non necessario")
                : tr("manca")}
          </span>
        )}
      </td>
            ),
            mesi: (
      <td className="px-1 py-1">
        {p.modificabile ? (
          <CellaDurata
            valore={v.durataMesi}
            etichetta={tr("Durata in mesi di {voce}", { voce: nome })}
            onSalva={(durataMesi) => salva({ durataMesi })}
          />
        ) : (
          <span className="block px-1.5 text-right tabular-nums">
            {v.durataMesi}
          </span>
        )}
      </td>
            ),
            approvato: (
        <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
          {r.approvato === null ? (
            <span className="text-xs">{tr("nuova")}</span>
          ) : (
            euro(r.approvato)
          )}
        </td>
            ),
            previsto: (
      <td className="px-1 py-1">
        {p.modificabile ? (
          <>
            <CellaImporto
              valore={stimaMancante(v) || v.importo === 0 ? null : lordo(v.importo)}
              etichetta={tr("Previsto di {voce}", { voce: nome })}
              onSalva={(importo) => {
                if (importo !== null) salva({ importo: netto(importo) });
              }}
            />
            {senzaPrevisto ? (
              <span className="generale-plan-cell-note">{tr("senza previsto")}</span>
            ) : stimaMancante(v) ? (
              <span className="generale-plan-cell-note">{tr("da stimare")}</span>
            ) : null}
          </>
        ) : (
          <>
            <span className="block px-1.5 text-right tabular-nums">
              {stimaMancante(v) ? tr("Da stimare") : cifra(lordo(v.importo))}
            </span>
            {senzaPrevisto && <span className="generale-plan-cell-note">{tr("senza previsto")}</span>}
          </>
        )}
      </td>
            ),
            reale,
            pagato,
            da_pagare: daPagare,
            a_finire: (
      <td className="px-1 py-1">
        {p.aFinireModificabile ? (
          <>
            <CellaImporto
              valore={v.aFinire === null ? null : lordo(v.aFinire)}
              vuotoPermesso
              suggerito={Math.abs(r.aFinire) < 0.005 ? undefined : r.aFinire}
              etichetta={tr("A finire di {voce}", { voce: nome })}
              className={TONI.aFinire.testo}
              onSalva={(aFinire) => salva({ aFinire: aFinire === null ? null : netto(aFinire) })}
            />
            {r.aFinireManuale && r.reale > 0 && r.aFinire > 0 && (
              <span className="block px-1 text-right text-[11px] leading-tight text-amber-800 dark:text-amber-300"
                title={tr("Verifica se i {importo} già registrati sono compresi nel residuo manuale.", { importo: euro(r.reale) })}>
                {tr("Manuale · verifica")}
              </span>
            )}
          </>
        ) : (
          <span
            className={cn(
              "block px-1.5 text-right tabular-nums",
              TONI.aFinire.testo,
            )}
          >
            {cifra(r.aFinire)}
          </span>
        )}
      </td>
            ),
            ...fineRiga,
          }[k]}
        </Fragment>
      ))}
      <td className="px-1 py-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={tr("Azioni per {voce}", { voce: nome })}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={apriReale}
              disabled={r.righe.length === 0}
            >
              {tr("Vedi le righe del fatturato")}
            </DropdownMenuItem>
            {p.modificabile && v.tipo === "costo" && (
              <DropdownMenuItem onClick={() => onNuovaDaFuori("costo", v.categoria, "Copia di " + nome, v)}>
                {tr("Duplica struttura senza importi")}
              </DropdownMenuItem>
            )}
            {p.modificabile && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{tr("Sposta in un altro gruppo")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={v.categoria} onValueChange={(categoria) => salva({ categoria: categoria as CategoriaPiano })}>
                    {scelteCategoria.map((c) => (
                      <DropdownMenuRadioItem key={c.valore} value={c.valore}>{c.nome}</DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {p.modificabile && conFiglie && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{tr("Fatturato da quale commessa")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={v.figliaId ?? "__tutte"} onValueChange={(x) => salva({ figliaId: x === "__tutte" ? null : x })}>
                    {scelteFiglia.map((f) => (
                      <DropdownMenuRadioItem key={f.valore} value={f.valore}>{f.nome}</DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {p.modificabile && v.tipo === "costo" && (
              <DropdownMenuItem onClick={() => onAggancia(v)}>
                <Link2 className="mr-2 h-4 w-4" /> {agganciate > 0
                  ? tr(agganciate === 1 ? "{n} categoria di costo collegata…" : "{n} categorie di costo collegate…", { n: agganciate })
                  : tr("Aggancia categorie di costo…")}
              </DropdownMenuItem>
            )}
            {p.aFinireModificabile && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{tr("Stato della voce")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <ScelteStato valore={v.stato ?? null} onScegli={(stato) => salva({ stato })} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {p.aFinireModificabile && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{tr("Aliquota IVA")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <ScelteAliquota valore={aliquota} categoria={v.categoria} onScegli={(aliquotaIva) => salva({ aliquotaIva })} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {p.aFinireModificabile && v.aFinire !== null && (
              <DropdownMenuItem onClick={() => salva({ aFinire: null })}>
                <RotateCcw className="mr-2 h-4 w-4" /> {tr("A finire calcolato (previsto − fatturato)")}
              </DropdownMenuItem>
            )}
            {p.modificabile && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  disabled={elimina.isPending}
                  onClick={() => {
                    if (!window.confirm(tr("Togliere «{voce}» dal piano? I movimenti reali resteranno registrati.", { voce: nome }))) return;
                    elimina.mutate(v.id, {
                      onSuccess: () =>
                        toast.success(tr("«{voce}» tolta dal piano", { voce: nome })),
                      onError: (e) => toast.error(messaggioPiano(e, "la voce")),
                    });
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" /> {tr("Togli dal piano")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
