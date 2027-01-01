import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { NewPreventivoMenu } from "@/components/marketing/preventivi/NewPreventivoMenu";
import { Badge } from "@/components/ui/badge";
import { TITOLO_COMPUTO, etichettaTipoPreventivo, linkDallaScheda, linkPreventivo } from "@/lib/preventivi/linkPreventivo";
import { computiNonInElenco, leggiComputiDelCliente } from "@/lib/preventivi/computiDelCliente";
import { STATI_COMMITTENTE, statoCommittente } from "@/lib/preventivi/preventiviCommittente";
import { oggiRoma } from "@/lib/clienti/schedaCliente";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function ContactQuotesPanel({ contactId, companyId }: { contactId: string; companyId: string }) {
  const t = useT();
  const navigate = useNavigate();
  const permessi = usePermissions();
  const oggi = oggiRoma();
  const puoModificare = permessi.canEditPreventivi && !permessi.solaLettura;
  const { data: quotes = [], isLoading, isError } = useQuery({
    queryKey: ["contact_quotes", contactId],
    queryFn: async () => {
      // Leggeva solo `quotes`: i preventivi dei verticali non comparivano, e il
      // pannello diceva "nessun preventivo" a contatti che ne avevano.
      // Quelli fatti col computo non sono nella vista (28/12/2026).
      const [{ data, error }, computi] = await Promise.all([supabase
        .from("v_preventivi_unificati")
        .select("id, tipo, numero, totale, stato_unificato, stato_raw, data, created_at")
        .eq("contact_id", contactId)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false }),
        leggiComputiDelCliente(companyId, null, contactId)]);
      if (error) throw error;
      const elenco = (data ?? []).map((r) => ({
        id: r.id as string,
        tipo: (r.tipo as string | null) ?? null,
        quote_number: (r.numero as string | null) ?? null,
        total: r.totale == null ? null : Number(r.totale),
        status: (r.stato_unificato as string | null) ?? null,
        stato_raw: (r.stato_raw as string | null) ?? null,
        created_at: (r.data as string | null) ?? (r.created_at as string),
        expires_at: null as string | null,
      }));
      return [...elenco, ...computiNonInElenco(computi, elenco).map((c) => ({
        id: c.id, tipo: TITOLO_COMPUTO, quote_number: c.quote_number, total: c.total, status: c.status, stato_raw: c.status,
        created_at: c.created_at, expires_at: c.expires_at,
      }))].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    enabled: !!contactId && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });

  if (isLoading) return <p className="text-[11px] text-muted-foreground text-center py-4">{t("Caricamento...")}</p>;

  return (
    <div className="space-y-2">
      {/* La stessa finestra di scelta dell'elenco Preventivi: il preventivo esce uguale da qualunque parte si crei. */}
      <NewPreventivoMenu contactId={contactId} size="sm" label={t("Nuovo Preventivo")} className="w-full text-[10px] h-7" />
      {isError ? (
        <p className="text-[11px] text-destructive text-center py-6">{t("Non riesco a leggere i preventivi: riprova tra poco.")}</p>
      ) : quotes.length === 0 ? (
        <p className="text-[11px] text-muted-foreground text-center py-6">{t("Nessun preventivo")}</p>
      ) : (
        quotes.map((q) => {
          // Ogni tipo ha la sua pagina. Se il tipo non è fra quelli noti la riga
          // resta visibile ma non cliccabile: un preventivo che si vede e non si
          // apre è meglio di un clic che porta a una pagina vuota.
          const stato = STATI_COMMITTENTE[statoCommittente({ status: q.tipo === "classico" || q.stato_raw === "scaduto" ? q.stato_raw : q.status, expires_at: q.expires_at }, oggi)];
          const href = q.tipo === TITOLO_COMPUTO ? linkDallaScheda({ id: q.id, title: q.tipo }) : linkPreventivo(q.tipo, q.id, q.stato_raw, puoModificare && (q.tipo !== "fotovoltaico" || permessi.canEditMarketingOpportunities));
          return (
            <div
              key={q.id}
              className={`rounded bg-muted/50 p-2 space-y-0.5 transition-colors ${href ? "cursor-pointer hover:bg-muted" : ""}`}
              onClick={href ? () => navigate(href) : undefined}
            >
              <p className="text-[11px] font-medium">{q.quote_number}</p>
              {q.tipo && <p className="text-[10px] text-muted-foreground truncate">{q.tipo === TITOLO_COMPUTO ? t("Computo") : etichettaTipoPreventivo(q.tipo)}</p>}
              <div className="flex items-center gap-1">
                <Badge variant="outline" className={cn("h-4 px-1 text-[10px] font-normal", stato.className)}>
                  {t(stato.label)}
                </Badge>
                {q.total != null && q.total > 0 && <span className="text-[10px] text-muted-foreground">{Number(q.total).toLocaleString(intlCampo())} €</span>}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
