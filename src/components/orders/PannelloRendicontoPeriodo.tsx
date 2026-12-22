import { bloccoBozza } from "@/lib/rendiconti/controlliBozza";
/**
 * La finestra dei rendiconti di periodo (19/12/2026; prima pannello laterale, che a Florin non piaceva): si apre da «Da fatturare» e da «Storico
 * mensili» su un committente, su una sua commessa o su un rendiconto già fatto. Prima tutto questo si
 * accodava sotto la tabella, e con tanti committenti si perdeva il segno.
 * Dentro: le giornate in attesa (si aprono una per una) e `SalAppalto` per comporre, mandare e fatturare.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, FilePlus2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import SalAppalto from "@/components/orders/SalAppalto";
import { RendicontoGiornalieroEditor } from "@/components/orders/RendicontoGiornalieroEditor";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { riassuntoTestata } from "@/lib/rendiconti/rendicontiGiornalieri";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";
import { cn } from "@/lib/utils";

export interface BersaglioPannello {
  committenteId: string;
  committente: string;
  /** Una sola commessa; assente = tutte le commesse del committente (rendiconto unico). */
  orderId?: string | null;
  commessa?: string | null;
  /** Dallo storico: si mostra solo questo rendiconto di periodo. */
  salId?: string | null;
  inAttesa?: RendicontoAzienda[];
}

const giornoIT = (iso: string | null) => {
  if (!iso) return "";
  const [a, m, g] = iso.split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};

