// src/components/orders/generali/unita/TabellaUnita.tsx
// Le unità in tabella (da tablet e computer): prezzi, stato, acquirente, pagato, margine.
// Una riga si apre come una casella del tabellone.
//
// I m² si scrivono qui, nella cella (16/11/2026): servono ai €/m² dell'operazione e finora si
// potevano mettere solo aprendo l'unità, una finestra per volta — su 26 unità nessuno lo fa, e
// infatti nel database 50 unità su 77 non hanno i metri quadri. Invio salva e passa alla
// successiva, così si compila la colonna di seguito.
import { useState } from "react";
import { NOMI_STATO, confrontaUnita, etichettaPiano, prezzoConVarianti, unitaVive, type ElencoUnita } from "@/lib/orders/generali/unita";
import { formattaNumero, pagamentiUnita, type ContiUnita, type RiepilogoVendite } from "@/lib/orders/generali/unitaConti";
import { STILE_STATO, euro } from "@/components/orders/generali/unita/aspetto";
import { useSalvaUnita } from "@/hooks/useGeneraleUnita";
import { leggiMq } from "@/components/orders/generali/design/SuperficieAMano";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  elenco: ElencoUnita;
  conti: ContiUnita;
  riepilogo: RiepilogoVendite;
  onApri: (orderId: string) => void;
  /** Con questo i m² si scrivono nella cella. */
  generaleId?: string;
  puoModificare?: boolean;
  totale?: string;
}

