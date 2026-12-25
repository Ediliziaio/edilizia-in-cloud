import { useMemo, useState } from "react";
import { Search, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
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
  const [gruppo, setGruppo] = useState<"costi" | "ricavi" | "liquidita">("costi");
  const [cerca, setCerca] = useState("");
  const dati = useMemo(() => riepilogoConti(scritture, conti), [scritture, conti]);
  // «always»: in italiano 2200 resterebbe senza il punto delle migliaia.
  const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
  const q = cerca.trim().toLocaleLowerCase();
  const righe = dati[gruppo].filter(s => `${s.conto.codice} ${s.conto.descrizione}`.toLocaleLowerCase().includes(q));
  if (dati.incompleto) return <FiscalQueryState loading={false} error onRetry={onRiprova} />;
  return <section className="space-y-3" aria-label={t("Costi e incassi")}>
    <OperationalSummary compatto fascia label={t("Riepilogo")} title={t("Riepilogo")} icon={Wallet}>
      <OperationalSummaryMetric tone="blue" label={t("Costi contabilizzati")} value={euro(dati.totaleCosti)} />
      <OperationalSummaryMetric tone="blue" label={t("Ricavi contabilizzati")} value={euro(dati.totaleRicavi)} />
      <OperationalSummaryMetric tone="blue" label={t("Entrate registrate")} value={euro(dati.entrate)} />
      <OperationalSummaryMetric tone="blue" label={t("Uscite registrate")} value={euro(dati.uscite)} />
    </OperationalSummary>
    <BarraElenco
      label={t("Cerca conto")}
      destra={<VisteElenco label={t("Viste")} valore={gruppo} onCambia={setGruppo}
        viste={GRUPPI.map(([id, nome]) => ({ id, nome: t(nome) }))} />}
    >
      <div className={RICERCA_ELENCO}>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" value={cerca} onChange={e => setCerca(e.target.value)} aria-label={t("Cerca conto")} placeholder={t("Cerca codice o descrizione")} className="h-8 pl-8 text-xs" />
      </div>
      <OperationalHelp>{t("Costi e ricavi seguono le registrazioni economiche; entrate e uscite seguono cassa e banche, al netto degli storni e dei giroconti interni. La riconciliazione bancaria resta separata.")}</OperationalHelp>
    </BarraElenco>
    <TabellaContabile><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr><th className="p-3">{t("Conto")}</th><th className="p-3 text-right">{t("Dare")}</th><th className="p-3 text-right">{t("Avere")}</th><th className="p-3 text-right">{t("Netto")}</th></tr></thead>
      <tbody>{righe.map(s => <tr key={s.conto.id} className="border-t">
        <td className="p-3"><Link className="text-primary underline-offset-2 hover:underline" to={`?vista=mastrini&anno=${anno}&conto=${encodeURIComponent(s.conto.id)}`}>{s.conto.codice} · {s.conto.descrizione}</Link></td>
        <td className="p-3 text-right tabular-nums">{euro(s.dare)}</td><td className="p-3 text-right tabular-nums">{euro(s.avere)}</td><td className="p-3 text-right font-medium tabular-nums">{euro(gruppo === "ricavi" ? -s.saldo : s.saldo)}</td>
      </tr>)}</tbody>
    </table></TabellaContabile>
    {righe.length === 0 && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("Nessun conto movimentato nei filtri scelti.")}</p>}
  </section>;
}
