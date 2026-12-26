import { useSezioniSpente } from "@/hooks/useSezioni";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExternalLink, LayoutPanelTop } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PlanimetrieAssociate } from "@/components/planimetrie/PlanimetrieAssociate";
import { accessiCollegamenti } from "@/lib/planimetrie/collegamenti";
import { caricaPianteAssociate } from "@/lib/planimetrie/pianteAssociate";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * I collegamenti del computo stanno fra i comandi dell'intestazione (18/12/2026): prima erano un riquadro
 * sopra l'editor, che occupava spazio anche per dire «nessuna planimetria». Senza planimetrie non si vede niente.
 */
export function CollegamentiComputoNativo({ companyId, draftId }: { companyId: string; draftId: string }) {
  const t = useT();
  const permessi = usePermissions();
  const quote = useQuery({
    queryKey: ["planimetrie", "preventivo-computo-nativo", companyId, draftId],
    enabled: permessi.canViewPreventivi,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("quotes").select("id,quote_number")
        .eq("company_id", companyId).eq("source", `modulo:computo:${draftId}`).is("deleted_at", null).maybeSingle();
      if (error) throw new Error("Collegamento al preventivo non disponibile.");
      return data;
    },
  });
  const id = quote.data?.id;
  const { spenta } = useSezioniSpente();
  const vedePiante = !spenta("planimetrie") && permessi.canViewRenderAi && accessiCollegamenti(permessi).preventivo;
  // La stessa lettura dell'elenco: aprendolo non si ricarica.
  const piante = useQuery({
    queryKey: ["planimetrie", "associate", companyId, "preventivo", id, 0],
    enabled: !!id && vedePiante,
    staleTime: 30_000,
    retry: 1,
    queryFn: () => caricaPianteAssociate(companyId, "preventivo", id!, 0),
  });
  if (!permessi.canViewPreventivi || !quote.data) return null;
  const quante = piante.data?.totale ?? 0;
  return <>
    {quante > 0 && <Popover>
      <PopoverTrigger asChild><Button type="button" variant="outline" size="sm"><LayoutPanelTop className="mr-1 h-4 w-4" />{t("Planimetrie")} <span className="ml-1 rounded bg-slate-100 px-1.5 text-xs tabular-nums text-slate-700">{quante}</span></Button></PopoverTrigger>
      <PopoverContent align="end" className="w-[min(34rem,calc(100vw-2rem))] p-0"><PlanimetrieAssociate companyId={companyId} tipo="preventivo" schedaId={quote.data.id} /></PopoverContent>
    </Popover>}
    <Button asChild variant="ghost" size="sm" className="w-9 px-0" title={t("Apri preventivo {quote_number}", { quote_number: String(quote.data.quote_number ?? "") })}>
      <Link to={`/azienda/marketing/preventivi/${quote.data.id}`} aria-label={t("Apri preventivo {quote_number}", { quote_number: String(quote.data.quote_number ?? "") })}><ExternalLink className="h-4 w-4" /></Link>
    </Button>
  </>;
}
