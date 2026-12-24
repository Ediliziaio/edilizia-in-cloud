import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type Fattura = { id: string; numero_fattura: string | null; data_fattura: string | null; cedente_ragione_sociale: string | null; totale_documento: number | null; stato: string | null; purchase_order_id: string | null };

/** Solo fatture collegate a OdA del ticket; non attribuisce importi al ticket. */
export function TicketFattureFornitori({ companyId, ticketId }: { companyId: string; ticketId: string }) {
  const t = useT();
  const risultato = useQuery({
    queryKey: ["ticket-fatture-fornitori", companyId, ticketId],
    queryFn: async () => {
      const ordini: Array<{ id: string; oda_number: string | null }> = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase.from("purchase_orders").select("id,oda_number").eq("company_id", companyId).eq("ticket_id", ticketId).order("id").range(offset, offset + 199);
        if (error) throw error;
        ordini.push(...(data ?? []));
        if (!data || data.length < 200) break;
      }
      const fatture: Fattura[] = [];
      const fattureRipartite = new Map<string, Set<string>>();
      for (let i = 0; i < ordini.length; i += 100) {
        const ids = ordini.slice(i, i + 100).map((o) => o.id);
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await supabase.from("fatture_ricevute").select("id,numero_fattura,data_fattura,cedente_ragione_sociale,totale_documento,stato,purchase_order_id").eq("company_id", companyId).in("purchase_order_id", ids).order("id").range(offset, offset + 199);
          if (error) throw error;
          fatture.push(...(data ?? []) as Fattura[]);
          if (!data || data.length < 200) break;
        }
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await supabase.from("fattura_ricevuta_ordini").select("id,fattura_id,purchase_order_id").eq("company_id", companyId).in("purchase_order_id", ids).order("id").range(offset, offset + 199);
          if (error) throw error;
          for (const legame of data ?? []) {
            const odas = fattureRipartite.get(legame.fattura_id) ?? new Set<string>();
            odas.add(legame.purchase_order_id); fattureRipartite.set(legame.fattura_id, odas);
          }
          if (!data || data.length < 200) break;
        }
      }
      const idsFatture = [...fattureRipartite.keys()];
      for (let i = 0; i < idsFatture.length; i += 100) for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase.from("fatture_ricevute").select("id,numero_fattura,data_fattura,cedente_ragione_sociale,totale_documento,stato,purchase_order_id").eq("company_id", companyId).in("id", idsFatture.slice(i, i + 100)).order("id").range(offset, offset + 199);
        if (error) throw error;
        fatture.push(...(data ?? []) as Fattura[]);
        if (!data || data.length < 200) break;
      }
      const senzaDuplicati = [...new Map(fatture.map((f) => [f.id, f])).values()];
      return { ordini, fatture: senzaDuplicati, fattureRipartite };
    },
  });
  return <Card><CardContent className="space-y-3 p-4">
    <h3 className="text-sm font-semibold">{t("Fatture fornitori")}</h3>
    <p className="text-sm text-muted-foreground">{t("Fatture collegate agli ordini di questa assistenza. Il totale è quello dell'intero documento e può comprendere altri lavori; non viene attribuito automaticamente all'intervento.")}</p>
    {risultato.isLoading ? <p role="status" className="text-sm">{t("Caricamento fatture…")}</p> : risultato.isError ? <p role="alert" className="text-sm text-allerta-700">{t("Non riesco a caricare le fatture collegate.")} <Button size="sm" variant="link" onClick={() => void risultato.refetch()}>{t("Riprova")}</Button></p> : !risultato.data?.fatture.length ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">{t("Nessuna fattura collegata agli ordini di questa assistenza. Le fatture non ancora associate a un ordine non compaiono qui.")}</p> : <div className="divide-y rounded-lg border">{risultato.data.fatture.map((f) => <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{f.cedente_ragione_sociale || t("Fornitore")} · {f.numero_fattura || t("Numero non indicato")}</p><p className="mt-1 text-xs text-muted-foreground">{f.data_fattura || t("Data non indicata")} · {t("Ordine")}: {risultato.data!.ordini.filter((o) => o.id === f.purchase_order_id || risultato.data!.fattureRipartite.get(f.id)?.has(o.id)).map((o) => o.oda_number || t("bozza")).join(", ") || "—"} · {f.stato || t("Stato non indicato")}</p></div><span className="font-semibold">{f.totale_documento == null ? "—" : Number(f.totale_documento).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" })}</span></div>)}</div>}
    <Button asChild size="sm" variant="outline"><Link to="/azienda/documenti/fatture-ricevute">{t("Apri fatture ricevute")}</Link></Button>
  </CardContent></Card>;
}
