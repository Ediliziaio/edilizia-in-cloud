import { useMemo } from "react";
import { BadgeEuro, Clock, CreditCard, Factory, Package, Trophy, Users, type LucideIcon } from "lucide-react";
import { Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { Barrette } from "@/components/admin/crm-dashboard/Riquadro";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { formatEuro } from "@/lib/formatEuro";

interface Riv { plan_name: string | null; plan_price: number; billing_comped: boolean | null; status: string | null }
interface Prod { id: string; name: string; rivenditori: Riv[]; rivenditori_count: number; comped_count: number; wholesale_pct: number }

/** I numeri di Produttori e le tre ripartizioni (piani, chi paga, chi ha più rivenditori), dai dati già caricati. */
export function ProduttoriAnalytics({ produttori, inactiveCount, soloInattivi, onInactiveClick }: { produttori: Prod[]; inactiveCount?: number; soloInattivi: boolean; onInactiveClick: () => void }) {
  const m = useMemo(() => {
    const allRivs = produttori.flatMap((p) => p.rivenditori);
    const totRiv = allRivs.length;
    const attivi = allRivs.filter((r) => r.status === "active").length;
    const sospesi = allRivs.filter((r) => r.status === "suspended").length;
    const comped = allRivs.filter((r) => r.billing_comped).length;

    let wholesaleMrr = 0, listMrr = 0, selfMrr = 0;
    produttori.forEach((p) => {
      const factor = 1 - Math.min(100, Math.max(0, p.wholesale_pct)) / 100;
      p.rivenditori.forEach((r) => {
        if (r.billing_comped) { listMrr += r.plan_price; wholesaleMrr += r.plan_price * factor; }
        else selfMrr += r.plan_price;
      });
    });

    const planMap = new Map<string, number>();
    allRivs.forEach((r) => { const k = r.plan_name ?? "Senza piano"; planMap.set(k, (planMap.get(k) ?? 0) + 1); });
    const planDist = [...planMap.entries()].map(([nome, valore]) => ({ nome, valore })).sort((a, b) => b.valore - a.valore);

    const topProd = [...produttori]
      .sort((a, b) => b.rivenditori_count - a.rivenditori_count)
      .slice(0, 6)
      .map((p) => ({ nome: p.name, valore: p.rivenditori_count }));

    return {
      totRiv, attivi, sospesi, comped, paganoLoro: totRiv - comped,
      wholesaleMrr: Math.round(wholesaleMrr * 100) / 100,
      listMrr: Math.round(listMrr * 100) / 100,
      selfMrr: Math.round(selfMrr * 100) / 100,
      planDist, topProd,
    };
  }, [produttori]);

  return (
    <>
      <NumeriPagina numeri={[
        { nome: "Produttori", valore: produttori.length, icona: Factory },
        { nome: "Rivenditori", valore: m.totRiv, icona: Users, dettaglio: `${m.attivi} attivi · ${m.sospesi} sospesi` },
        { nome: "Incasso wholesale/mese", valore: formatEuro(m.wholesaleMrr), icona: BadgeEuro, dettaglio: m.listMrr > m.wholesaleMrr ? `listino ${formatEuro(m.listMrr)}` : "al listino" },
        { nome: "Pagano loro/mese", valore: formatEuro(m.selfMrr), icona: CreditCard, dettaglio: `${m.paganoLoro} rivenditori` },
        { nome: "Inattivi / mai entrati", valore: inactiveCount ?? "…", icona: Clock, spiega: "oltre 30 giorni",
          tono: inactiveCount ? "attenzione" : undefined, attivo: soloInattivi, onClick: inactiveCount || soloInattivi ? onInactiveClick : undefined },
      ]} />
      <div className="grid gap-3 md:grid-cols-3">
        <Ripartizione titolo="Distribuzione piani" icona={Package} righe={m.planDist} />
        <Ripartizione titolo="Chi paga" icona={CreditCard} righe={m.totRiv ? [{ nome: "Paghi tu", valore: m.comped }, { nome: "Pagano loro", valore: m.paganoLoro }] : []} />
        <Ripartizione titolo="Top produttori per rivenditori" icona={Trophy} righe={m.topProd} />
      </div>
    </>
  );
}

function Ripartizione({ titolo, icona, righe }: { titolo: string; icona: LucideIcon; righe: { nome: string; valore: number }[] }) {
  return <Riquadro titolo={titolo} icona={icona}>{righe.length ? <Barrette righe={righe} /> : <p className="text-xs text-muted-foreground">Nessun dato</p>}</Riquadro>;
}
