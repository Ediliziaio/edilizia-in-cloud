/**
 * CrmPartnerReferralCard — tab "Partner & Referral".
 *
 * Due reti, dati reali (platform-global, super-admin):
 *  A) Partner REFERRAL — classifica dalla vista `referral_leaderboard`
 *     (clienti attivi, commissione del mese, click, conversione, guadagnato).
 *  B) Partner RIVENDITORI white-label (produttori) — replica del pattern
 *     fetchProduttori: company_branding.whitelabel_tier='agency' → aziende +
 *     conteggio rivenditori figli (companies.parent_company_id).
 *
 * Tabelle non tipizzate nei tipi generati → query cast + fail-open.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { ArrowRight, Network, Award } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro } from "./Riquadro";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));

interface RefRow {
  id: string;
  name: string | null;
  tier_name: string | null;
  active_companies: number | null;
  current_month_commission: number | null;
  total_earned: number | null;
  total_clicks: number | null;
  conversion_rate: number | null;
}

interface ResellerRow {
  id: string;
  name: string | null;
  status: string | null;
  wholesale_pct: number;
  reseller_limit: number;
  total: number;
  comped: number;
  active: number;
}

function useReferralLeaderboard() {
  return useQuery({
    queryKey: ["crm-dash", "referral-leaderboard"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from("referral_leaderboard") as any)
        .select("id,name,tier_name,active_companies,current_month_commission,total_earned,total_clicks,conversion_rate")
        .order("current_month_commission", { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as RefRow[];
    },
  });
}

function useResellers() {
  return useQuery({
    queryKey: ["crm-dash", "resellers"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ResellerRow[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data: brands, error: bErr } = await sb
        .from("company_branding")
        .select("company_id,whitelabel_tier")
        .eq("whitelabel_tier", "agency");
      if (bErr) throw bErr;
      if (!brands?.length) return [];
      const ids = brands.map((b: { company_id: string }) => b.company_id).filter(Boolean);
      if (ids.length === 0) return [];

      const [{ data: comps, error: e1 }, { data: kids, error: e2 }] = await Promise.all([
        sb.from("companies").select("id,name,status,reseller_wholesale_pct,reseller_limit").in("id", ids),
        sb.from("companies").select("parent_company_id,billing_comped,status").in("parent_company_id", ids),
      ]);

      if (e1 || e2) throw e1 ?? e2;

      const byParent = new Map<string, { total: number; comped: number; active: number }>();
      for (const k of (kids ?? []) as { parent_company_id: string; billing_comped: boolean | null; status: string | null }[]) {
        const e = byParent.get(k.parent_company_id) ?? { total: 0, comped: 0, active: 0 };
        e.total++;
        if (k.billing_comped) e.comped++;
        if (k.status === "active") e.active++;
        byParent.set(k.parent_company_id, e);
      }

      return ((comps ?? []) as { id: string; name: string | null; status: string | null; reseller_wholesale_pct: number | null; reseller_limit: number | null }[])
        .map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          wholesale_pct: c.reseller_wholesale_pct ?? 0,
          reseller_limit: c.reseller_limit ?? 0,
          ...(byParent.get(c.id) ?? { total: 0, comped: 0, active: 0 }),
        }))
        .sort((a, b) => b.total - a.total);
    },
  });
}

export function CrmPartnerReferralCard() {
  const refQ = useReferralLeaderboard();
  const resQ = useResellers();

  const referrals = (refQ.data ?? []).filter((r) => (r.total_clicks ?? 0) > 0 || (r.active_companies ?? 0) > 0 || (r.total_earned ?? 0) > 0);
  const resellers = resQ.data ?? [];

  const vai = (to: string, testo: string) => (
    <Button asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}><Link to={to}>{testo} <ArrowRight aria-hidden="true" /></Link></Button>
  );
  if (refQ.isError || resQ.isError) {
    return (
      <Card><CardContent role="alert" className="p-5 text-center text-sm text-muted-foreground">
        Non riesco a leggere le reti di partner.
        <Button variant="outline" size="sm" className="ml-3" onClick={() => { void refQ.refetch(); void resQ.refetch(); }}>Riprova</Button>
      </CardContent></Card>
    );
  }

  return (
    <>
      <Riquadro titolo="Partner referral · classifica" icona={Award} nota={referrals.length > 0 && `top ${referrals.length}`} tabella inAttesa={refQ.isLoading}
        destra={vai("/admin/referral", "Vai ai referral")}
        vuoto={referrals.length === 0 && "Nessun partner referral attivo. Chi porta clienti riceve una commissione: qui vedrai clienti, clic e commissioni."}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 text-right">N.</TableHead>
              <TableHead>Partner</TableHead>
              <TableHead>Livello</TableHead>
              <TableHead className="text-right">Clienti</TableHead>
              <TableHead className="text-right">Commissione mese</TableHead>
              <TableHead className="text-right">Clic</TableHead>
              <TableHead className="text-right">Conversione</TableHead>
              <TableHead className="text-right">Guadagnato</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {referrals.map((r, i) => (
              <TableRow key={r.id}>
                <TableCell className="text-right tabular-nums text-muted-foreground">{i + 1}</TableCell>
                <TableCell className="max-w-72 truncate font-medium" title={r.name ?? undefined}>{r.name || "Partner"}</TableCell>
                <TableCell>{r.tier_name || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.active_companies ?? 0}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{eur(r.current_month_commission ?? 0)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.total_clicks ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">{Math.round(r.conversion_rate ?? 0)}%</TableCell>
                <TableCell className="text-right tabular-nums">{eur(r.total_earned ?? 0)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Riquadro>

      <Riquadro titolo="Partner rivenditori · white-label" icona={Network} nota={resellers.length > 0 && `${resellers.length} produttori`} tabella inAttesa={resQ.isLoading}
        destra={vai("/admin/produttori", "Vai ai produttori")}
        vuoto={resellers.length === 0 && "Nessun produttore con rivenditori. Chi rivende il gestionale col proprio marchio: qui vedrai i suoi rivenditori e lo sconto."}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produttore</TableHead>
              <TableHead>Stato</TableHead>
              <TableHead className="text-right">Rivenditori</TableHead>
              <TableHead className="text-right">Attivi</TableHead>
              <TableHead className="text-right">A carico fabbrica</TableHead>
              <TableHead className="text-right">Tetto</TableHead>
              <TableHead className="text-right">Sconto</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resellers.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="max-w-72 truncate font-medium" title={r.name ?? undefined}>{r.name || "Produttore"}</TableCell>
                <TableCell>{r.status === "active" ? "Attivo" : r.status || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.total}</TableCell>
                <TableCell className="text-right tabular-nums">{r.active}</TableCell>
                <TableCell className="text-right tabular-nums">{r.comped}</TableCell>
                <TableCell className="text-right tabular-nums">{r.reseller_limit > 0 ? r.reseller_limit : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.wholesale_pct}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Riquadro>
    </>
  );
}
