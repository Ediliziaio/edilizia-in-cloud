// src/components/orders/generali/unita/TabellaUnita.tsx
// Le unità in tabella (da tablet e computer): prezzi, stato, acquirente, pagato, margine.
// Una riga si apre come una casella del tabellone.
//
// I m² si scrivono qui, nella cella (16/11/2026): servono ai €/m² dell'operazione e finora si
// potevano mettere solo aprendo l'unità, una finestra per volta — su 26 unità nessuno lo fa, e
// infatti nel database 50 unità su 77 non hanno i metri quadri. Invio salva e passa alla
// successiva, così si compila la colonna di seguito.
//
// Le colonne le sceglie chi guarda (07/12/2026): quali, e in che ordine, col pannellino
// «Colonne» già usato da commesse, fatture e scadenzario. Una colonna vuota su tutte le unità
// parte spenta, ma si accende a mano; appena qualcuno la scrive compare da sola. Un clic sulla
// testa ordina tutte le unità (non solo la pagina): l'ordinamento lo fa SchedaUnita.
import type { Confronto } from "@/lib/orders/generali/pianoConti";
import { VerificaMargini, type RipartoPiano } from "./VerificaMargini";
import { TotaliIvaUnita } from "./TotaliIvaUnita";
import { ConfrontoUnita } from "./ConfrontoUnita";
import { euroMq, mediaMq, superficieUnita, lordoScenario, percentuale, type RigaEconomica } from "@/lib/orders/generali/confrontoUnita";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { inAffitto, nomeStatoUnita } from "@/lib/orders/generali/affitti";
import { etichettaPiano, type ElencoUnita, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { NOMI_CRITERIO, formattaNumero, pagamentiUnita, type ContiUnita, type RiepilogoVendite } from "@/lib/orders/generali/unitaConti";
import { dataBreve, euroPreciso as euro, stileUnita } from "@/components/orders/generali/unita/aspetto";
import { useSalvaUnita } from "@/hooks/useGeneraleUnita";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import { toast } from "sonner";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import type { Ordinamento, ValoreOrdinabile } from "@/lib/tabelle/ordinamento";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PrezzoUnitaCella } from "./PrezzoUnitaCella";

type ColonnaUnita = ColonnaTabella & { destra?: boolean };

// Il listino è una previsione, non un prezzo concordato. Le varianti hanno la loro colonna.
const prezzoVenduto = (u: UnitaGenerale) => (u.stato === "libera" ? null : u.rogito ?? u.trattato);

/** Il valore su cui si ordina una colonna: lo usa SchedaUnita, prima di dividere in pagine. */
export function valoreUnita(u: UnitaGenerale, chiave: string, conti: ContiUnita): ValoreOrdinabile {
  const conto = conti.perUnita.get(u.orderId);
  switch (chiave) {
    case "unita": return u.sigla;
    case "tipologia": return u.tipologia;
    case "edificio": return u.edificio;
    case "piano": return u.piano;
    case "mq": return u.mq;
    case "millesimi": return u.millesimi;
    case "minimo": return u.minimo ?? null;
    case "listino": return u.listino;
    case "listinoMq": return euroMq(u.listino, u.mq);
    case "prezzo": return prezzoVenduto(u);
    case "prezzoMq": return euroMq(prezzoVenduto(u), u.mq);
    case "ricavoMq": return euroMq(conto?.prezzo, u.mq);
    case "varianti": return conto?.varianti || null;
    case "stato": return ["libera", "prenotata", "compromesso", "rogitata"].indexOf(u.stato);
    case "acquirente": return u.acquirente;
    case "agenzia": return u.agenzia;
    case "provvigione": return u.provvigione;
    case "rogitoPrevisto": return u.dataRogito ?? u.rogitoPrevisto;
    case "pagato": return pagamentiUnita(u).pagato || null;
    case "daIncassare": return pagamentiUnita(u).residuo;
    case "costi": return conto ? (conto.costoDiretto ?? 0) + (conto.costoEreditato ?? 0) || null : null;
    case "quotaComuni": return conto?.quotaComuni ?? null;
    case "margine": return conto?.margine ?? null;
    case "marginePct": return conto?.margine != null && conto.prezzo ? conto.margine / conto.prezzo : null;
    default: return null;
  }
}

