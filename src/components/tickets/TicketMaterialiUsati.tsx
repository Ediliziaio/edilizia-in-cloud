import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PackageCheck } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Materiali dichiarati nei rapportini: non sono automaticamente movimenti di magazzino. */
export function TicketMaterialiUsati({ companyId, ticketId, attivo = true }: { companyId: string; ticketId: string; attivo?: boolean }) {
  const t = useT();
  const query = useQuery({
    queryKey: ["ticket-materiali-usati", companyId, ticketId],
    enabled: attivo,
    queryFn: async () => {
      const { data, error } = await supabase.from("rapportini_intervento")
        .select("id, data_intervento, materiali_usati")
        .eq("company_id", companyId).eq("ticket_id", ticketId).order("data_intervento", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const righe = (query.data ?? []).flatMap((rapporto) => Array.isArray(rapporto.materiali_usati)
    ? rapporto.materiali_usati.map((voce, indice) => {
      const m = voce && typeof voce === "object" && !Array.isArray(voce) ? voce as Record<string, unknown> : {};
      return { id: `${rapporto.id}:${indice}`, nome: String(m.nome ?? m.descrizione ?? ""), quantita: m.quantita, unita: String(m.unita ?? ""), data: rapporto.data_intervento };
    }).filter((voce) => voce.nome.trim()) : []);
  return <Card><CardContent className="space-y-3 p-4">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><PackageCheck className="h-4 w-4 text-slate-500" />{t("Materiali dichiarati nei rapportini")}</h3>
    <p className="text-xs text-muted-foreground">{t("Sono le quantità indicate nei rapportini; non indicano da sole uno scarico dal magazzino.")}</p>
    {query.isLoading ? <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
      : query.isError ? <p role="alert" className="text-sm">{t("Non riesco a leggere i materiali.")} <Button size="sm" variant="link" onClick={() => void query.refetch()}>{t("Riprova")}</Button></p>
        : righe.length === 0 ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">{t("Nessun materiale indicato nei rapportini.")}</p>
          : <ul className="divide-y rounded-lg border">{righe.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span>{r.nome}{r.data && <span className="ml-2 text-xs text-muted-foreground">{new Date(r.data).toLocaleDateString(intlCampo())}</span>}</span><span className="font-medium tabular-nums">{r.quantita == null ? "—" : String(r.quantita)} {r.unita}</span></li>)}</ul>}
  </CardContent></Card>;
}
