// src/components/orders/generali/piano/TabellaVoci.tsx
// Le voci del piano come un foglio di calcolo: ricavi sopra, costi sotto, margine in fondo.
// Colonne: Voce · Categoria · Mese · Mesi · (Commessa) · (Approvato) · Previsto · Reale a oggi ·
// A finire · Stima finale · Scostamento. Il reale si apre e mostra le righe da cui viene.
// Su una versione approvata cambia solo l'«a finire» (è una stima, non il budget).
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Link2, MoreHorizontal, Plus, RotateCcw, Trash2 } from "lucide-react";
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
  euro,
  euroSegno,
  nomeMese,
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
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { totaliRigheFiltrate } from "@/lib/orders/generali/filtriGrafici";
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
}

const nomeFiglia = (f: FigliaGenerale) =>
  f.codice ? `${f.codice} · ${f.nome}` : f.nome;

/** Un importo nella tabella: lo zero non si scrive, si lascia la lineetta. */
const cifra = (n: number | null | undefined) =>
  n === null || n === undefined || Math.abs(n) < 0.005 ? "—" : euro(n);
const cifraSegno = (n: number) => (Math.abs(n) < 0.5 ? "—" : euroSegno(n));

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

function Intestazione({
  testo,
  tono,
  aiuto,
  className,
}: {
  testo: string;
  tono?: keyof typeof TONI;
  aiuto?: string;
  className?: string;
}) {
  const contenuto = (
    <span className="inline-flex items-center gap-1.5">
      {tono && (
        <span
          className={cn("h-2 w-2 shrink-0 rounded-full", TONI[tono].punto)}
          aria-hidden="true"
        />
      )}
      {testo}
    </span>
  );
  return (
    <th
      scope="col"
      className={cn("whitespace-nowrap px-2 py-2 font-medium", className)}
    >
      {aiuto ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help">{contenuto}</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">{aiuto}</TooltipContent>
        </Tooltip>
      ) : (
        contenuto
      )}
    </th>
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
  const colonne = 8 + (conApprovato ? 1 : 0) + 1;
  const aggiungi = useAggiungiVoci(p.generaleId, p.versioneId);
  const [aggancia, setAggancia] = useState<VocePiano | null>(null);
  const modifica = useModificaVoce(p.generaleId, p.versioneId);
  // Gruppi aperti o chiusi a mano. Senza scelta (07/12/2026) i gruppi partono chiusi con i loro
  // totali, e si apre da solo chi ha voci da stimare o uno scostamento: prima erano tutti aperti,
  // 115 righe e 435 campi per arrivare in fondo.
  const [aperti, setAperti] = useState<Record<string, boolean>>({});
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
  ) => {
    const cat: CategoriaPiano =
      categoria ??
      (tipo === "ricavo"
        ? p.modello === "appalto"
          ? "lavori"
          : "vendite"
        : "altri_costi");
    aggiungi.mutate(
      [
        {
          tipo,
          categoria: cat,
          descrizione: descrizione ?? "",
          importo: 0,
          mese: piano.oggi,
          durataMesi: 1,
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
        <th
          colSpan={colonne}
          scope="rowgroup"
          className="px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {tipo === "ricavo" ? tr("Ricavi") : tr("Costi")}
        </th>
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
      {(tipo === "ricavo" ? gruppiRicavi(righe) : gruppiPerCategoria(righe)).map((g, _i, tutti) => {
        const chiave = `${tipo}:${g.categoria}`;
        // Un gruppo solo (i ricavi di un'operazione con poche vendite): niente intestazione.
        const conTesta = tutti.length > 1;
        const aperto = !conTesta || (aperti[chiave] ?? gruppoDaGuardare(g));
        const vuoteVisibili = conVuote[chiave] ?? false;
        const riga = (r: RigaConfronto, vuota = false) => (
          <RigaVoce
            key={r.chiave}
            r={r}
            {...p}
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
              conFiglie={conFiglie}
              conApprovato={conApprovato}
              tipo={tipo}
            />
          ),
          ...(aperto ? g.piene.map((r) => riga(r)) : []),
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
          ...(aperto && vuoteVisibili ? g.vuote.map((r) => riga(r, true)) : []),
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
      <RigaTotale
        etichetta={
          tipo === "ricavo"
            ? tr("Totale ricavi")
            : p.categorieFiltrate?.length
              ? tr("Totale costi filtrati")
              : tr("Totale costi")
        }
        t={totali}
        tipo={tipo}
        conFiglie={conFiglie}
        conApprovato={conApprovato}
      />
    </tbody>
  );

  const { totali } = piano.confronto;
  const filtro = p.categorieFiltrate ?? [];
  const costi = filtro.length
    ? piano.confronto.costi.filter((r) => filtro.includes(r.categoria))
    : piano.confronto.costi;
  return (
    <TooltipProvider delayDuration={300}>
      <div className="relative">
      <div ref={scorrevole} onScroll={misura} className="generale-plan-table overflow-x-auto rounded-lg border bg-card" role="region" aria-label={tr("Voci del piano")} tabIndex={0}>
        <table className="w-full min-w-[68rem] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <Intestazione testo={tr("Voce")} className="min-w-[15rem] px-3" />
              <Intestazione
                testo={tr("Mese")}
                className="min-w-[6.5rem]"
                aiuto={tr("Il mese in cui il denaro entra o esce. Serve al flusso di cassa e al rendimento.")}
              />
              <Intestazione
                testo={tr("Mesi")}
                className="w-14 text-right"
                aiuto={tr("Su quanti mesi si divide l'importo, in parti uguali.")}
              />
              {conApprovato && (
                <Intestazione
                  testo={tr("Approvato")}
                  className="text-right"
                  aiuto={tr("L'importo nella versione approvata, per confronto.")}
                />
              )}
              <Intestazione
                testo={tr("Previsto")}
                tono="previsto"
                className="text-right"
              />
              <Intestazione
                testo={tr("Reale a oggi")}
                tono="reale"
                className="text-right"
                aiuto={tr("Costi e fatture già registrati sulla generale e sulle sue commesse. Tocca il numero per vedere le righe.")}
              />
              <Intestazione
                testo={tr("A finire")}
                tono="aFinire"
                className="text-right"
                aiuto={tr("Quanto manca. Vuoto = previsto meno reale; scrivilo tu se sai che sarà diverso.")}
              />
              <Intestazione
                testo={tr("Stima finale")}
                tono="stima"
                className="text-right"
                aiuto={tr("Reale a oggi più a finire.")}
              />
              <Intestazione
                testo={tr("Scostamento")}
                className="text-right"
                aiuto={tr("Stima finale meno previsto.")}
              />
              <th className="w-10 px-1">
                <span className="sr-only">{tr("Azioni")}</span>
              </th>
            </tr>
          </thead>
          {!filtro.length &&
            sezione("ricavo", piano.confronto.ricavi, totali.ricavi)}
          {sezione(
            "costo",
            costi,
            filtro.length ? totaliRigheFiltrate(costi) : totali.costi,
          )}
          {!filtro.length && (
            <tfoot>
              <RigaTotale
                etichetta={tr("Margine")}
                // Niente venduto: il «margine reale» sarebbe tutta la spesa in negativo (07/12/2026,
                // −739.837 € su Via Callimaco 28). Come nelle altre schede: si calcola quando si vende.
                t={totali.ricavi.reale > 0.005 ? totali.margine : { ...totali.margine, reale: null }}
                notaReale={totali.ricavi.reale > 0.005 ? undefined : tr("si calcola quando si vende")}
                tipo="margine"
                conFiglie={conFiglie}
                conApprovato={conApprovato}
                forte
              />
            </tfoot>
          )}
        </table>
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
                      tr("Categorie agganciate: il reale è stato riclassificato"),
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
  conFiglie,
  conApprovato,
  forte,
  notaReale,
}: {
  etichetta: string;
  /** Il reale può mancare (null): si scrive «—». */
  t: Omit<TotaliColonne, "reale"> & { reale: number | null };
  notaReale?: string;
  tipo: TipoVoce | "margine";
  conFiglie: boolean;
  conApprovato: boolean;
  forte?: boolean;
}) {
  return (
    <tr
      className={cn("bg-muted/30 font-medium", forte && "border-t-2 text-base")}
    >
      <td className="px-3 py-2" colSpan={3}>
        {etichetta}
      </td>
      {conApprovato && (
        <td className="px-2 py-2 text-right tabular-nums">
          {euro(t.approvato)}
        </td>
      )}
      <td className="px-2 py-2 text-right tabular-nums">{cifra(t.previsto)}</td>
      <td className={cn("px-2 py-2 text-right tabular-nums", TONI.reale.testo)} title={notaReale}>
        {t.reale === null ? <span className="text-muted-foreground">—</span> : cifra(t.reale)}
      </td>
      <td
        className={cn("px-2 py-2 text-right tabular-nums", TONI.aFinire.testo)}
      >
        {cifra(t.aFinire)}
      </td>
      <td className="px-2 py-2 text-right tabular-nums font-semibold">
        {cifra(t.stima)}
      </td>
      <td
        className={cn(
          "px-2 py-2 text-right tabular-nums",
          tonoScostamento(t.scostamento, tipo),
        )}
      >
        {cifraSegno(t.scostamento)}
      </td>
      <td />
    </tr>
  );
}

/** L'intestazione di una categoria: nome, quante voci, e i totali del gruppo. Si apre e si chiude. */
function RigaGruppo({
  gruppo,
  aperto,
  onApri,
  conFiglie,
  conApprovato,
  tipo,
}: {
  gruppo: GruppoVoci;
  aperto: boolean;
  onApri: () => void;
  conFiglie: boolean;
  conApprovato: boolean;
  tipo: TipoVoce;
}) {
  const tr = useT();
  const t = totaliRigheFiltrate(gruppo.righe);
  const n = gruppo.righe.length;
  return (
    <tr className="generale-plan-cat" data-aperto={aperto || undefined}>
      <th scope="rowgroup" colSpan={3} className="text-left">
        <button type="button" aria-expanded={aperto} onClick={onApri}>
          <ChevronRight aria-hidden="true" />
          <span className="generale-plan-cat-name">{tr(gruppo.nome ?? nomeCategoria(gruppo.categoria))}</span>
          <span className="generale-plan-cat-count">
            {tr(n === 1 ? "{n} voce" : "{n} voci", { n })}
          </span>
          {gruppo.daStimare > 0 && (
            <span className="generale-plan-pill">{tr("{n} da stimare", { n: gruppo.daStimare })}</span>
          )}
        </button>
      </th>
      {conApprovato && <td className="text-right tabular-nums">{cifra(t.approvato)}</td>}
      <td className="text-right tabular-nums">{cifra(t.previsto)}</td>
      <td className={cn("text-right tabular-nums", TONI.reale.testo)}>{cifra(t.reale)}</td>
      <td className={cn("text-right tabular-nums", TONI.aFinire.testo)}>{cifra(t.aFinire)}</td>
      <td className="text-right tabular-nums font-semibold">{cifra(t.stima)}</td>
      <td className={cn("text-right tabular-nums", tonoScostamento(t.scostamento, tipo))}>
        {cifraSegno(t.scostamento)}
      </td>
      <td />
    </tr>
  );
}

function RigaVoce({
  r,
  vuota = false,
  conFiglie,
  onAggancia,
  onNuovaDaFuori,
  ...p
}: PropsTabellaVoci & {
  r: RigaConfronto;
  /** Voce senza importo, mostrata su richiesta: si vede più chiara. */
  vuota?: boolean;
  conFiglie: boolean;
  onAggancia: (v: VocePiano) => void;
  onNuovaDaFuori: (
    tipo: TipoVoce,
    categoria?: CategoriaPiano,
    descrizione?: string,
  ) => void;
}) {
  const tr = useT();
  const modifica = useModificaVoce(p.generaleId, p.versioneId);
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
    p.onApriRighe(tr("{voce} · reale a oggi", { voce: r.etichetta }), r.righe);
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
  const fineRiga = (
    <>
      <td className="px-2 py-1 text-right tabular-nums font-medium">
        {cifra(r.stima)}
      </td>
      <td
        className={cn(
          "px-2 py-1 text-right tabular-nums",
          tonoScostamento(r.scostamento, r.tipo),
        )}
      >
        {cifraSegno(r.scostamento)}
      </td>
    </>
  );

  if (!v && r.categoria === CATEGORIA_VARIANTI) {
    // Varianti accettate dagli acquirenti: non erano nel piano, entrano a finire (scheda Unità).
    return (
      <tr className="bg-sky-50/40 dark:bg-sky-500/5">
        <td
          className="px-3 py-1.5 text-muted-foreground" dir="auto"
          colSpan={3}
        >
          {r.etichetta}
        </td>
        {p.conApprovato && (
          <td className="px-2 py-1 text-right text-muted-foreground">—</td>
        )}
        <td className="px-2 py-1 text-right text-muted-foreground">—</td>
        {reale}
        <td className="px-2 py-1 text-right tabular-nums">{cifra(r.aFinire)}</td>
        {fineRiga}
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
        <td
          className="px-3 py-1.5 italic text-muted-foreground" dir="auto"
          colSpan={3}
        >
          {r.etichetta}
        </td>
        {p.conApprovato && (
          <td className="px-2 py-1 text-right text-muted-foreground">—</td>
        )}
        <td className="px-2 py-1 text-right text-muted-foreground">—</td>
        {reale}
        <td className="px-2 py-1 text-right text-muted-foreground">—</td>
        {fineRiga}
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
  // Spese registrate su una voce senza previsto: il budget non le copre ancora.
  const senzaPrevisto = v.tipo === "costo" && r.previsto < 0.005 && r.reale > 0.005;
  return (
    <tr className={cn("generale-plan-voce hover:bg-muted/30", vuota && "generale-plan-row--empty")}>
      <td className="px-2 py-1">
        {p.modificabile ? (
          <CellaTesto
            valore={v.descrizione}
            etichetta={tr("Descrizione di {voce}", { voce: nome })}
            placeholder={tr(CATEGORIE_PIANO[v.categoria].nome)}
            onSalva={(descrizione) => salva({ descrizione })}
          />
        ) : (
          <span className="px-1.5" dir="auto">{nome}</span>
        )}
        {/* Solo se la voce raccoglie il reale di una commessa sola: «Tutte» non si scrive. */}
        {conFiglie && v.figliaId && (
          <p className="px-1.5 text-[11px] text-muted-foreground">
            {tr("solo {commessa}", { commessa: p.figlie.find((f) => f.id === v.figliaId)?.codice ?? "—" })}
          </p>
        )}
      </td>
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
      {p.conApprovato && (
        <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
          {r.approvato === null ? (
            <span className="text-xs">{tr("nuova")}</span>
          ) : (
            euro(r.approvato)
          )}
        </td>
      )}
      <td className="px-1 py-1">
        {p.modificabile ? (
          <>
            <CellaImporto
              valore={stimaMancante(v) || v.importo === 0 ? null : v.importo}
              etichetta={tr("Previsto di {voce}", { voce: nome })}
              onSalva={(importo) => {
                if (importo !== null) salva({ importo });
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
              {stimaMancante(v) ? tr("Da stimare") : cifra(v.importo)}
            </span>
            {senzaPrevisto && <span className="generale-plan-cell-note">{tr("senza previsto")}</span>}
          </>
        )}
      </td>
      {reale}
      <td className="px-1 py-1">
        {p.aFinireModificabile ? (
          <>
            <CellaImporto
              valore={v.aFinire}
              vuotoPermesso
              suggerito={Math.abs(r.aFinire) < 0.005 ? undefined : r.aFinire}
              etichetta={tr("A finire di {voce}", { voce: nome })}
              className={TONI.aFinire.testo}
              onSalva={(aFinire) => salva({ aFinire })}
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
      {fineRiga}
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
              {tr("Vedi le righe del reale")}
            </DropdownMenuItem>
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
                <DropdownMenuSubTrigger>{tr("Reale da quale commessa")}</DropdownMenuSubTrigger>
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
            {p.aFinireModificabile && v.aFinire !== null && (
              <DropdownMenuItem onClick={() => salva({ aFinire: null })}>
                <RotateCcw className="mr-2 h-4 w-4" /> {tr("A finire calcolato (previsto − reale)")}
              </DropdownMenuItem>
            )}
            {p.modificabile && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  disabled={elimina.isPending}
                  onClick={() =>
                    elimina.mutate(v.id, {
                      onSuccess: () =>
                        toast.success(tr("«{voce}» tolta dal piano", { voce: nome })),
                      onError: (e) => toast.error(messaggioPiano(e, "la voce")),
                    })
                  }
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
