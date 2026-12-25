import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Barrette, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Users, ListChecks } from "lucide-react";

/**
 * Quanto della rubrica è contattabile, liste più grandi e chi resta fuori. Stesse queryKey dei contatori
 * del cockpit (cache condivisa); liste dalla RPC outreach_tag_counts.
 */

async function safeCount(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const { count, error } = await q;
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

interface TagList { tag: string; total: number; contactable: number }

export function OutreachRubricaCard({ companyId }: { companyId: string }) {
  const contacts = useQuery({
    queryKey: ["outreach-count", "contacts", companyId],
    staleTime: 60_000,
    queryFn: () => safeCount(supabase.from("marketing_contacts").select("*", { count: "exact", head: true }).eq("company_id", companyId)),
  });
  const contactable = useQuery({
    queryKey: ["outreach-count", "contactable", companyId],
    staleTime: 60_000,
    queryFn: () =>
      safeCount(
        supabase.from("marketing_contacts").select("*", { count: "exact", head: true })
          .eq("company_id", companyId).eq("optout_email", false)
          .not("email", "is", null).neq("email", ""),
      ),
  });
  const suppressed = useQuery({
    queryKey: ["outreach-count", "suppressed", companyId],
    staleTime: 60_000,
    queryFn: () => safeCount(supabase.from("email_suppressions").select("*", { count: "exact", head: true }).eq("company_id", companyId)),
  });
  const campaigns = useQuery({
    queryKey: ["outreach-count", "campaigns"],
    staleTime: 60_000,
    queryFn: () => safeCount(supabase.from("crm_campaigns").select("*", { count: "exact", head: true })),
  });
  // Liste per tag: stessa RPC/chiave di OutreachLists → cache condivisa.
  const lists = useQuery({
    queryKey: ["outreach-lists", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("outreach_tag_counts", { p_company_id: companyId });
      if (error) throw error;
      return data ?? {};
    },
  });

  const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("it-IT"));
  const tot = contacts.data ?? 0;
  const ok = contactable.data ?? 0;
  const pct = tot > 0 ? Math.round((ok / tot) * 100) : 0;

  const topLists: TagList[] = ((lists.data?.lists ?? []) as TagList[])
    .slice(0, 5)
    .map((l) => ({ tag: l.tag, total: Number(l.total) || 0, contactable: Number(l.contactable) || 0 }));

  const avvisi = [
    `${fmt(Math.max(0, tot - ok))} contatti senza email o con opt-out: lavorabili via telefono/WhatsApp.`,
    ...((suppressed.data ?? 0) > 0 ? [`${fmt(suppressed.data)} indirizzi soppressi (bounce/lamentele): esclusi in automatico dagli invii.`] : []),
  ];

  const numeri: [string, string][] = [
    ["Contatti", fmt(tot)],
    ["Contattabili via email", `${fmt(ok)} · ${pct}%`],
    ["Soppressi", fmt(suppressed.data)],
    ["Campagne", fmt(campaigns.data)],
  ];

  return (
    <Riquadro titolo="Rubrica & deliverability" icona={Users} destra={<>
      <Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}><Link to="/admin/marketing/contatti"><Users aria-hidden="true" /> Apri contatti</Link></Button>
      <Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}><Link to="/admin/marketing/lead-scraper"><ListChecks aria-hidden="true" /> Trova nuovi lead</Link></Button>
    </>}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-4">
        {numeri.map(([nome, valore]) => (
          <div key={nome} className="min-w-0">
            <dt className="truncate text-xs text-muted-foreground" title={nome}>{nome}</dt>
            <dd className="text-base font-semibold leading-tight tabular-nums">{valore}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 border-t pt-2.5">
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Liste più grandi</h3>
        {topLists.length > 0
          ? <Barrette righe={topLists.map((l) => ({ nome: l.tag, valore: l.total, testo: `${fmt(l.contactable)} con email su ${fmt(l.total)}` }))} />
          : <p className="text-sm text-muted-foreground">{lists.isLoading ? "Carico le liste…" : "Nessuna lista ancora: importa un CSV con un tag."}</p>}
      </div>
      <ul className="mt-3 list-disc space-y-0.5 border-t pl-4 pt-2.5 text-xs text-muted-foreground">
        {avvisi.map((b) => <li key={b}>{b}</li>)}
      </ul>
    </Riquadro>
  );
}
