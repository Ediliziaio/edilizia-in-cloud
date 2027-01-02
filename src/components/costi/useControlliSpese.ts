import { sincronizzazioneSpese } from "@/lib/costi/sincronizzazioneSpese";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { statoAnticipo, type Anticipo } from "@/lib/costi/controlliSpese";

export function useControlliSpese(
  company: string,
  user: string | undefined,
  dal: string,
  al: string,
  ufficio: boolean,
  tesoreria: boolean,
  allegati: boolean,
  ids: string[],
  proprio: boolean,
) {
  const richieste = useQuery({
    ...sincronizzazioneSpese,
    queryKey: ["campo-mie-spese", "costi", company, user, dal, al, ufficio, tesoreria],
    enabled: !!user && (ufficio || proprio),
    retry: 1,
    queryFn: async () => {
      const v = await tutteLePagine<Anticipo & { foto_path: string | null }>((da, a) => {
        const q = supabase
          .from("campo_spese")
          .select(
            "id,user_id,giorno,descrizione,importo,stato,company_cost_id,expense_report_id,pagata_con,foto_path",
          )
          .eq("company_id", company)
          .gte("giorno", dal)
          .lt("giorno", al);
        return (ufficio ? q : q.eq("user_id", user!))
          .order("giorno", { ascending: false })
          .order("id")
          .range(da, a);
      });
      const nomi = new Map<string, string>(),
        stati = new Map<string, string>();
      const utenti = [...new Set(v.map((r) => r.user_id))];
      const note = [...new Set(v.flatMap((r) => (r.expense_report_id ? [r.expense_report_id] : [])))];
      for (let i = 0; ufficio && i < utenti.length; i += 80) {
        const { data } = await supabase
          .from("profiles")
          .select("id,first_name,last_name")
          .eq("company_id", company)
          .in("id", utenti.slice(i, i + 80));
        data?.forEach((p) => nomi.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")));
      }
      for (let i = 0; tesoreria && i < note.length; i += 80) {
        const { data } = await supabase
          .from("expense_reports")
          .select("id,status")
          .eq("company_id", company)
          .in("id", note.slice(i, i + 80));
        data?.forEach((n) => stati.set(n.id, n.status));
      }
      return v.map((r) => ({
        ...r,
        persona: nomi.get(r.user_id) || (r.user_id === user ? "Io" : "Personale"),
        esito: statoAnticipo(r, stati.get(r.expense_report_id ?? "")),
      }));
    },
  });
  const documenti = useQuery({
    queryKey: ["fattura-allegati", "archivio-spese", company, user, ids],
    enabled: allegati && ids.length > 0,
    retry: 1,
    queryFn: async () => {
      const m: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 70) {
        const v = await tutteLePagine<{
          company_cost_id: string | null;
          storage_path: string;
          mime_type: string | null;
          file_name: string;
        }>((da, a) =>
          supabase
            .from("fattura_allegati")
            .select("company_cost_id,storage_path,mime_type,file_name")
            .eq("company_id", company)
            .in("company_cost_id", ids.slice(i, i + 70))
            .order("created_at")
            .order("id")
            .range(da, a),
        );
        for (const f of v)
          if (f.company_cost_id) {
            const img = f.mime_type?.startsWith("image/") || /\.(jpg|jpeg|webp|png)$/i.test(f.file_name);
            m[f.company_cost_id] ||= img ? f.storage_path : "";
          }
      }
      return m;
    },
  });
  const fornitori = useQuery({
    queryKey: ["fornitori-spese", company, user],
    enabled: allegati,
    retry: 1,
    queryFn: () =>
      tutteLePagine<{ id: string; name: string }>((da, a) =>
        supabase
          .from("suppliers")
          .select("id,name")
          .eq("company_id", company)
          .order("name")
          .order("id")
          .range(da, a),
      ),
  });
  return { richieste, documenti, fornitori: allegati ? (fornitori.data ?? []) : [] };
}