export function PannelloRendicontoPeriodo({ bersaglio, onClose }: { bersaglio: BersaglioPannello | null; onClose: () => void }) {
  const tr = useT();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const { canViewOrderAmounts, canEditOrders } = permessi;
  const blocco = bloccoBozza(permessi);
  const [giornateAperte, setGiornateAperte] = useState<boolean | null>(null);
  const [richiesta, setRichiesta] = useState(0);
  const [editor, setEditor] = useState<{ id: string; orderId: string } | null>(null);
  const b = bersaglio;
  const giornate = b?.inAttesa ?? [];
  const totale = giornate.reduce((s, r) => s + (Number(r.totale) || 0), 0);
  const senzaPrezzo = giornate.reduce((s, r) => s + (r.senza_prezzo || 0), 0);
  const commesse = new Set(giornate.map((r) => r.order_id)).size;
  const perCommessa = !b?.orderId && commesse > 1;
  // Poche giornate si vedono subito; tante restano chiuse finché non servono.
  const mostraGiornate = giornateAperte ?? (senzaPrezzo > 0 || giornate.length <= 8);
  // Dallo storico si guarda un rendiconto già fatto: niente invito a comporne uno nuovo.
  const daComporre = !b?.salId && giornate.length > 0;

  return (
    <Dialog open={!!b} onOpenChange={(o) => { if (!o && !editor) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        {b && <>
          <DialogHeader className="shrink-0 border-b bg-white px-4 py-3 text-left">
            <DialogTitle className="pr-8 text-base">{b.committente}</DialogTitle>
            <DialogDescription className="text-xs">
              {b.salId ? tr("Rendiconto di periodo") : b.orderId ? b.commessa : tr("Una bozza per contratto")}
              {b.salId && b.commessa ? ` · ${b.commessa}` : ""}
            </DialogDescription>
          </DialogHeader>

          {/* Scorre solo il corpo: la testata e la X di chiusura restano sempre in vista. */}
          <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Il passo da fare, in testa: quanto c'è da mettere nel rendiconto e il pulsante per farlo. */}
          {daComporre ? (
            <section className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-orange-50/60 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">{tr("Da mettere nel rendiconto")}</p>
                <p className="text-lg font-bold tabular-nums text-slate-900">{formatCurrency(totale)}</p>
              </div>
              <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <div><dt className="inline text-slate-500">{tr("Giornalieri e gruppi diretti")} </dt><dd className="inline font-semibold tabular-nums">{giornate.length}</dd></div>
                <div><dt className="inline text-slate-500">{tr("Periodo")} </dt><dd className="inline font-semibold tabular-nums">{giornoIT(giornate[0].data)} – {giornoIT(giornate[giornate.length - 1].data)}</dd></div>
                {!b.orderId && <div><dt className="inline text-slate-500">{tr("Commesse")} </dt><dd className="inline font-semibold tabular-nums">{commesse}</dd></div>}
              </dl>
              {!blocco && (
                <Button className="ml-auto" onClick={() => setRichiesta((n) => n + 1)}>
                  <FilePlus2 className="mr-1.5 h-4 w-4" /> {tr("Verifica anteprima")}
                </Button>
              )}
              {senzaPrezzo > 0 && (
                <p role="alert" className="flex w-full items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {senzaPrezzo} {tr("senza prezzo")} · {tr("Apri il giornaliero o la commessa e completa i prezzi.")}
                </p>
              )}
            </section>
          ) : !b.salId && (
            <p className="flex items-center gap-1.5 border-b bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tr("Niente in attesa: le giornate confermate sono già tutte in un rendiconto.")}
            </p>
          )}

          {giornate.length > 0 && (
            <section className="border-b">
              <button type="button" aria-expanded={mostraGiornate} onClick={() => setGiornateAperte(!mostraGiornate)}
                className="flex w-full items-center gap-2 px-4 py-2 text-left text-xs hover:bg-slate-50">
                {mostraGiornate ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                <span className="font-semibold text-slate-900">{tr("Giornalieri e gruppi diretti")}</span>
                <span className="tabular-nums text-slate-500">{giornate.length}</span>
                {!mostraGiornate && <span className="text-slate-500">{tr("Mostra")}</span>}
              </button>
              {mostraGiornate && (
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sr-only"><tr><th>{tr("Giorno")}</th><th>{tr("N.")}</th>{perCommessa && <th>{tr("Commessa")}</th>}<th>{tr("Contenuto")}</th><th>{tr("Totale")}</th><th /></tr></thead>
                    <tbody>
                      {giornate.map((r) => (
                        <tr key={r.id} className={cn("border-t border-slate-100", r.senza_prezzo > 0 && "bg-amber-50/60")}>
                          <td className="whitespace-nowrap py-1 pl-9 pr-2 tabular-nums">{giornoIT(r.data)}</td>
                          <td className="whitespace-nowrap px-2 py-1 tabular-nums text-slate-500">
                            {r.sciolte
                              ? <span title={tr("Righe confermate scritte direttamente sulla commessa, senza rendiconto del giorno")}>{tr("Sulla commessa")}</span>
                              : <>{tr("N.")} {r.numero ?? "—"}</>}
                          </td>
                          {perCommessa && <td className="max-w-[12rem] truncate px-2 py-1" title={r.commessa_nome}>{r.commessa_codice ?? r.commessa_nome}</td>}
                          <td className="px-2 py-1 text-slate-600">
                            {riassuntoTestata(r, tr)}
                            {r.senza_prezzo > 0 && <span className="ml-1 font-medium text-amber-700">({r.senza_prezzo} {tr("senza prezzo")})</span>}
                          </td>
                          <td className="px-2 py-1 text-right font-semibold tabular-nums">{formatCurrency(Number(r.totale) || 0)}</td>
                          <td className="py-1 pl-1 pr-3 text-right">
                            {r.sciolte
                              ? <Button asChild size="sm" variant={r.senza_prezzo > 0 ? "outline" : "ghost"} className="h-6 px-2 text-xs">
                                  <Link to={`/azienda/ordini/${r.order_id}`} target="_blank" rel="noreferrer">{tr("Commessa")}<ExternalLink className="ml-1 h-3 w-3" /></Link>
                                </Button>
                              : <Button size="sm" variant={r.senza_prezzo > 0 ? "outline" : "ghost"} className="h-6 px-2 text-xs" onClick={() => setEditor({ id: r.id, orderId: r.order_id })}>{tr("Apri")}</Button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <div className="p-2">
            <SalAppalto
              key={`${b.committenteId}-${b.orderId ?? "tutte"}-${b.salId ?? ""}`}
              committenteId={b.committenteId}
              orderId={b.orderId ?? null}
              soloSalId={b.salId ?? null}
              puoModificare={canEditOrders}
              vedeImporti={canViewOrderAmounts}
              richiestaComponi={daComporre ? richiesta : undefined}
              senzaCornice
            />
          </div>
          </div>
        </>}
      </DialogContent>
      {editor && (
        <RendicontoGiornalieroEditor key={editor.id} orderId={editor.orderId} rendicontoId={editor.id} puoModificare={canEditOrders}
          onClose={() => {
            setEditor(null);
            for (const k of ["appalto-rendiconto", "appalto-sal", "rendiconti-azienda"]) void qc.invalidateQueries({ queryKey: [k] });
          }} />
      )}
    </Dialog>
  );
}
