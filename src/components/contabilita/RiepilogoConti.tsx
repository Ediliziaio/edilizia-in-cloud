import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { RiquadroNumero } from "@/components/dashboard/RiquadroNumero";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { riepilogoConti } from "@/lib/contabilita/riepilogoConti";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";
import { TabellaContabile } from "./TabellaContabile";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";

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
  return <section className="space-y-4" aria-label={t("Costi e incassi")}>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <RiquadroNumero etichetta={t("Costi contabilizzati")} periodo={String(anno)} valore={euro(dati.totaleCosti)} />
      <RiquadroNumero etichetta={t("Ricavi contabilizzati")} periodo={String(anno)} valore={euro(dati.totaleRicavi)} />
      <RiquadroNumero etichetta={t("Entrate registrate")} periodo={String(anno)} valore={euro(dati.entrate)} />
      <RiquadroNumero etichetta={t("Uscite registrate")} periodo={String(anno)} valore={euro(dati.uscite)} />
    </div>
    <p className="text-sm text-muted-foreground">{t("Costi e ricavi seguono le registrazioni economiche; entrate e uscite seguono cassa e banche, al netto degli storni e dei giroconti interni. La riconciliazione bancaria resta separata.")}</p>
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex gap-1 rounded-lg border p-1">
        {([["costi", "Costi"], ["ricavi", "Ricavi"], ["liquidita", "Cassa e banche"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={gruppo === id} onClick={() => setGruppo(id)} className={`rounded-md px-3 py-1.5 text-sm ${gruppo === id ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "hover:bg-muted"}`}>{t(label)}</button>)}
      </div>
      <Input type="search" value={cerca} onChange={e => setCerca(e.target.value)} aria-label={t("Cerca conto")} placeholder={t("Cerca codice o descrizione")} className="max-w-sm" />
    </div>
    <TabellaContabile><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr><th className="p-3">{t("Conto")}</th><th className="p-3 text-right">{t("Dare")}</th><th className="p-3 text-right">{t("Avere")}</th><th className="p-3 text-right">{t("Netto")}</th></tr></thead>
      <tbody>{righe.map(s => <tr key={s.conto.id} className="border-t">
        <td className="p-3"><Link className="text-primary underline-offset-2 hover:underline" to={`?vista=mastrini&anno=${anno}&conto=${encodeURIComponent(s.conto.id)}`}>{s.conto.codice} · {s.conto.descrizione}</Link></td>
        <td className="p-3 text-right tabular-nums">{euro(s.dare)}</td><td className="p-3 text-right tabular-nums">{euro(s.avere)}</td><td className="p-3 text-right font-medium tabular-nums">{euro(gruppo === "ricavi" ? -s.saldo : s.saldo)}</td>
      </tr>)}</tbody>
    </table></TabellaContabile>
    {righe.length === 0 && <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t("Nessun conto movimentato nei filtri scelti.")}</p>}
  </section>;
}
