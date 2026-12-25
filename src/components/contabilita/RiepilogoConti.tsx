import { useDeferredValue, useMemo } from "react";
import { Search, Wallet } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import { Input } from "@/components/ui/input";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { riepilogoConti } from "@/lib/contabilita/riepilogoConti";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";
import { TabellaContabile } from "./TabellaContabile";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";

const GRUPPI = [["costi", "Costi"], ["ricavi", "Ricavi"], ["liquidita", "Cassa e banche"]] as const;

export function RiepilogoConti({ scritture, conti, anno, onRiprova }: { scritture: Scrittura[]; conti: ContoContabile[]; anno: number; onRiprova: () => void }) {
  const t = useT();
  // Gruppo e ricerca nell'indirizzo: tornando dal mastrino si ritrova lo stesso elenco.
  const [params, setParams] = useSearchParams();
  const scrivi = (cambi: Record<string, string>, replace = true) => setParams((prima) => {
    const dopo = new URLSearchParams(prima);
    for (const [k, v] of Object.entries(cambi)) { if (v) dopo.set(k, v); else dopo.delete(k); }
    return dopo;
  }, { replace });
  const chiesto = params.get("ri_gruppo");
  const gruppo = chiesto === "ricavi" || chiesto === "liquidita" ? chiesto : "costi";
  const { testo: cerca, scriviTesto: setCerca } = useRicercaUrl(params.get("ri_cerca") ?? "", (v) => scrivi({ ri_cerca: v }));
  const dati = useMemo(() => riepilogoConti(scritture, conti), [scritture, conti]);
  // «always»: in italiano 2200 resterebbe senza il punto delle migliaia.
  const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(Math.abs(n) < 0.005 ? 0 : n);
  const q = useDeferredValue(cerca).trim().toLocaleLowerCase();
  const righe = dati[gruppo].filter(s => `${s.conto.codice} ${s.conto.descrizione}`.toLocaleLowerCase().includes(q));
  const totali = righe.reduce((n, s) => ({ dare: n.dare + Math.round(s.dare * 100), avere: n.avere + Math.round(s.avere * 100), saldo: n.saldo + Math.round(s.saldo * 100) }), { dare: 0, avere: 0, saldo: 0 });
  if (dati.incompleto) return <FiscalQueryState loading={false} error onRetry={onRiprova} />;
  return <section className="space-y-3" aria-label={t("Costi e incassi")}>
    <OperationalSummary label={t("Riepilogo")} title={t("Riepilogo")} icon={Wallet}>
      <OperationalSummaryMetric tone="blue" label={t("Costi contabilizzati")} value={euro(dati.totaleCosti)} />
      <OperationalSummaryMetric tone="blue" label={t("Ricavi contabilizzati")} value={euro(dati.totaleRicavi)} />
      <OperationalSummaryMetric tone="blue" label={t("Entrate registrate")} value={euro(dati.entrate)} />
      <OperationalSummaryMetric tone="blue" label={t("Uscite registrate")} value={euro(dati.uscite)} />
    </OperationalSummary>
    <BarraElenco
      label={t("Cerca conto")}
      destra={<VisteElenco label={t("Viste")} valore={gruppo} onCambia={(v) => scrivi({ ri_gruppo: v === "costi" ? "" : v })}
        viste={GRUPPI.map(([id, nome]) => ({ id, nome: t(nome) }))} />}
    >
      <div className={RICERCA_ELENCO}>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" value={cerca} onChange={e => setCerca(e.target.value)} aria-label={t("Cerca conto")} placeholder={t("Cerca codice o descrizione")} className="h-8 pl-8 text-xs" />
      </div>
      <OperationalHelp>{t("Costi e ricavi seguono le registrazioni economiche; entrate e uscite seguono cassa e banche, al netto degli storni e dei giroconti interni. La riconciliazione bancaria resta separata.")}</OperationalHelp>
    </BarraElenco>
    {righe.length > 0 && <TabellaContabile alta posizione={`riepilogo:${anno}:${gruppo}:${q}`}><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr><th className="p-2">{t("Conto")}</th><th className="p-2 text-right">{t("Dare")}</th><th className="p-2 text-right">{t("Avere")}</th><th className="p-2 text-right">{t("Netto")}</th></tr></thead>
      <tbody>{righe.map(s => <tr key={s.conto.id} className="border-t">
        <td className="p-2"><Link className="text-primary underline-offset-2 hover:underline" to={`?vista=mastrini&anno=${anno}&conto=${encodeURIComponent(s.conto.id)}`}
          onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); scrivi({ vista: "mastrini", anno: String(anno), conto: s.conto.id, da: "riepilogo", ma_sogg: "", ma_cerca: "" }, false); }}>{s.conto.codice} · {s.conto.descrizione}</Link></td>
        <td className="p-2 text-right tabular-nums">{euro(s.dare)}</td><td className="p-2 text-right tabular-nums">{euro(s.avere)}</td><td className="p-2 text-right font-medium tabular-nums">{euro(gruppo === "ricavi" ? -s.saldo : s.saldo)}</td>
      </tr>)}</tbody>
      <tfoot className="font-semibold"><tr><td className="p-2">{t("Totali")}</td>
        <td className="p-2 text-right tabular-nums">{euro(totali.dare / 100)}</td><td className="p-2 text-right tabular-nums">{euro(totali.avere / 100)}</td><td className="p-2 text-right tabular-nums">{euro((gruppo === "ricavi" ? -totali.saldo : totali.saldo) / 100)}</td>
      </tr></tfoot>
    </table></TabellaContabile>}
    {righe.length === 0 && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("Nessun conto movimentato nei filtri scelti.")}</p>}
  </section>;
}
