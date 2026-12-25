/**
 * La stessa veste per le viste di «Materiali e acquisti»: riquadro con titolo e azioni, numeri in cima, tabella.
 * Da telefono è la stessa tabella (24/12/2026): ogni riga su una riga, tutte le colonne, e si trascina di lato. Prima
 * diventava una scheda per riga: tre fatture riempivano due schermi e a 360px le voci si accavallavano.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { useAspettoOperativo } from "./generali/design/ContestoOperativo";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import { ordinaPer, prossimoOrdinamento, type Ordinamento, type ValoreOrdinabile } from "@/lib/tabelle/ordinamento";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TestataSezione } from "./SezioneCommessa";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ColonnaTabella<T> {
  titolo: string;
  /** Al posto del titolo, in testata: per una casella «seleziona tutti». */
  intestazione?: ReactNode;
  cella: (riga: T) => ReactNode;
  destra?: boolean;
  /** Dice cos'è la riga: da telefono sta per prima, qualunque posto abbia da computer. */
  principale?: boolean;
  /** Colonna di dettaglio. Da telefono si vede trascinando la tabella, come le altre. */
  soloComputer?: boolean;
  /** Spesso non c'è niente da dire («—» o `CELLA_VUOTA`). */
  soloSePiena?: boolean;
  /** La colonna dei bottoni: il nome in testa non serve a chi guarda. */
  senzaEtichetta?: boolean;
  /**
   * Con `nome` sulla tabella (07/12/2026): la chiave stabile della colonna, che finisce nella
   * scelta salvata. Senza, vale il titolo — che però cambia con la lingua.
   */
  chiave?: string;
  /** Il valore su cui si ordina cliccando la testa: senza, la colonna non si ordina. */
  valore?: (riga: T) => ValoreOrdinabile;
  /** C'è ma parte spenta: si accende da «Colonne». */
  spenta?: boolean;
  /** Il totale in fondo, sulle righe mostrate (filtri e ricerca compresi). `null` = non si può sommare. */
  totale?: (righe: T[]) => ReactNode;
  /** Non si spegne (la colonna che dice cos'è la riga). */
  fissa?: boolean;
  /** Sta sempre in fondo e non si sposta (i pulsanti). */
  inFondo?: boolean;
}

/**
 * Con `nome` la tabella si personalizza (07/12/2026): quali colonne e in che ordine (pulsante
 * «Colonne», scelta ricordata per persona e azienda) e l'ordinamento cliccando la testa delle
 * colonne che hanno un `valore`. Senza `nome` resta com'era. Da telefono «Colonne» non c'è: valgono quelle scelte.
 */
export function TabellaCommessa<T>(props: Parameters<typeof TabellaFissa<T>>[0] & {
  nome?: string;
  /** Ordine di partenza, prima che qualcuno clicchi una testa. */
  ordinamentoIniziale?: Ordinamento | null;
  /**
   * Filtri e ricerca (18/12/2026): sulla stessa riga di «Colonne», a sinistra. Restano anche
   * quando le righe sono zero, così un filtro che svuota l'elenco si toglie da lì.
   */
  barra?: ReactNode;
  /** Cosa mostrare al posto della tabella quando non ci sono righe (con la barra sopra). */
  vuoto?: ReactNode;
}) {
  const { nome, ordinamentoIniziale = null, barra, vuoto, ...resto } = props;
  if (!nome) return (
    <div className="space-y-2">
      {barra && <div className="commessa-barra">{barra}</div>}
      {vuoto != null && !resto.righe.length ? vuoto : <TabellaFissa {...resto} />}
    </div>
  );
  return <TabellaAScelta nome={nome} ordinamentoIniziale={ordinamentoIniziale} barra={barra} vuoto={vuoto} {...resto} />;
}

/**
 * Una colonna in più dopo quella con la chiave data (in fondo se non c'è). Serve alle colonne
 * che arrivano da fuori, come «Voce di cantiere» dopo «Conto di costo».
 */
export function inserisciDopo<T>(colonne: ColonnaTabella<T>[], chiave: string, nuove: ColonnaTabella<T>[] = []): ColonnaTabella<T>[] {
  if (!nuove.length) return colonne;
  const i = colonne.findIndex((c) => c.chiave === chiave);
  return i < 0 ? [...colonne, ...nuove] : [...colonne.slice(0, i + 1), ...nuove, ...colonne.slice(i + 1)];
}

