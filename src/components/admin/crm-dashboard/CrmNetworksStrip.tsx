/**
 * CrmNetworksStrip — striscia "Reti & canali" del cockpit Overview: unisce a
 * colpo d'occhio le reti partner (referral + rivenditori/produttori white-label)
 * con l'outreach. Numeri reali platform-global; il dettaglio sta nel tab Partner.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Store } from "lucide-react";
import { Riquadro } from "./Riquadro";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));

interface Networks {
  referralPartners: number;
  commissioneMese: number;
  produttori: number;
  rivenditori: number;
  rivenditoriAttivi: number;
}

export function CrmNetworksStrip() {
  const q = useQuery({
    queryKey: ["crm-dash", "networks-strip"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Networks> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const [lead, brands] = await Promise.all([
        sb.from("referral_leaderboard").select("id,total_earned,total_clicks,active_companies,current_month_commission").limit(500),
        sb.from("company_branding").select("company_id,whitelabel_tier").eq("whitelabel_tier", "agency"),
      ]);
      const rows = (lead.error ? [] : lead.data ?? []) as { total_earned: number | null; total_clicks: number | null; active_companies: number | null; current_month_commission: number | null }[];
      const referralPartners = rows.filter((r) => (r.total_clicks ?? 0) > 0 || (r.active_companies ?? 0) > 0 || (r.total_earned ?? 0) > 0).length;
      const commissioneMese = rows.reduce((s, r) => s + (r.current_month_commission ?? 0), 0);

      const ids = (brands.error ? [] : brands.data ?? []).map((b: { company_id: string }) => b.company_id).filter(Boolean);
      let rivenditori = 0;
      let rivenditoriAttivi = 0;
      if (ids.length) {
        const kids = await sb.from("companies").select("status").in("parent_company_id", ids);
        const krows = (kids.error ? [] : kids.data ?? []) as { status: string | null }[];
        rivenditori = krows.length;
        rivenditoriAttivi = krows.filter((k) => k.status === "active").length;
      }
      return { referralPartners, commissioneMese, produttori: ids.length, rivenditori, rivenditoriAttivi };
    },
  });

  const d = q.data;
  const items = [
    { label: "Partner referral", value: d ? String(d.referralPartners) : "—" },
    { label: "Commissione mese", value: d ? eur(d.commissioneMese) : "—" },
    { label: "Produttori", value: d ? String(d.produttori) : "—" },
    { label: "Rivenditori", value: d ? String(d.rivenditori) : "—", hint: d && d.rivenditori ? `${d.rivenditoriAttivi} attivi` : undefined },
  ];

  return (
    <Riquadro titolo="Reti e canali" icona={Store} nota="oggi, indipendente dal periodo · dettaglio nella scheda Partner" inAttesa={q.isLoading}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="min-w-0">
            <dt className="truncate text-xs text-muted-foreground">{it.label}</dt>
            <dd className="text-base font-semibold leading-tight tabular-nums">{it.value}{it.hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{it.hint}</span>}</dd>
          </div>
        ))}
      </dl>
    </Riquadro>
  );
}
