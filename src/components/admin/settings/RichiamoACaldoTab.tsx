/**
 * RichiamoACaldoTab — l'interruttore generale del richiamo vocale ai lead.
 *
 * Sta spento e ci resta finché non lo si accende da qui. Accanto
 * all'interruttore c'è quello che succederà davvero premendolo: quanti lead
 * hanno dato il consenso e stanno aspettando, e quante aziende hanno un agente
 * pronto a chiamarli. Un interruttore che non dice cosa accende è un
 * interruttore che nessuno osa toccare.
 */
import { InterruttoreConferma } from "@/components/admin/InterruttoreConferma";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PhoneOutgoing, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

const CHIAVE = "richiamo_a_caldo_attivo";

export function RichiamoACaldoTab() {
  const qc = useQueryClient();
  const [inCorso, setInCorso] = useState(false);

  const stato = useQuery({
    queryKey: ["admin", "richiamo-a-caldo", "interruttore"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", CHIAVE)
        .maybeSingle();
      if (error) throw new Error(error.message);
      // Assente vale spento: se la riga sparisce non si riparte per sbaglio.
      return String(data?.value ?? "false").trim().toLowerCase() === "true";
    },
  });

  // Cosa troverà acceso: lead che hanno detto sì e aziende con un agente pronto.
  const pronti = useQuery({
    queryKey: ["admin", "richiamo-a-caldo", "pronti"],
    staleTime: 30_000,
    queryFn: async () => {
      const settegiorni = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
      const [lead, agenti] = await Promise.all([
        supabase
          .from("marketing_opportunities")
          .select("id, marketing_contacts!inner(marketing_consent, optout_call, phone)", { count: "exact", head: false })
          .in("status", ["open", "new"])
          .is("deleted_at", null)
          .gte("created_at", settegiorni)
          .eq("marketing_contacts.marketing_consent", true)
          .limit(500),
        supabase
          .from("ai_agents_v2")
          .select("company_id")
          .eq("stato", "attivo")
          .not("elevenlabs_agent_id", "is", null)
          .limit(200),
      ]);
      const leadPronti = (lead.data ?? []).filter((r) => {
        const c = (r as { marketing_contacts?: { optout_call?: boolean; phone?: string | null } }).marketing_contacts;
        return c && c.optout_call !== true && (c.phone ?? "").replace(/\s/g, "").length >= 9;
      }).length;
      const aziendeConAgente = new Set((agenti.data ?? []).map((a) => a.company_id as string)).size;
      return { leadPronti, aziendeConAgente };
    },
  });

  const cambia = useMutation({
    mutationFn: async (acceso: boolean) => {
      const { data, error } = await supabase
        .from("platform_settings")
        .upsert({ key: CHIAVE, value: acceso ? "true" : "false", updated_at: new Date().toISOString() }, { onConflict: "key" })
        .select("key");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error("Salvataggio bloccato (0 righe). Verifica di essere super admin.");
      return acceso;
    },
    onSuccess: (acceso) => {
      toast.success(
        acceso
          ? "Richiamo a caldo acceso: da ora l'assistente propone le chiamate ai lead che hanno dato il consenso."
          : "Richiamo a caldo spento: nessuna chiamata verrà più proposta.",
      );
      void qc.invalidateQueries({ queryKey: ["admin", "richiamo-a-caldo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const acceso = stato.data === true;

  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Cosa trova acceso, adesso" icona={PhoneOutgoing} inAttesa={pronti.isLoading} errore={pronti.isError} numeri={[
        { nome: "Lead pronti", valore: pronti.data?.leadPronti ?? "—", spiega: "lead degli ultimi 7 giorni che hanno dato il consenso e hanno un numero" },
        { nome: "Aziende con un agente", valore: pronti.data?.aziendeConAgente ?? "—", spiega: "aziende con un agente vocale pronto a chiamare", tono: pronti.data?.aziendeConAgente === 0 ? "attenzione" : undefined },
      ]} />
      {pronti.data?.aziendeConAgente === 0 && (
        <AvvisoArancio>
          Nessuna azienda ha ancora un agente vocale collegato a un numero: acceso, il sistema non chiamerebbe
          comunque nessuno. Serve prima la chiave ElevenLabs e un numero Telnyx.
        </AvvisoArancio>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><PhoneOutgoing className="h-4 w-4" />Richiamo a caldo</CardTitle>
          <CardDescription>
            Quando un lead lascia una richiesta, l'assistente vocale lo richiama entro pochi minuti, gli fa le domande
            di qualifica e passa la chiamata a un collega libero.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {stato.isLoading ? "…" : acceso ? "Acceso: le chiamate vengono proposte" : "Spento: non viene chiamato nessuno"}
              </p>
              <p className="text-xs text-muted-foreground">
                {acceso
                  ? "Ogni cinque minuti il sistema cerca i lead nuovi da richiamare."
                  : "Il sistema non guarda nemmeno i lead. Accendilo quando vuoi che cominci."}
              </p>
            </div>
            <InterruttoreConferma
              acceso={acceso}
              disabled={stato.isLoading || inCorso}
              onConferma={(v) => {
                setInCorso(true);
                cambia.mutate(v, { onSettled: () => setInCorso(false) });
              }}
              nome="Richiamo a caldo attivo"
              testo={(nuovo) => ({
                titolo: nuovo ? "Accendere il richiamo a caldo?" : "Spegnere il richiamo a caldo?",
                chi: `tutte le aziende con un agente vocale${pronti.data ? ` (adesso ${pronti.data.aziendeConAgente})` : ""}.`,
                effetto: nuovo ? `il sistema comincia a cercare i lead da richiamare${pronti.data ? `: adesso ne trova ${pronti.data.leadPronti}` : ""}.` : "non viene più proposta nessuna chiamata.",
                conferma: nuovo ? "Accendi" : "Spegni",
              })}
            />
          </div>

          <div>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
              <ShieldCheck className="h-3.5 w-3.5" /> Chi viene chiamato, e chi no
            </p>
            <p className="text-xs text-muted-foreground">
              Solo chi ha dato un consenso esplicito a essere ricontattato. Una voce automatica che chiama senza
              operatore richiede l'opt-in preventivo: non basta l'assenza dal Registro delle Opposizioni, che vale per
              le telefonate fatte da una persona. Chi non ha dato il consenso resta lavorabile a mano dal commerciale.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
