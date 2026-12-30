/**
 * Il riepilogo del mattino: scheda «Riepilogo di Silvio» di Oggi. Mostra il briefing del giorno e apre la chat.
 *
 * Flusso:
 *   1. Carica briefing della giornata corrente
 *   2. Se presente → lo mostra con CTA "Apri chat"
 *   3. Se assente → bottone "Genera briefing ora" + CTA chat
 *
 * Architettura: la chat reale vive in /admin/chat con canale silvio-admin
 * (no doppione UI, riuso completo di InternalChat).
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { MonitorSilvio } from "@/components/admin/MonitorSilvio";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Avviso, Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Calendar, MessageCircle, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Briefing {
  id: string;
  for_date: string;
  content_md: string;
  highlights: { mrr_eur?: number; n_paying?: number; n_unpaid?: number; ai_cost_mtd_eur?: number } | null;
  generated_by: string | null;
  created_at: string;
}

export default function SilvioAdminPage() {
  const navigate = useNavigate();
  const [channelId, setChannelId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Auto-crea canale silvio-admin
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error: rpcErr } = await supabase.rpc(
          "ensure_user_silvio_admin_channel" as never,
        );
        if (cancelled) return;

        if (rpcErr) {
          setError(rpcErr.message ?? "Errore creazione canale Silvio Admin");
          return;
        }
        setChannelId(data as string | null);
      } catch (e) {
        if (!cancelled) setError(messaggioErrore(e));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const { data: briefing, isLoading: loadingBriefing, refetch: refetchBriefing } = useQuery({
    queryKey: ["silvio-admin-briefing-today"],
    queryFn: async () => {
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await supabase
        .from("silvio_admin_briefings")
        .select("*")
        .eq("for_date", today)
        .maybeSingle();
      if (error) throw error;
      return data as Briefing | null;
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("silvio-admin-briefing", {
        body: { force: true },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Briefing generato!");
      refetchBriefing();
    },
    onError: (e) => toast.error("Errore generazione", { description: String(e) }),
  });

  const numeri = briefing?.highlights;
  const euro = (n: number | undefined, decimali = 0) => `${(n ?? 0).toLocaleString("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: 2, useGrouping: "always" })} €`;

  return (
    <PaginaAzienda titolo="Silvio" icona={Sparkles}
      azioni={<Button variant="outline" className={BOTTONE_SECONDARIO} onClick={() => navigate("/admin/ai?tab=approvals")}><ShieldCheck />Approvazioni</Button>}
      nuovo={<Button className={BOTTONE_NUOVO} disabled={!channelId} onClick={() => channelId && navigate(`/admin/chat?channel=${channelId}`)}><MessageCircle />Apri chat</Button>}>
      <MonitorSilvio />
      {error && <Avviso critico><strong>Errore Silvio Superadmin.</strong> {error}</Avviso>}

      {numeri && <NumeriPagina titolo="Quando è stato scritto" numeri={[
        { nome: "MRR", valore: euro(numeri.mrr_eur), spiega: "Canoni mensili ricorrenti" },
        { nome: "Aziende paganti", valore: numeri.n_paying ?? 0 },
        { nome: "Insoluti", valore: numeri.n_unpaid ?? 0, tono: (numeri.n_unpaid ?? 0) > 0 ? "critico" : undefined },
        { nome: "Costo AI del mese", valore: euro(numeri.ai_cost_mtd_eur, 2) },
      ]} />}

      <Riquadro titolo="Briefing di oggi" icona={Calendar} nota={format(new Date(), "EEEE d MMMM yyyy", { locale: it })}
        azioni={<Button size="sm" variant="outline" className="h-8 text-xs" disabled={generateMutation.isPending} onClick={() => generateMutation.mutate()}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${generateMutation.isPending ? "animate-spin" : ""}`} />{briefing ? "Rigenera" : "Genera ora"}
        </Button>}>
        {loadingBriefing ? <Skeleton className="h-48" /> : briefing ? (
          <>
            <div className="prose prose-sm prose-zinc max-w-none dark:prose-invert" dangerouslySetInnerHTML={{ __html: briefingToHtml(briefing.content_md) }} />
            <p className="border-t pt-3 text-[11px] text-muted-foreground">
              Generato {format(new Date(briefing.created_at), "HH:mm", { locale: it })} con <code>{briefing.generated_by}</code>
            </p>
          </>
        ) : (
          <div className="py-6 text-center">
            <p className="text-sm text-muted-foreground">Briefing non ancora generato per oggi.</p>
            <p className="mt-1 text-xs text-muted-foreground">Arriva da solo ogni giorno alle 06:00 UTC (08:00 in estate). Oppure premi «Genera ora».</p>
          </div>
        )}
      </Riquadro>

      <p className="text-xs text-muted-foreground">Socio AI: vede tutte le aziende. In chat puoi chiedere «Quanto è il MRR?», «Chi è insoluto?», «Forecast 6 mesi».</p>
    </PaginaAzienda>
  );
}

/** Conversione minimale MD→HTML */
function briefingToHtml(md: string): string {
  let html = md.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
  html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/^- (.+)$/gm, "<li>$1</li>");
  html = html.replace(/(<li>[\s\S]+?<\/li>)/g, "<ul>$1</ul>");
  html = html
    .split(/\n\n+/)
    .map((para) => {
      if (/^<(h2|h3|ul)/.test(para.trim())) return para;
      if (!para.trim()) return "";
      return `<p>${para.replace(/\n/g, "<br>")}</p>`;
    })
    .join("\n");
  return html;
}
