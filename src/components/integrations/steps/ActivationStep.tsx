import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle, Circle, ExternalLink, FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import type { useMetaIntegration } from "@/hooks/useMetaIntegration";
import type { Integration } from "@/types/integrations";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { attesaFinita, leggiEsitoProva, ogniQuanto, provaAppenaInviata, risposteDiProva, type EsitoProva, type ProvaInviata } from "../leadDiProva";

interface ActivationStepProps {
  hook: ReturnType<typeof useMetaIntegration>;
  integration: Integration | null;
  /** Sta nel pop-up e non qui: cambiando fase la prova in corso non si perde. */
  prova: ProvaInviata | null;
  onProva: (prova: ProvaInviata) => void;
}

export function ActivationStep({ hook, integration, prova, onProva }: ActivationStepProps) {
  const t = useT();
  const { selectedPages, forms, assets, companyId, callProxy } = hook;
  const activeForms = forms.filter((f) => f.status === "active");
  const [scelto, setScelto] = useState<string | null>(null);
  const modulo = activeForms.find((f) => f.form_id === scelto) ?? activeForms[0];
  const [sendingTest, setSendingTest] = useState(false);

  const esito = useQuery({
    queryKey: ["meta-lead-di-prova", companyId, prova?.leadId],
    enabled: !!companyId && !!prova,
    queryFn: async (): Promise<EsitoProva | { stato: "lento" }> => {
      const evento = await supabase.from("integration_webhook_events").select("status, fail_count")
        .eq("company_id", companyId!).eq("event_id", prova!.leadId).maybeSingle();
      if (evento.error) throw evento.error;
      const registro = await supabase.from("integration_audit_log").select("entity_id, metadata")
        .eq("company_id", companyId!).eq("action", "lead_imported").eq("metadata->>leadgen_id", prova!.leadId).limit(1).maybeSingle();
      if (registro.error) throw registro.error;
      const letto = leggiEsitoProva(evento.data, registro.data);
      return letto.stato === "attesa" && attesaFinita(prova!) ? { stato: "lento" } : letto;
    },
    refetchInterval: (q) => ogniQuanto(prova, q.state.data?.stato),
    retry: false,
  });
  const inAttesa = !!prova && (!esito.data || esito.data.stato === "attesa") && !esito.isError;

  async function handleSendTestLead() {
    if (!modulo) return;
    setSendingTest(true);
    try {
      // Se Facebook non risponde si prova lo stesso, con nome, email e telefono.
      const domande = await callProxy("get-form-fields", { form_id: modulo.form_id })
        .then((r) => r.form?.questions).catch((): undefined => undefined);
      const inviato = await callProxy("send-test-lead", { form_id: modulo.form_id, test_data: risposteDiProva(domande) });
      onProva(provaAppenaInviata(inviato.test_lead_id, modulo.form_name ?? modulo.form_id));
    } catch (err) {
      logger.error("Lead di prova non inviato:", err);
      toast.error(t("La prova non è partita. Riprova."));
    } finally {
      setSendingTest(false);
    }
  }

  const area = window.location.pathname.startsWith("/admin") ? "/admin" : "/azienda";
  const problema = esito.isError || esito.data?.stato === "problema" || esito.data?.stato === "lento" || esito.data?.stato === "scartato";

  return (
    <div className="space-y-4">
      <dl data-guide-id="integrazioni-meta-esito" className="divide-y rounded-lg border text-sm">
        {[
          { voce: t("Pagine"), valori: selectedPages.map((p) => p.asset_name), vuoto: t("Da scegliere") },
          { voce: t("Account pubblicitario"), valori: assets.filter((a) => a.asset_type === "ad_account" && a.selected).map((a) => a.asset_name), vuoto: t("Nessuno: serve solo per le sponsorizzate") },
          { voce: t("Moduli attivi"), valori: activeForms.map((f) => f.form_name), vuoto: t("Nessuno attivo") },
        ].map((r) => (
          <div key={r.voce} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-4">
            <dt className="flex shrink-0 items-center gap-2 self-start text-muted-foreground sm:w-48">
              {r.valori.length > 0 ? <CheckCircle className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4 text-slate-300" />}{r.voce}
            </dt>
            <dd className={r.valori.length > 0 ? "min-w-0 break-words font-medium" : "text-muted-foreground"}>{r.valori.length > 0 ? r.valori.join(", ") : r.vuoto}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">{t("I nuovi lead entrano da soli nel CRM come contatti. L'opportunità nasce se hai scelto una pipeline nella mappatura, o se la crea una tua automazione.")}</p>

      {integration?.status === "connected" && modulo && (
        <section className="space-y-3 rounded-lg border bg-slate-50 p-4" data-guide-id="integrazioni-meta-prova" aria-label={t("Fai una prova")}>
          <div>
            <p className="text-sm font-medium">{t("Fai una prova")}</p>
            <p className="text-xs text-muted-foreground">
              {t("Manda un lead finto, «Mario Rossi (TEST)», che fa la strada dei lead veri. Le automazioni partono, ma al contatto finto non arriva nessun messaggio.")}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {activeForms.length > 1 && (
              <Select value={modulo.form_id} onValueChange={setScelto} disabled={sendingTest || inAttesa}>
                <SelectTrigger className="h-9 bg-white text-sm sm:w-72" aria-label={t("Modulo")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {activeForms.map((f) => <SelectItem key={f.form_id} value={f.form_id}>{f.form_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button type="button" variant="outline" size="sm" className="h-9 gap-2" onClick={handleSendTestLead} disabled={sendingTest || inAttesa}>
              {sendingTest ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
              {sendingTest ? t("Invio in corso...") : t("Invia lead di test")}
            </Button>
          </div>
          {prova && (
            <div role="status" className="flex items-start gap-2 text-sm">
              {inAttesa && <><Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted-foreground" /><span>{t("Prova inviata per «{modulo}». Di solito arriva entro 2 minuti: puoi restare qui o cambiare fase.", { modulo: prova.modulo })}</span></>}
              {esito.data?.stato === "arrivato" && (
                <>
                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    {esito.data.opportunitaMancata
                      ? t("Il contatto è arrivato, ma l'opportunità non è nata: ricontrolla pipeline e fase nella mappatura.")
                      : esito.data.opportunitaId
                        ? t("Funziona: il contatto e l'opportunità sono nel CRM.")
                        : t("Funziona: il contatto è nel CRM.")}{" "}
                    <a data-guide-id="integrazioni-meta-contatto" href={`${area}/marketing/contatti/${esito.data.contattoId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 underline underline-offset-2">
                      {t("Apri il contatto")}<ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </span>
                </>
              )}
              {problema && (
                <>
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>{esito.data?.stato === "scartato"
                    ? t("Il lead di prova non è entrato: controlla che il modulo «{modulo}» sia ancora acceso.", { modulo: prova.modulo })
                    : t("Il lead di prova non è ancora arrivato. Guarda nel «Registro» qui in alto, oppure rifai la prova.")}</span>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
