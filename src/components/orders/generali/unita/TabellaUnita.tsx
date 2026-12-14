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
import { useMemo, useState } from "react";
import { NOMI_STATO, etichettaPiano, type ElencoUnita, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { formattaNumero, pagamentiUnita, type ContiUnita, type RiepilogoVendite } from "@/lib/orders/generali/unitaConti";
import { STILE_STATO, dataBreve, euroPreciso as euro } from "@/components/orders/generali/unita/aspetto";
import { useSalvaUnita } from "@/hooks/useGeneraleUnita";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import { leggiMq } from "@/components/orders/generali/design/SuperficieAMano";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import type { Ordinamento, ValoreOrdinabile } from "@/lib/tabelle/ordinamento";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PrezzoUnitaCella } from "./PrezzoUnitaCella";

type ColonnaUnita = ColonnaTabella & { destra?: boolean };

const euroMq = (importo: number | null, mq: number | null) =>
  importo !== null && mq !== null && mq > 0 ? Math.round(importo / mq) : null;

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
    case "listino": return u.listino;
    case "listinoMq": return euroMq(u.listino, u.mq);
    case "prezzo": return prezzoVenduto(u);
    case "prezzoMq": return euroMq(prezzoVenduto(u), u.mq);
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
  elenco: ElencoUnita;
  /** Tutte le unità vive, non solo la pagina: decidono quali colonne sono vuote. */
  tutte: UnitaGenerale[];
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

