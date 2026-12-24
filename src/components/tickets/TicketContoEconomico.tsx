import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { TicketCosti } from "./TicketCostiCard";

type Dati = TicketCosti & { pagato?: boolean | null };
export type QuoteFatture = { totale: number; contabilizzate: number; daVerificare: number; storniDaVerificare: number };
export function TicketContoEconomico({ ticket, onCosti, onPagamenti, fatture }: { ticket: Dati; onCosti: () => void; onPagamenti: () => void; fatture?: QuoteFatture | null }) {
  const t = useT();
  const euro = (n: number | null) => n == null ? "Da definire" : n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const previsto = ticket.a_pagamento === false ? 0 : ticket.importo_preventivato ?? null;
  const finale = ticket.a_pagamento === false ? 0 : ticket.importo_finale ?? null;
  const haManodopera = ticket.ore_effettive != null && ticket.costo_orario_applicato != null;
  const haCosti = haManodopera || ticket.costo_materiale != null || ticket.costo_trasferta != null;
  const costiManuali = haCosti ? (haManodopera ? Number(ticket.ore_effettive) * Number(ticket.costo_orario_applicato) : 0) + Number(ticket.costo_materiale ?? 0) + Number(ticket.costo_trasferta ?? 0) : null;
  // Le fatture possono includere le stesse ore, trasferte o materiali già
  // indicati manualmente. Senza riconciliazione esplicita non si sommano.
  const incerto = !!fatture && (fatture.daVerificare > 0 || fatture.storniDaVerificare > 0 || (fatture.contabilizzate > 0 && costiManuali != null && costiManuali !== 0));
  const costi = incerto ? null : fatture && fatture.contabilizzate > 0 ? fatture.totale : costiManuali;
  const ricavo = finale ?? previsto;
  // Il corrispettivo sul ticket non dichiara il trattamento IVA: non
  // confrontarlo con gli imponibili delle fatture come fosse omogeneo.
  const margine = ricavo != null && costi != null && !(fatture && fatture.contabilizzate > 0) ? ricavo - costi : null;
  return <Card><CardContent className="space-y-4 p-4">
    <div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold">{t("Conto economico dell'intervento")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Valori indicati sull'assistenza; IVA, fatture e pagamenti fornitori non sono riconciliati automaticamente.")}</p></div><Button type="button" variant="outline" size="sm" onClick={onCosti}>{t("Apri costi")}</Button></div>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-lg border p-3"><p className="text-xs uppercase text-muted-foreground">{t("Corrispettivo")}</p><p className="mt-1 font-semibold tabular-nums">{euro(ricavo)}</p><p className="text-xs text-muted-foreground">{finale != null ? t("Importo finale indicato") : previsto != null ? t("Importo preventivato") : t("Non indicato")}</p></div>
      <div className="rounded-lg border p-3"><p className="text-xs uppercase text-muted-foreground">{t("Costi indicati")}</p><p className="mt-1 font-semibold tabular-nums">{euro(costi)}</p><p className="text-xs text-muted-foreground">{fatture && fatture.contabilizzate > 0 && !incerto ? t("Quote fatture contabilizzate, senza IVA; altri costi esclusi") : t("Parziali: manodopera, trasferta e materiale")}</p></div>
      <div className="rounded-lg border p-3"><p className="text-xs uppercase text-muted-foreground">{t("Differenza parziale")}</p><p className="mt-1 font-semibold tabular-nums">{euro(margine)}</p><p className="text-xs text-muted-foreground">{t("Non è il margine definitivo")}</p></div>
    </div>
    {incerto ? <p role="alert" className="rounded-lg border border-allerta-200 bg-allerta-50 p-3 text-sm text-allerta-900">{t("Costi manuali e fatture possono riferirsi alle stesse voci, oppure ci sono documenti da verificare. Riconciliali prima di calcolare il totale.")}</p> : <p className="rounded-lg border border-allerta-200 bg-allerta-50 p-3 text-sm text-allerta-900">{fatture && fatture.contabilizzate > 0 ? t("Sono incluse solo le quote di fattura attribuite; verifica gli altri costi e l'IVA prima di usare questi valori.") : t("I materiali dei rapportini e le fatture non sono inclusi automaticamente: verifica i costi prima di usare questi valori.")}</p>}
    <div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-muted-foreground"><tr><th className="p-3">{t("Voce")}</th><th className="p-3 text-right">{t("Previsto")}</th><th className="p-3 text-right">{t("Indicazioni registrate")}</th></tr></thead><tbody className="divide-y"><tr><th className="p-3 font-medium">{t("Corrispettivo")}</th><td className="p-3 text-right">{euro(previsto)}</td><td className="p-3 text-right">{euro(finale)}</td></tr><tr><th className="p-3 font-medium">{t("Costi diretti")}</th><td className="p-3 text-right">—</td><td className="p-3 text-right">{euro(costi)}</td></tr></tbody></table></div>
    <Button type="button" variant="outline" size="sm" onClick={onPagamenti}>{t("Fatture e incassi")}</Button>
  </CardContent></Card>;
}