export function TabellaUnita({ elenco, conti, riepilogo, onApri, generaleId, puoModificare, totale = "Totale" }: Props) {
  const tr = useT();
  const p = elenco.permessi;
  const vive = [...unitaVive(elenco.unita)].sort(confrontaUnita);
  const [inModifica, setInModifica] = useState<string | null>(null);
  const salvaMq = useSalvaUnita(generaleId ?? "");
  const mqScrivibili = !!generaleId && !!puoModificare;
  const dopo = (orderId: string) => vive[vive.findIndex((u) => u.orderId === orderId) + 1]?.orderId ?? null;
  const margini = p.margini && conti.costiComuni !== null;
  const totaleMargine = margini ? vive.reduce((t, u) => t + (conti.perUnita.get(u.orderId)?.margine ?? 0), 0) : null;
  const somma = (f: (u: (typeof vive)[number]) => number | null) => vive.reduce((t, u) => t + (f(u) ?? 0), 0);
  // Le colonne vuote su tutte le righe non si mostrano (07/12/2026): su Via Callimaco 28 piano,
  // millesimi, prezzo, acquirente e pagato erano «—» ovunque. Ricompaiono appena qualcuno le scrive.
  // I m² restano quando si possono scrivere: è qui che si compilano.
  const pagamenti = new Map(vive.map((u) => [u.orderId, pagamentiUnita(u)]));
  const col = {
    piano: vive.some((u) => u.piano),
    mq: mqScrivibili || vive.some((u) => u.mq !== null),
    millesimi: vive.some((u) => u.millesimi !== null),
    listino: p.importi && vive.some((u) => u.listino !== null),
    prezzo: p.importi && vive.some((u) => u.stato !== "libera"),
    acquirente: vive.some((u) => u.acquirente),
    pagato: p.importi && vive.some((u) => !!pagamenti.get(u.orderId)?.pagato),
    daIncassare: p.importi && vive.some((u) => pagamenti.get(u.orderId)?.residuo != null),
  };
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-medium">{tr("Unità")}</th>
            {col.piano && <th className="px-2 py-2 font-medium">{tr("Piano")}</th>}
            {col.mq && <th className="px-2 py-2 text-right font-medium">m²</th>}
            {col.millesimi && <th className="px-2 py-2 text-right font-medium">‰</th>}
            {col.listino && <th className="px-2 py-2 text-right font-medium">{tr("Listino")}</th>}
            {col.prezzo && <th className="px-2 py-2 text-right font-medium">{tr("Prezzo")}</th>}
            <th className="px-2 py-2 font-medium">{tr("Stato")}</th>
            {col.acquirente && <th className="px-2 py-2 font-medium">{tr("Acquirente")}</th>}
            {col.pagato && <th className="px-2 py-2 text-right font-medium">{tr("Pagato")}</th>}
            {col.daIncassare && <th className="px-2 py-2 text-right font-medium">{tr("Da incassare")}</th>}
            {margini && <th className="px-3 py-2 text-right font-medium">{tr("Margine")}</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {vive.map((u) => {
            const pag = pagamenti.get(u.orderId) ?? pagamentiUnita(u);
            const conto = conti.perUnita.get(u.orderId);
            return (
              <tr key={u.orderId} className="cursor-pointer hover:bg-muted/40" onClick={() => onApri(u.orderId)}>
                <td className="px-3 py-2">
                  <button type="button" className="text-left font-medium hover:underline" onClick={(ev) => { ev.stopPropagation(); onApri(u.orderId); }}>
                    {u.sigla}
                  </button>
                  {u.tipologia && <span className="ml-1.5 text-xs text-muted-foreground">{u.tipologia}</span>}
                  {u.edificio && <p className="text-xs text-muted-foreground" dir="auto">{u.edificio}</p>}
                </td>
                {col.piano && <td className="px-2 py-2 text-xs">{u.piano ? etichettaPiano(u.piano) : "—"}</td>}
                {col.mq && <td className="px-2 py-2 text-right tabular-nums" onClick={(ev) => mqScrivibili && ev.stopPropagation()}>
                  {!mqScrivibili ? (
                    u.mq !== null ? formattaNumero(u.mq) : "—"
                  ) : inModifica === u.orderId ? (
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
                  )}
                </td>}
                {col.millesimi && <td className="px-2 py-2 text-right tabular-nums">{u.millesimi !== null ? formattaNumero(u.millesimi) : "—"}</td>}
                {col.listino && <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{euro(u.listino)}</td>}
                {col.prezzo && <td className="px-2 py-2 text-right tabular-nums">{u.stato === "libera" ? "—" : euro(prezzoConVarianti(u))}</td>}
                <td className="px-2 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", STILE_STATO[u.stato].punto)} aria-hidden="true" />
                    {tr(NOMI_STATO[u.stato].una)}
                  </span>
                </td>
                {col.acquirente && <td className="max-w-[12rem] truncate px-2 py-2 text-xs" dir="auto">{u.acquirente ?? "—"}</td>}
                {col.pagato && <td className="px-2 py-2 text-right tabular-nums">{pag.pagato ? euro(pag.pagato) : "—"}</td>}
                {col.daIncassare && <td className="px-2 py-2 text-right tabular-nums">{pag.residuo !== null ? euro(pag.residuo) : "—"}</td>}
                {margini && (
                  <td className={cn("px-3 py-2 text-right tabular-nums", (conto?.margine ?? 0) < 0 && "text-destructive")}>{euro(conto?.margine ?? null)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
        {vive.length > 1 && (
          <tfoot>
            <tr className="border-t bg-muted/30 text-sm font-medium">
              <td className="px-3 py-2">{tr(totale)}</td>
              {col.piano && <td className="px-2 py-2" />}
              {col.mq && <td className="px-2 py-2 text-right tabular-nums">{formattaNumero(riepilogo.mq)}</td>}
              {col.millesimi && <td className="px-2 py-2 text-right tabular-nums">{formattaNumero(riepilogo.millesimi)}</td>}
              {col.listino && <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{euro(somma((u) => u.listino))}</td>}
              {col.prezzo && <td className="px-2 py-2 text-right tabular-nums">{euro(somma((u) => (u.stato === "libera" ? null : prezzoConVarianti(u))))}</td>}
              <td className="px-2 py-2" colSpan={col.acquirente ? 2 : 1} />
              {col.pagato && <td className="px-2 py-2 text-right tabular-nums">{euro((riepilogo.incassato ?? 0) + (riepilogo.permute ?? 0))}</td>}
              {col.daIncassare && <td className="px-2 py-2 text-right tabular-nums">{euro(riepilogo.daIncassare)}</td>}
              {margini && <td className={cn("px-3 py-2 text-right tabular-nums", (totaleMargine ?? 0) < 0 && "text-destructive")}>{euro(totaleMargine)}</td>}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