export function TabellaUnita({ elenco, tutte, conti, riepilogo, onApri, generaleId, puoModificare, totale = "Totale", ordinamento = null, onOrdina }: Props) {
  const tr = useT();
  const p = elenco.permessi;
  const vive = elenco.unita;
  const [inModifica, setInModifica] = useState<string | null>(null);
  const salvaMq = useSalvaUnita(generaleId ?? "");
  const mqScrivibili = !!generaleId && !!puoModificare && p.modifica;
  const dopo = (orderId: string) => vive[vive.findIndex((u) => u.orderId === orderId) + 1]?.orderId ?? null;
  const margini = p.margini && conti.costiComuni !== null;
  const somma = (f: (u: UnitaGenerale) => number | null | undefined) => vive.reduce((t, u) => t + (f(u) ?? 0), 0);
  const pagamenti = new Map(vive.map((u) => [u.orderId, pagamentiUnita(u)]));

  // Le colonne che chi guarda può vedere. Quelle di tutti i giorni (piano, prezzo, acquirente,
  // pagato, margine) si vedono anche vuote: dicono cosa c'è da compilare. Quelle di dettaglio
  // partono spente se nessuna unità le ha scritte, le più specialistiche partono spente sempre.
  const def = useMemo<ColonnaUnita[]>(() => {
    const vuota = (f: (u: UnitaGenerale) => unknown) => !tutte.some((u) => { const v = f(u); return v !== null && v !== undefined && v !== "" && v !== 0; });
    const colonne: (ColonnaUnita | false)[] = [
      { chiave: "unita", etichetta: "Unità", fissa: true },
      { chiave: "tipologia", etichetta: "Tipologia", spentaDiSerie: vuota((u) => u.tipologia) },
      { chiave: "edificio", etichetta: "Edificio", spentaDiSerie: vuota((u) => u.edificio) },
      { chiave: "piano", etichetta: "Piano" },
      { chiave: "mq", etichetta: "m²", destra: true, spentaDiSerie: !mqScrivibili && vuota((u) => u.mq) },
      { chiave: "millesimi", etichetta: "Millesimi", destra: true, spentaDiSerie: vuota((u) => u.millesimi) },
      p.importi && { chiave: "listino", etichetta: "Prezzo di listino", destra: true },
      p.importi && { chiave: "listinoMq", etichetta: "Listino €/m²", destra: true, spentaDiSerie: vuota((u) => euroMq(u.listino, u.mq)) },
      p.importi && { chiave: "prezzo", etichetta: "Prezzo di vendita", destra: true },
      p.importi && { chiave: "prezzoMq", etichetta: "Prezzo €/m²", destra: true, spentaDiSerie: true },
      p.importi && { chiave: "varianti", etichetta: "Varianti", destra: true, spentaDiSerie: vuota((u) => u.variantiAccettate) },
      { chiave: "stato", etichetta: "Stato" },
      { chiave: "acquirente", etichetta: "Acquirente" },
      { chiave: "agenzia", etichetta: "Agenzia", spentaDiSerie: true },
      p.importi && { chiave: "provvigione", etichetta: "Provvigione", destra: true, spentaDiSerie: true },
      { chiave: "rogitoPrevisto", etichetta: "Rogito", spentaDiSerie: vuota((u) => u.dataRogito ?? u.rogitoPrevisto) },
      p.importi && { chiave: "pagato", etichetta: "Pagato" },
      p.importi && { chiave: "daIncassare", etichetta: "Residuo sul prezzo", destra: true },
      p.costi && { chiave: "costi", etichetta: "Costi propri", destra: true, spentaDiSerie: true },
      margini && { chiave: "quotaComuni", etichetta: "Quota costi comuni", destra: true, spentaDiSerie: true },
      margini && { chiave: "margine", etichetta: "Margine oggi", destra: true },
      margini && { chiave: "marginePct", etichetta: "Margine oggi %", destra: true },
    ];
    return colonne.filter((c): c is ColonnaUnita => !!c).map((c) => (c.chiave === "pagato" ? { ...c, destra: true } : c));
  }, [tutte, p.importi, p.costi, margini, mqScrivibili]);
  const colonne = useColonneTabella("unita_generale", def);
  const visibili = colonne.colonne as ColonnaUnita[];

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
            {u.edificio && !colonne.visibili.has("edificio") && <p className="text-xs text-muted-foreground" dir="auto">{u.edificio}</p>}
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
              const mq = leggiMq(testo);
              // Testo illeggibile: si lascia com'era, non si cancella il valore buono.
              // Campo svuotato di proposito: si cancella. Uguale a prima: niente scrittura.
              if ((testo === "" || mq !== null) && mq !== u.mq) {
                salvaMq.mutate({ orderId: u.orderId, dati: { mq_commerciali: mq } });
              }
              setInModifica(dopo(u.orderId));
            }}
          />
        ) : (
          <button
            type="button"
            className={cn("w-full rounded px-1 text-right hover:bg-muted", u.mq === null && "text-muted-foreground")}
            title={tr("Scrivi i metri quadri")}
            onClick={() => setInModifica(u.orderId)}
          >
            {u.mq !== null ? formattaNumero(u.mq) : "—"}
          </button>
        );
      case "millesimi": return u.millesimi !== null ? formattaNumero(u.millesimi) : vuoto;
      case "listino": return mqScrivibili && p.importi
        ? <PrezzoUnitaCella generaleId={generaleId!} orderId={u.orderId} sigla={u.sigla} campo="prezzo_listino" valore={u.listino} etichetta="Prezzo di listino" />
        : u.listino !== null ? <span className="text-muted-foreground">{euro(u.listino)}</span> : vuoto;
      case "listinoMq": { const v = euroMq(u.listino, u.mq); return v !== null ? euro(v) : vuoto; }
      case "prezzo": {
        if (mqScrivibili && p.importi && u.stato !== "libera") return <PrezzoUnitaCella
          generaleId={generaleId!} orderId={u.orderId} sigla={u.sigla}
          campo={u.stato === "rogitata" ? "prezzo_rogito" : "prezzo_trattato"}
          valore={u.stato === "rogitata" ? u.rogito : u.trattato} etichetta="Prezzo di vendita" />;
        const v = u.stato === "libera" ? null : u.rogito ?? u.trattato;
        return v !== null ? <span className="font-medium">{euro(v)}</span> : vuoto;
      }
      case "prezzoMq": { const v = euroMq(prezzoVenduto(u), u.mq); return v !== null ? euro(v) : vuoto; }
      case "varianti": return conto?.varianti ? euro(conto.varianti) : vuoto;
      case "stato":
        return (
          <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs", STILE_STATO[u.stato].casella)}>
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STILE_STATO[u.stato].punto)} aria-hidden="true" />
            {tr(NOMI_STATO[u.stato].una)}
          </span>
        );
      case "acquirente": return u.acquirente ? <span className="block max-w-[12rem] truncate" dir="auto" title={u.acquirente}>{u.acquirente}</span> : vuoto;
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
      case "margine": return <span className={cn("font-medium", (conto?.margine ?? 0) < 0 && "text-destructive")}>{euro(conto?.margine ?? null)}</span>;
      case "marginePct": {
        if (conto?.margine == null || !conto.prezzo) return vuoto;
        const pct = (conto.margine / conto.prezzo) * 100;
        return <span className={cn(pct < 0 && "text-destructive")}>{`${pct.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`}</span>;
      }
      default: return null;
    }
  };

  const piede = (c: ColonnaUnita): React.ReactNode => {
    switch (c.chiave) {
      case "unita": return tr(totale);
      case "mq": return formattaNumero(riepilogo.mq);
      case "millesimi": return formattaNumero(riepilogo.millesimi);
      case "listino": return <span className="text-muted-foreground">{euro(somma((u) => u.listino))}</span>;
      case "prezzo": return euro(somma(prezzoVenduto));
      case "varianti": return euro(somma((u) => conti.perUnita.get(u.orderId)?.varianti));
      case "provvigione": return euro(somma((u) => u.provvigione));
      case "pagato": return euro((riepilogo.incassato ?? 0) + (riepilogo.permute ?? 0));
      case "daIncassare": return euro(somma((u) => pagamentiUnita(u).residuo));
      case "costi": return euro(somma((u) => { const k = conti.perUnita.get(u.orderId); return k ? (k.costoDiretto ?? 0) + (k.costoEreditato ?? 0) : 0; }));
      case "quotaComuni": return euro(somma((u) => conti.perUnita.get(u.orderId)?.quotaComuni));
      case "margine": {
        const v = somma((u) => conti.perUnita.get(u.orderId)?.margine);
        return <span className={cn(v < 0 && "text-destructive")}>{euro(v)}</span>;
      }
      default: return null;
    }
  };

  const spazio = (c: ColonnaUnita, i: number) => cn(i === 0 ? "pl-4 pr-2" : i === visibili.length - 1 ? "pl-2 pr-4" : "px-2", c.destra && "text-right");

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-1.5">
        <span className="text-xs text-muted-foreground">
          {ordinamento ? tr("Ordinate per «{colonna}» · clic sulla testa per cambiare", { colonna: tr(def.find((c) => c.chiave === ordinamento.chiave)?.etichetta ?? "") })
            : tr("Clic sulla testa di una colonna per ordinare")}
        </span>
        <SceltaColonne colonne={colonne} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              {visibili.map((c, i) => (
                <TestaOrdinabile key={c.chiave} chiave={c.chiave} etichetta={tr(c.etichetta)} destra={c.destra}
                  ordinamento={ordinamento} onOrdina={onOrdina}
                  className={cn("whitespace-nowrap py-2.5 font-medium", spazio(c, i))} />
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {vive.map((u) => (
              <tr key={u.orderId} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => onApri(u.orderId)}>
                {visibili.map((c, i) => (
                  <td key={c.chiave}
                    className={cn("whitespace-nowrap py-2.5", spazio(c, i), c.destra && "tabular-nums", c.chiave !== "unita" && c.chiave !== "stato" && "text-[13px]")}
                    onClick={mqScrivibili && ["mq", "listino", "prezzo"].includes(c.chiave) ? (ev) => ev.stopPropagation() : undefined}>
                    {cella(c, u)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {vive.length > 1 && (
            <tfoot>
              <tr className="border-t bg-muted/30 text-sm font-medium">
                {visibili.map((c, i) => (
                  <td key={c.chiave} className={cn("whitespace-nowrap py-2.5", spazio(c, i), c.destra && "tabular-nums")}>{piede(c)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