interface Props {
  piano?: Confronto;
  chiaveScenari?: string;
  criteri?: RipartoPiano["criteri"];
  salvaRiparto?: RipartoPiano["salvaRiparto"];
  valori: Map<string, RigaEconomica>;
  conPiano: boolean;
  stima: boolean;
  origine: string;
  cambiaStima: (v: boolean) => void;
  iva: string;
  cambiaIva: (v: string) => void;
  elenco: ElencoUnita;
  /** Tutte le unità vive, non solo la pagina: decidono quali colonne sono vuote. */
  tutte: UnitaGenerale[];
  selezione: UnitaGenerale[];
  conti: ContiUnita;
  riepilogo: RiepilogoVendite;
  onApri: (orderId: string) => void;
  /** Con questo i m² si scrivono nella cella. */
  generaleId?: string;
  puoModificare?: boolean;
  totale?: string;
  ordinamento?: Ordinamento | null;
  onOrdina?: (chiave: string) => void;
}

export function TabellaUnita({ chiaveScenari, criteri, salvaRiparto, piano, valori, conPiano, stima, origine, cambiaStima, iva, cambiaIva, elenco, tutte, selezione, conti, riepilogo, onApri, generaleId, puoModificare, totale = "Totale", ordinamento = null, onOrdina }: Props) {
  const tr = useT();
  const scorrimento = useRef<HTMLDivElement>(null);
  const p = elenco.permessi;
  const vive = elenco.unita;
  const [inModifica, setInModifica] = useState<string | null>(null);
  const salvaMq = useSalvaUnita(generaleId ?? "");
  const mqScrivibili = !!generaleId && !!puoModificare && p.modifica;
  const dopo = (orderId: string) => vive[vive.findIndex((u) => u.orderId === orderId) + 1]?.orderId ?? null;
  const margini = p.margini && p.importi && valori.size > 0;
  const [dettaglio, apri] = useState<string | null>(null);
  const aliquota = (u: UnitaGenerale) => iva === "scheda" ? u.aliquotaIva ?? null : Number(iva);
  const primaIva = selezione.length ? aliquota(selezione[0]) : null;
  const ivaUnica = primaIva != null && selezione.every(u => aliquota(u) === primaIva);
  const testoLordo = ivaUnica ? `Totale con IVA ${primaIva}%` : "Totale IVA inclusa";
  const risultato = (u: UnitaGenerale) => {
    const r = valori.get(u.orderId);
    return (stima ? r?.margine : r?.c?.margine) ?? null;
  };
  const somma = (f: (u: UnitaGenerale) => number | null | undefined) => vive.reduce((t, u) => t + (f(u) ?? 0), 0);
  const pagamenti = new Map(vive.map((u) => [u.orderId, pagamentiUnita(u)]));

  // Le colonne che chi guarda può vedere. Quelle di tutti i giorni (piano, prezzo, acquirente,
  // pagato, margine) si vedono anche vuote: dicono cosa c'è da compilare. Quelle di dettaglio
  // partono spente se nessuna unità le ha scritte, le più specialistiche partono spente sempre.
  const def = useMemo<ColonnaUnita[]>(() => {
    const vuota = (f: (u: UnitaGenerale) => unknown) => !tutte.some((u) => { const v = f(u); return v !== null && v !== undefined && v !== "" && v !== 0; });
    const senzaMq = !tutte.some(u => u.mq != null && u.mq > 0);
    const colonne: (ColonnaUnita | false)[] = [
      { chiave: "unita", etichetta: "Unità", fissa: true },
      { chiave: "tipologia", etichetta: "Tipologia", spentaDiSerie: vuota((u) => u.tipologia) },
      { chiave: "edificio", etichetta: "Edificio", spentaDiSerie: vuota((u) => u.edificio) },
      { chiave: "piano", etichetta: "Piano", spentaDiSerie: vuota(u => u.piano) },
      { chiave: "mq", etichetta: "m²", destra: true, spentaDiSerie: !mqScrivibili && vuota((u) => u.mq) },
      { chiave: "millesimi", etichetta: "Millesimi", destra: true, spentaDiSerie: vuota((u) => u.millesimi) },
      margini && { chiave: "costoTotale", etichetta: "Costo stimato", destra: true },
      margini && { chiave: "registrato", etichetta: "Costo reale", destra: true },
      p.importi && { chiave: "listino", etichetta: "Prezzo di listino", destra: true },
      p.importi && { chiave: "minimo", etichetta: "Prezzo minimo", destra: true },
      p.importi && { chiave: "prezzo", etichetta: "Prezzo di vendita", destra: true },
      p.importi && { chiave: "varianti", etichetta: "Lavori extra", destra: true, spentaDiSerie: vuota((u) => u.variantiAccettate) },
      { chiave: "stato", etichetta: "Stato" },
      margini && { chiave: "margine", etichetta: stima ? "Margine stimato" : "Margine oggi", destra: true },
      margini && { chiave: "marginePct", etichetta: "Margine %", destra: true },
      margini && { chiave: "costoStimatoMq", etichetta: "Costo stimato €/m²", destra: true, spentaDiSerie: senzaMq },
      margini && { chiave: "costoRealeMq", etichetta: "Costo reale €/m²", destra: true, spentaDiSerie: senzaMq },
      p.importi && { chiave: "ricavoMq", etichetta: "Ricavo previsto €/m²", destra: true, spentaDiSerie: senzaMq },
      p.importi && { chiave: "listinoMq", etichetta: "Listino €/m²", destra: true, spentaDiSerie: true },
      p.importi && { chiave: "prezzoMq", etichetta: "Vendita €/m²", destra: true, spentaDiSerie: !tutte.some(u => euroMq(prezzoVenduto(u), u.mq) != null) },
      margini && { chiave: "margineMq", etichetta: stima ? "Margine stimato €/m²" : "Margine oggi €/m²", destra: true, spentaDiSerie: senzaMq },
      margini && { chiave: "lordo", etichetta: testoLordo, destra: true },
      { chiave: "acquirente", etichetta: "Acquirente", spentaDiSerie: vuota(u => u.acquirente) },
      { chiave: "agenzia", etichetta: "Agenzia", spentaDiSerie: true },
      p.importi && { chiave: "provvigione", etichetta: "Provvigione", destra: true, spentaDiSerie: true },
      { chiave: "rogitoPrevisto", etichetta: "Rogito", spentaDiSerie: vuota((u) => u.dataRogito ?? u.rogitoPrevisto) },
      p.importi && { chiave: "pagato", etichetta: "Pagato", spentaDiSerie: tutte.every(u => u.stato === "libera" && !u.movimenti.length) },
      p.importi && { chiave: "daIncassare", etichetta: "Residuo sul prezzo", destra: true, spentaDiSerie: tutte.every(u => u.stato === "libera" && !u.movimenti.length) },
      p.costi && { chiave: "costi", etichetta: "Costi propri", destra: true, spentaDiSerie: true },
      margini && { chiave: "quotaComuni", etichetta: "Quota costi comuni", destra: true, spentaDiSerie: true },
    ];
    return colonne.filter((c): c is ColonnaUnita => !!c).map((c) => (c.chiave === "pagato" ? { ...c, destra: true } : c));
  }, [tutte, p.importi, p.costi, margini, mqScrivibili, stima, testoLordo]);
  const [vista, scegliVista] = useState("completa");
  const forma = useMemo(() => {
    if (vista === "completa") return def;
    const campi = vista === "commerciale"
      ? ["unita","tipologia","mq","listino","minimo","prezzo","stato","acquirente","agenzia","rogitoPrevisto","pagato","daIncassare"]
      : ["unita","mq","costoTotale","registrato","listino","minimo","prezzo","margine","marginePct","costoStimatoMq","ricavoMq","margineMq"];
    return def.map(c => ({...c, spentaDiSerie: !campi.includes(c.chiave) || (c.chiave.endsWith("Mq") && !tutte.some(u => u.mq))}));
  }, [def,vista,tutte]);
  const colonne = useColonneTabella(vista === "completa" ? "unita_generale" : "unita_generale_" + vista, forma);
  const visibili = colonne.colonne as ColonnaUnita[];

  // Se il bordo fisso taglia una colonna, non mostrare cifre parziali.
  // Una variabile sul contenitore evita di ridisegnare tutte le righe a ogni pixel.
  useLayoutEffect(() => {
    const area = scorrimento.current;
    const table = area?.querySelector("table");
    if (!area || !table) return;
    let precedente = -1;
    let testa: HTMLTableCellElement | undefined;
    const ripristina = () => {
      if (precedente < 1) return;
      area.style.removeProperty(`--taglio-${precedente}`);
      testa?.style.removeProperty("clip-path");
    };
    const aggiorna = () => {
      const celle = table.tHead?.rows[0]?.cells;
      if (!celle?.length) return;
      const bordo = celle[0].getBoundingClientRect().right;
      let indice = -1;
      for (let i = 1; i < celle.length; i++) {
        const col = celle[i].getBoundingClientRect();
        if (col.left >= bordo - 2) break;
        if (col.right > bordo + 1 && col.width < area.clientWidth - celle[0].offsetWidth) {
          indice = i;
          break;
        }
      }
      if (indice === precedente) return;
      ripristina();
      if (indice > 0) {
        area.style.setProperty(`--taglio-${indice}`, "inset(50%)");
        testa = celle[indice];
        testa.style.clipPath = "inset(50%)";
      }
      precedente = indice;
    };
    aggiorna();
    area.addEventListener("scroll", aggiorna, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(aggiorna);
    observer?.observe(area);
    observer?.observe(table);
    return () => {
      area.removeEventListener("scroll", aggiorna);
      observer?.disconnect();
      ripristina();
    };
  }, [visibili]);

  const cella = (c: ColonnaUnita, u: UnitaGenerale) => {
    const pag = pagamenti.get(u.orderId) ?? pagamentiUnita(u);
    const conto = conti.perUnita.get(u.orderId);
    const vuoto = <span className="text-muted-foreground/60">—</span>;
    switch (c.chiave) {
      case "unita":
        return (
          <>
            <button type="button" className="text-left font-medium hover:underline" onClick={(ev) => { ev.stopPropagation(); onApri(u.orderId); }}>
              {u.sigla}
            </button>
            {/* Con la colonna Tipologia spenta la tipologia resta accanto al nome, come prima. */}
            {u.tipologia && !colonne.visibili.has("tipologia") && <span className="ml-1.5 text-xs text-muted-foreground">{u.tipologia}</span>}
            {u.edificio && !colonne.visibili.has("edificio") && <span className="ml-2 text-xs text-muted-foreground" dir="auto">{u.edificio}</span>}
          </>
        );
      case "tipologia": return u.tipologia ?? vuoto;
      case "edificio": return u.edificio ?? vuoto;
      case "piano": return u.piano ? etichettaPiano(u.piano) : vuoto;
      case "mq":
        if (!mqScrivibili) return u.mq !== null ? formattaNumero(u.mq) : vuoto;
        return inModifica === u.orderId ? (
          <input
            autoFocus
            inputMode="decimal"
            aria-label={tr("Metri quadri di {sigla}", { sigla: u.sigla })}
            defaultValue={u.mq !== null ? String(u.mq) : ""}
            disabled={salvaMq.isPending}
            className="w-20 rounded border bg-background px-1.5 py-0.5 text-right tabular-nums"
            onKeyDown={(ev) => {
              if (ev.key === "Escape") { ev.preventDefault(); setInModifica(null); }
              if (ev.key === "Enter") { ev.preventDefault(); (ev.target as HTMLInputElement).blur(); }
            }}
            onBlur={(ev) => {
              const testo = ev.target.value.trim();
              const mq = superficieUnita(testo);
              if (testo && mq === null) {
                toast.error("Inserisci m² positivi con al massimo due decimali.");
                ev.currentTarget.focus();
                return;
              }
              // Testo illeggibile: si lascia com'era, non si cancella il valore buono.
              // Campo svuotato di proposito: si cancella. Uguale a prima: niente scrittura.
              if ((testo === "" || mq !== null) && mq !== u.mq) {
                salvaMq.mutate({ orderId: u.orderId, dati: { mq_commerciali: mq } }, {
                  onError: () => toast.error(`Superficie di ${u.sigla} non salvata. Riprova.`),
                });
              }
              setInModifica(dopo(u.orderId));
            }}
          />
        ) : (
          <button
            type="button"
            className={cn("w-full rounded px-1 text-right hover:bg-muted", u.mq === null && "text-muted-foreground")}
            aria-label={`Modifica m² · ${u.sigla}`} title={tr("Scrivi i metri quadri")}
            onClick={() => setInModifica(u.orderId)}
          >
            {u.mq !== null ? formattaNumero(u.mq) : <span className="text-xs">Inserisci</span>}
          </button>
        );
      case "millesimi": return u.millesimi !== null ? formattaNumero(u.millesimi) : vuoto;
      case "listino": return mqScrivibili && p.importi
        ? <PrezzoUnitaCella generaleId={generaleId!} orderId={u.orderId} sigla={u.sigla} campo="prezzo_listino" valore={u.listino} etichetta="Prezzo di listino" />
        : u.listino !== null ? <span className="text-muted-foreground">{euro(u.listino)}</span> : vuoto;
      case "costoStimatoMq": return euro(euroMq(valori.get(u.orderId)?.stimato, u.mq));
      case "costoRealeMq": return euro(euroMq(valori.get(u.orderId)?.registrato, u.mq));
      case "margineMq": return euro(euroMq(risultato(u), u.mq));
      case "ricavoMq": return <span title={`${u.rogito != null ? "Rogito" : u.trattato != null ? "Trattativa" : "Listino"} netto con lavori extra accettati / m² commerciali`}>{euro(euroMq(conto?.prezzo, u.mq))}</span>;
      case "listinoMq": { const v = euroMq(u.listino, u.mq); return v !== null ? euro(v) : vuoto; }
      case "prezzo": {
        if (mqScrivibili && p.importi && u.stato !== "libera") return <PrezzoUnitaCella
          generaleId={generaleId!} orderId={u.orderId} sigla={u.sigla}
          campo={u.stato === "rogitata" ? "prezzo_rogito" : "prezzo_trattato"}
          valore={u.stato === "rogitata" ? u.rogito : u.trattato} etichetta="Prezzo di vendita" />;
        if (mqScrivibili && u.stato === "libera") return <button type="button" className="rounded py-1 text-xs text-muted-foreground hover:text-primary hover:underline"
          aria-label={`Apri vendita · ${u.sigla}`} onClick={() => onApri(u.orderId)}>Apri vendita</button>;
        const v = u.stato === "libera" ? null : u.rogito ?? u.trattato;
        return v !== null ? <span className="font-medium">{euro(v)}</span> : vuoto;
      }
      case "prezzoMq": { const v = euroMq(prezzoVenduto(u), u.mq); return v !== null ? euro(v) : vuoto; }
      case "varianti": return conto?.varianti ? euro(conto.varianti) : vuoto;
      case "stato":
        return (
          <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs", stileUnita(u).casella)}>
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", stileUnita(u).punto)} aria-hidden="true" />
            {tr(nomeStatoUnita(u))}
          </span>
        );
      case "acquirente": if (inAffitto(u) && u.affitto?.inquilino) return <span className="block max-w-[12rem] truncate text-muted-foreground" dir="auto" title={u.affitto.inquilino}>{u.affitto.inquilino}</span>;
        return u.acquirente ? <span className="block max-w-[12rem] truncate" dir="auto" title={u.acquirente}>{u.acquirente}</span> : vuoto;
      case "agenzia": return u.agenzia ? <span className="block max-w-[10rem] truncate" dir="auto" title={u.agenzia}>{u.agenzia}</span> : vuoto;
      case "provvigione": return u.provvigione ? euro(u.provvigione) : vuoto;
      case "rogitoPrevisto":
        return u.dataRogito ? dataBreve(u.dataRogito)
          : u.rogitoPrevisto ? <span className="text-muted-foreground" title={tr("Previsto")}>{tr("prev. {data}", { data: dataBreve(u.rogitoPrevisto) })}</span> : vuoto;
      case "pagato": return pag.pagato ? euro(pag.pagato) : vuoto;
      case "daIncassare": return pag.residuo !== null ? euro(pag.residuo) : vuoto;
      case "costi": {
        const v = conto ? (conto.costoDiretto ?? 0) + (conto.costoEreditato ?? 0) : 0;
        return v ? euro(v) : vuoto;
      }
      case "quotaComuni": return conto?.quotaComuni != null ? euro(conto.quotaComuni) : vuoto;
      case "minimo": {
        const base = prezzoVenduto(u) ?? u.listino;
        const minimo = u.minimo;
        if (minimo === undefined) return <span className="text-xs text-muted-foreground">{u.scheda ? "Da ricaricare" : "Crea scheda"}</span>;
        const costo = valori.get(u.orderId)?.stimato;
        const avviso = minimo != null && base != null && base < minimo
          ? (prezzoVenduto(u) == null ? "Listino sotto il minimo" : "Vendita sotto il minimo")
          : minimo != null && costo != null && minimo < costo ? "Minimo sotto costo stimato" : "";
        return <div className="flex items-center justify-end gap-2">
          {mqScrivibili ? <PrezzoUnitaCella generaleId={generaleId!} orderId={u.orderId} sigla={u.sigla}
            campo="prezzo_minimo" valore={minimo} etichetta="Prezzo minimo" /> : euro(minimo)}
          {avviso && <span className="text-xs text-orange-800 dark:text-orange-300">{avviso}</span>}
        </div>;
      }
      case "lordo": return <span title={aliquota(u) == null ? "Aliquota da verificare" : `${u.rogito != null ? "Rogito" : u.trattato != null ? "Trattativa" : "Listino"} netto con lavori extra ${euro(conto?.prezzo ?? null)} + IVA ${aliquota(u)}%`}>
        {euro(lordoScenario(conto?.prezzo ?? null, aliquota(u)))}
        {!ivaUnica && aliquota(u) != null && <small className="ml-2 text-muted-foreground">{aliquota(u)}%</small>}
      </span>;
      case "costoTotale": return <span title="Quota simulata del costo finale del piano">{euro(valori.get(u.orderId)?.stimato ?? null)}</span>;
      case "registrato": return <span title="Costi attribuiti finora, inclusa la quota comune">{euro(valori.get(u.orderId)?.registrato ?? null)}</span>;
      case "margine": {
        const v = risultato(u);
        if (v == null) return vuoto;
        return <button type="button" title={stima ? "Prezzo netto − costo stimato. Clic per il dettaglio" : "Prezzo netto − costo reale a oggi. Clic per il dettaglio"} aria-expanded={dettaglio === u.orderId} aria-label={`Calcolo margine · ${u.sigla}`}
          onClick={ev => { ev.stopPropagation(); apri(dettaglio === u.orderId ? null : u.orderId); }}
          className={cn("inline-flex items-center gap-2 rounded py-1 font-medium hover:underline", v < 0 && "text-destructive")}>
          {euro(v)}
          <ChevronDown aria-hidden="true" className={cn("size-3.5 text-muted-foreground", dettaglio === u.orderId && "rotate-180")} />
        </button>;
      }
      case "marginePct": return <span className={cn((risultato(u) ?? 0) < 0 && "text-destructive")} title="Margine diviso per prezzo netto, in percentuale">{percentuale(risultato(u), conto?.prezzo) || vuoto}</span>;
      default: return null;
    }
  };

  const piede = (c: ColonnaUnita): React.ReactNode => {
    switch (c.chiave) {
      case "unita": return tr(totale);
      case "costoStimatoMq": return euro(mediaMq(vive, u => valori.get(u.orderId)?.stimato));
      case "costoRealeMq": return euro(mediaMq(vive, u => valori.get(u.orderId)?.registrato));
      case "ricavoMq": return euro(mediaMq(vive, u => conti.perUnita.get(u.orderId)?.prezzo));
      case "listinoMq": return euro(mediaMq(vive, u => u.listino));
      case "prezzoMq": return euro(mediaMq(vive.filter(u => prezzoVenduto(u) != null), prezzoVenduto));
      case "margineMq": return euro(mediaMq(vive, risultato));
      case "mq": return riepilogo.mq ? <span title="Somma delle superfici inserite">{formattaNumero(riepilogo.mq)}{vive.some(u => !u.mq) ? " parz." : ""}</span> : "—";
      case "millesimi": return formattaNumero(riepilogo.millesimi);
      case "listino": return <span className="text-muted-foreground">{euro(somma((u) => u.listino))}</span>;
      case "prezzo": return vive.some(u => prezzoVenduto(u) != null) ? euro(somma(prezzoVenduto)) : "—";
      case "varianti": return euro(somma((u) => conti.perUnita.get(u.orderId)?.varianti));
      case "provvigione": return euro(somma((u) => u.provvigione));
      case "pagato": return euro((riepilogo.incassato ?? 0) + (riepilogo.permute ?? 0));
      case "daIncassare": return euro(somma((u) => pagamentiUnita(u).residuo));
      case "costi": return euro(somma((u) => { const k = conti.perUnita.get(u.orderId); return k ? (k.costoDiretto ?? 0) + (k.costoEreditato ?? 0) : 0; }));
      case "quotaComuni": return euro(somma((u) => conti.perUnita.get(u.orderId)?.quotaComuni));
      case "lordo": return vive.some(u => aliquota(u) == null || valori.get(u.orderId)?.prezzo == null) ? "—"
        : euro(somma(u => lordoScenario(valori.get(u.orderId)?.prezzo ?? null, aliquota(u))));
      case "costoTotale":
      case "registrato": {
        const campo = c.chiave === "registrato" ? "registrato" : "stimato";
        const leggi = (u: UnitaGenerale) => valori.get(u.orderId)?.[campo];
        return vive.every(u => leggi(u) != null) ? euro(somma(leggi)) : "—";
      }
      case "marginePct":
      case "margine": {
        if (vive.some(u => risultato(u) == null)) return "—";
        const v = somma(risultato);
        if (c.chiave === "marginePct") return percentuale(v, somma(u => valori.get(u.orderId)?.prezzo)) || "—";
        return <span className={cn(v < 0 && "text-destructive")}>{euro(v)}</span>;
      }
      default: return null;
    }
  };

  const taglio = (i: number) => i === 0 ? undefined : { clipPath: `var(--taglio-${i}, none)` };
  const spazio = (c: ColonnaUnita, i: number) => cn(i === 0 ? "unita-fissa min-w-32 px-4" : i === visibili.length - 1 ? "pl-2 pr-4" : "px-3",
    c.destra && "text-right", ["listino","prezzo","minimo","costoTotale","registrato","lordo"].includes(c.chiave) && "min-w-36",
    c.chiave === "margine" && "min-w-36");

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b bg-muted/30 px-3 py-2">
        {margini && conPiano && <div role="group" aria-label="Base di calcolo" className="flex items-center rounded-md border bg-background p-0.5">
          <span className="px-2 text-xs text-muted-foreground">Calcola margine</span>
          {[true,false].map(v => <button key={String(v)} type="button" aria-pressed={stima === v} onClick={() => cambiaStima(v)}
            className={cn("rounded px-3 py-1 text-xs font-medium", stima === v ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}>
            {v ? "Stima finale" : "Oggi"}
          </button>)}
        </div>}
        {margini && conPiano && <span className="text-xs text-muted-foreground">{stima ? origine + (criteri && Object.keys(criteri).length ? " · Residui per categoria" : " · Costi comuni " + NOMI_CRITERIO[conti.criterio]) : "Prezzo netto − costi attribuiti finora · esclude i costi a finire"}</span>}
        <div className="flex-1" />
        {margini && <label className="text-xs text-muted-foreground">Simula IVA
          <select className="ml-1 rounded border bg-background p-1 text-foreground" value={iva} onChange={e => cambiaIva(e.target.value)}>
            <option value="scheda">Da scheda</option><option value="0">0%</option><option value="4">4%</option><option value="10">10%</option><option value="22">22%</option>
          </select>
        </label>}
        <select aria-label="Vista colonne unità" className="rounded-md border bg-background px-2 py-1.5 text-xs" value={vista} onChange={e=>scegliVista(e.target.value)}>
          <option value="completa">Completa</option>
          <option value="commerciale">Commerciale</option>
          {margini && <option value="economica">Economica</option>}
        </select>
        <SceltaColonne colonne={colonne} />
        <div className="flex items-center rounded-md border bg-background">
          {[-1, 1].map(verso => <button key={verso} type="button" className="p-1.5 hover:bg-muted"
            aria-label={verso < 0 ? "Scorri a sinistra" : "Scorri a destra"}
            onClick={() => {
              const area = scorrimento.current;
              if (!area) return;
              const intestazioni = Array.from(area.querySelectorAll("thead th"));
              const origineX = intestazioni[1]?.getBoundingClientRect().left;
              if (origineX == null) return;
              const passi = intestazioni.slice(1).map(th => th.getBoundingClientRect().left - origineX);
              const x = verso > 0 ? passi.find(n => n > area.scrollLeft + 2)
                : passi.reverse().find(n => n < area.scrollLeft - 2);
              area.scrollTo({ left: x ?? (verso > 0 ? area.scrollWidth : 0), behavior: "auto" });
            }}>
            {verso < 0 ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
          </button>)}
        </div>
      </div>
      <div ref={scorrimento} role="region" aria-label="Tabella unità scorrevole" tabIndex={0} className="unita-scorrimento overflow-auto overscroll-x-contain focus-visible:ring-2 focus-visible:ring-inset">
        <table className="unita-griglia w-max min-w-full text-sm [&_tfoot]:text-[13px]">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              {visibili.map((c, i) => (
                <TestaOrdinabile key={c.chiave} chiave={c.chiave} etichetta={tr(c.etichetta)} destra={c.destra}
                  ordinamento={ordinamento} onOrdina={onOrdina}
                  className={cn("whitespace-nowrap font-medium", spazio(c, i))} />
              ))}
            </tr>
          </thead>
          <tbody className="text-foreground">
            {vive.map((u) => (
              <Fragment key={u.orderId}>
              <tr className="unita-riga group cursor-pointer" onClick={() => onApri(u.orderId)}>
                {visibili.map((c, i) => (
                  <td key={c.chiave} style={taglio(i)}
                    className={cn("whitespace-nowrap py-2.5", spazio(c, i), c.destra && "tabular-nums", c.chiave !== "unita" && c.chiave !== "stato" && "text-[13px]")}
                    onClick={mqScrivibili && (["mq", "listino", "prezzo"].includes(c.chiave) || (c.chiave === "minimo" && u.minimo !== undefined)) ? (ev) => ev.stopPropagation() : undefined}>
                    {cella(c, u)}
                  </td>
                ))}
              </tr>
              {margini && dettaglio === u.orderId && colonne.visibili.has("margine") && valori.has(u.orderId) && (
                <tr className="bg-muted/30"><td colSpan={visibili.length}><div className="sticky left-0 max-w-[min(960px,70vw)]">
                  <ConfrontoUnita riga={valori.get(u.orderId)!} conti={conti} origine={origine} />
                </div></td></tr>
              )}
              </Fragment>
            ))}
          </tbody>
          {vive.length > 1 && (
            <tfoot>
              <tr className="border-t bg-muted/30 font-medium">
                {visibili.map((c, i) => (
                  <td key={c.chiave} style={taglio(i)} className={cn("whitespace-nowrap py-2.5", spazio(c, i), c.destra && "tabular-nums")}>{piede(c)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {margini && <TotaliIvaUnita key={JSON.stringify(selezione.map(u => u.orderId).sort())} iva={iva}
        righe={selezione.map(u => ({
          prezzo: valori.get(u.orderId)?.prezzo ?? null,
          vendita: valori.get(u.orderId)?.vendita ?? null,
          aliquota: aliquota(u),
        }))} />}
      {margini && piano && generaleId && <VerificaMargini chiaveScenari={chiaveScenari} criteri={criteri} salvaRiparto={salvaRiparto} key={generaleId + origine + JSON.stringify(criteri)} piano={piano} origine={origine}
        generaleId={generaleId} righe={Array.from(valori.values())} />}
    </div>
  );
}