function TabellaAScelta<T>({ nome, ordinamentoIniziale, colonne, righe, barra, vuoto, ...resto }: Parameters<typeof TabellaFissa<T>>[0] & {
  nome: string; ordinamentoIniziale: Ordinamento | null; barra?: ReactNode; vuoto?: ReactNode;
}) {
  const chiaveDi = (c: ColonnaTabella<T>) => c.chiave ?? c.titolo;
  const firma = colonne.map((c) => `${chiaveDi(c)}:${c.titolo}:${c.spenta ? 1 : 0}${c.fissa || c.principale ? 1 : 0}${c.inFondo ? 1 : 0}`).join("|");
  const forma = useMemo(() => colonne.map((c) => ({
    chiave: chiaveDi(c), etichetta: c.titolo, spentaDiSerie: c.spenta, fissa: c.fissa || c.principale,
    ancorata: c.inFondo ? ("fine" as const) : undefined,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [firma]);
  const scelta = useColonneTabella(`commessa_${nome}`, forma);
  const [ordinamento, setOrdinamento] = useState<Ordinamento | null>(ordinamentoIniziale);
  const perChiave = new Map(colonne.map((c) => [chiaveDi(c), c]));
  const visibili = scelta.colonne.map((c) => perChiave.get(c.chiave)).filter((c): c is ColonnaTabella<T> => !!c);
  const valoreDi = new Map(colonne.filter((c) => c.valore).map((c) => [chiaveDi(c), c.valore!]));
  const ordinate = ordinaPer(righe, ordinamento && valoreDi.has(ordinamento.chiave) ? ordinamento : null,
    (r, k) => valoreDi.get(k)!(r));
  return (
    <div>
      {/* «Colonne» sta sempre in alto a destra: se i filtri non ci stanno, vanno a capo loro. */}
      <div className={cn("commessa-barra commessa-barra-a-scelta", !barra && "max-sm:hidden")}>
        <div className="commessa-barra-comandi">{barra}</div>
        <div className="commessa-barra-colonne max-sm:hidden"><SceltaColonne colonne={scelta} compatto /></div>
      </div>
      {vuoto != null && !righe.length ? vuoto : <TabellaFissa {...resto} colonne={visibili} righe={ordinate}
        testa={(c) => <TestaOrdinabile chiave={chiaveDi(c)} etichetta={c.intestazione ?? c.titolo} destra={c.destra}
          ordinamento={ordinamento} onOrdina={c.valore ? (k) => setOrdinamento((o) => prossimoOrdinamento(o, k)) : undefined}
          className="whitespace-nowrap px-2 pb-2 text-xs font-medium text-muted-foreground" />} />}
    </div>
  );
}

/**
 * Somma di una colonna di importi. Le righe col trattino non contano; se nessuna ha un importo
 * non c'è un totale, che non è zero.
 */
export function sommaColonna<T>(righe: T[], valore: (riga: T) => number | null | undefined): number | null {
  const noti = righe.map(valore).filter((v): v is number => v != null && Number.isFinite(v));
  return noti.length ? Math.round(noti.reduce((s, v) => s + v, 0) * 100) / 100 : null;
}

/** Il trattino di una cella senza valore. */
export const CELLA_VUOTA = <span className="text-muted-foreground">—</span>;

function TabellaFissa<T>({ etichetta, colonne, righe, chiave, onRiga, testa }: {
  etichetta: string; colonne: ColonnaTabella<T>[]; righe: T[]; chiave: (riga: T) => string;
  /** La testa di una colonna, se diversa da quella semplice (le colonne che ordinano). */
  testa?: (c: ColonnaTabella<T>) => ReactNode;
  /**
   * Clic sulla riga: apre quello che la riga rappresenta (26/11/2026). Prima bisognava
   * centrare il numero scritto piccolo nella prima colonna, e ovunque nel gestionale la
   * riga si apre cliccandola — qui no.
   *
   * Il clic sui comandi dentro la riga non conta: pulsanti, link, caselle e i
   * «Divisa su N commesse» che si aprono da soli. Chi usa la tastiera arriva lo stesso,
   * dal comando che la riga ha già in testa.
   */
  onRiga?: (riga: T) => void;
}) {
  const aspetto = useAspettoOperativo();
  const telefono = useIsMobile();
  const t = useT();
  // Con una riga sola il totale ripeterebbe la riga.
  const conTotali = righe.length > 1 && colonne.some((c) => c.totale);
  const viste = telefono ? [...colonne].sort((a, b) => Number(!!b.principale) - Number(!!a.principale)) : colonne;
  return (
    <div className={cn("commessa-table-wrap overflow-x-auto", aspetto && "generale-operativo-table")}>
      <table aria-label={etichetta} className="commessa-table w-full text-sm">
        <thead>
          <tr className="border-b">
            {viste.map(c => testa ? <Fragment key={c.chiave ?? c.titolo}>{testa(c)}</Fragment> : (
              <th key={c.chiave ?? c.titolo} scope="col" className={cn("whitespace-nowrap px-2 pb-2 text-left text-xs font-medium text-muted-foreground", c.destra && "text-right")}>{c.intestazione ?? c.titolo}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {righe.map(r => (
            <tr key={chiave(r)}
              className={cn("hover:bg-muted/40", onRiga && "cursor-pointer")}
              onClick={onRiga ? (e) => {
                const bersaglio = e.target;
                // I menu e le finestre aperti da un comando della riga stanno fuori dalla riga, ma il loro
                // clic risale fin qui: scegliere uno stato apriva anche il documento (23/12/2026).
                if (!(bersaglio instanceof Element) || !e.currentTarget.contains(bersaglio)
                  || bersaglio.closest("button, a, input, select, textarea, label, summary, [role='button'], [role='combobox']")) return;
                onRiga(r);
              } : undefined}>
              {viste.map(c => (
                <td key={c.chiave ?? c.titolo} data-etichetta={c.titolo} data-principale={c.principale || undefined}
                  className={cn("px-2 py-2.5 align-top", c.destra && "text-right tabular-nums")}>
                  {c.cella(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {conTotali && (
          <tfoot>
            <tr className="border-t-2 bg-muted/40 font-semibold">
              {viste.map((c, i) => i === 0
                ? <th key={c.chiave ?? c.titolo} scope="row" className="whitespace-nowrap px-2 py-2 text-left">{t("Totale")} <span className="font-normal text-muted-foreground">({righe.length})</span></th>
                : <td key={c.chiave ?? c.titolo} className={cn("whitespace-nowrap px-2 py-2", c.destra && "text-right tabular-nums")}>{c.totale?.(righe)}</td>)}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

const TONI = {
  verde: "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300",
  ambra: "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300",
  rosso: "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300",
  blu: "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  grigio: "bg-muted text-muted-foreground",
} as const;
export type TonoStato = keyof typeof TONI;

export function StatoPill({ tono, children }: { tono: TonoStato; children: ReactNode }) {
  return <span className={cn("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", TONI[tono])}>{children}</span>;
}

/** Il riquadro comune: la testata unica (SezioneCommessa.tsx), sotto i numeri e il contenuto. */
export function RiquadroCommessa({ icona, titolo, descrizione, conteggio, riassunto, avvisi, azioni, etichettaAzioni, numeri, children, id, vista }: {
  icona: ReactNode; titolo: string; descrizione?: string; conteggio?: number; riassunto?: ReactNode; avvisi?: ReactNode; azioni?: ReactNode; etichettaAzioni?: string;
  numeri?: ReactNode; children?: ReactNode; id?: string;
  /** È il riquadro principale della sotto-scheda: titolo h2, e da telefono non si ripete (lo dice già il menu). */
  vista?: boolean;
}) {
  const aspetto = useAspettoOperativo();
  return (
    <Card id={id} className={cn("commessa-card scroll-mt-24 rounded-2xl shadow-none", aspetto && "generale-operativo-card")}>
      <CardHeader className={cn("commessa-card-header space-y-3 p-3 sm:px-4", !children && "sm:pb-4")}>
        <TestataSezione icona={icona} titolo={titolo} livello={vista ? "h2" : "h3"} conteggio={conteggio} avvisi={avvisi} sotto={riassunto}
          azioni={azioni} etichettaAzioni={etichettaAzioni} dettoSopra={vista} />
        {aspetto && descrizione && <p className="generale-operativo-description">{descrizione}</p>}
        {numeri && <div className="commessa-card-numeri empty:!hidden">{numeri}</div>}
      </CardHeader>
      {children && <CardContent className="commessa-card-body p-3 pt-0 sm:px-4 sm:pb-4">{children}</CardContent>}
    </Card>
  );
}
