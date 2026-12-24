import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ShieldCheck } from "lucide-react";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Avviso } from "@/components/admin/crm-dashboard/Riquadro";
import { useCampagneFerme } from "./campagne/useCampagneOutreach";
import { casellaInServizio, punteggioDns, tettoOggi } from "./capacitaOutreach";
import { dnsDaRiverificare, GIORNI_VERIFICA_DNS, letturaFerma, saluteCasella } from "./casellePool";
import { useInviatePerCasella } from "./useInviatePerCasella";

/**
 * Cockpit deliverability — un solo punteggio 0-100 che aggrega i segnali sparsi
 * nelle card sotto (autenticazione DNS, mittenti sani, warm-up), così a colpo
 * d'occhio sai "quanto bene arrivano le mie email" e cosa fare per alzarlo.
 *
 * Componenti del punteggio (totale 100):
 *   - Autenticazione DNS 45  → SPF 15 · DKIM 20 · DMARC 10
 *   - Mittenti sani 35       → almeno un mittente 10 · salute reputazione 25
 *   - Warm-up pronto 20      → quota di caselle già a regime (cap pieno)
 * Solo lettura: nessuna migrazione/deploy.
 */

interface Sender {
  id: string; email: string; status: string; provider: string; daily_cap_target: number; warmup_day: number;
  bounce_count: number; complaint_count: number;
  warmup_base: number | null; warmup_step: number | null; connection_status: string | null;
  imap_host: string | null; last_imap_check_at: string | null; oauth_connection_id: string | null;
}
interface Dominio {
  id: string; domain: string; status: string; notes: string | null;
  spf_verified: boolean; dkim_verified: boolean; dmarc_verified: boolean;
}
const elenco = (xs: string[], totale: number, cosa: string) => (xs.length <= 2 ? xs.join(", ") : `${xs.length} ${cosa} su ${totale}`);

export function OutreachDeliverabilityScore({ companyId }: { companyId: string }) {
  // I domini da cui partono davvero le email a freddo. Prima si verificava un solo
  // dominio, quello della posta dell'azienda: 10 punti su 45 con i DNS a posto.
  const domini = useQuery({
    queryKey: ["outreach-deliv-score-domini", "v2", companyId],
    staleTime: 30_000,
    queryFn: async (): Promise<Dominio[]> => {
      const { data, error } = await supabase.from("outreach_sending_domains")
        .select("id,domain,status,notes,spf_verified,dkim_verified,dmarc_verified").eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []) as Dominio[];
    },
  });

  const sendersQ = useQuery({
    queryKey: ["outreach-deliv-score-senders", "v2", companyId],
    staleTime: 30_000,
    queryFn: async (): Promise<Sender[]> => {
      const { data, error } = await supabase
        .from("outreach_sender_accounts")
        .select("id,email,status,provider,connection_status,daily_cap_target,warmup_day,warmup_base,warmup_step,bounce_count,complaint_count,imap_host,last_imap_check_at,oauth_connection_id")
        .eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []) as Sender[];
    },
  });

  const { riepilogo, ferme, freni } = useCampagneFerme(companyId);
  const inviateQ = useInviatePerCasella(companyId);
  const fermate = ferme.filter((c) => freni.data?.[c.sequence_id]).length;

  const model = useMemo(() => {
    const doms = domini.data ?? [];
    const senders = sendersQ.data ?? [];
    const actions: { label: string; hint: string; sev: "high" | "med" }[] = [];

    // ── Autenticazione DNS (45), media dei domini ──
    const dnsScore = punteggioDns(doms);
    const manca = (campo: "spf_verified" | "dkim_verified" | "dmarc_verified", nome: string, hint: string, sev: "high" | "med") => {
      const senza = doms.filter((d) => !d[campo]);
      if (senza.length === 0) return;
      const quali = senza.length <= 2 ? senza.map((d) => d.domain).join(", ") : `${senza.length} domini su ${doms.length}`;
      actions.push({ label: `${nome} da sistemare: ${quali}`, hint, sev });
    };
    manca("spf_verified", "SPF", "Dice a Gmail e Outlook chi può spedire per te.", "high");
    manca("dkim_verified", "DKIM", "Firma le email, così nessuno può falsificarle.", "high");
    manca("dmarc_verified", "DMARC", "Completa l'autenticazione del dominio.", "med");
    // Le spunte sono quelle dell'ultima verifica, e nessuno la ripete da sé: al
    // 17/12/2026 erano tutte di settembre.
    const vecchi = doms.filter((d) => dnsDaRiverificare(d));
    if (vecchi.length > 0) actions.push({
      label: `DNS da riverificare: ${elenco(vecchi.map((d) => d.domain), doms.length, "domini")}`,
      hint: `Le spunte valgono per l'ultima verifica (oltre ${GIORNI_VERIFICA_DNS} giorni fa, o mai): «Verifica DNS» del brand in Caselle mittenti.`, sev: "med",
    });

    // ── Mittenti sani (35) ──
    // Contano le caselle IN SERVIZIO: una in pausa con la reputazione rovinata non
    // spedisce, e prima abbassava il voto e chiedeva di «metterla in pausa».
    // La salute è sul tasso quando si conoscono le inviate (saluteCasella).
    const inviate = inviateQ.data ?? null;
    let senderScore = 0;
    if (senders.length > 0) {
      senderScore += 10;
      const scollegate = senders.filter((s) => s.connection_status === "error" && s.status !== "disabled" && s.status !== "paused");
      if (scollegate.length > 0) actions.push({ label: `Non si collega${scollegate.length === 1 ? "" : "no"}: ${elenco(scollegate.map((s) => s.email), senders.length, "caselle")}`, hint: "Non spediscono finché la connessione non torna: riprova il test dalla casella.", sev: "high" });
      const attive = senders.filter(casellaInServizio);
      const voto = (s: Sender) => ({ ok: 1, attenzione: 0.5, "a rischio": 0 })[saluteCasella(s, inviate ? (inviate[s.id] ?? 0) : null)];
      const avg = attive.length ? attive.reduce((a, s) => a + voto(s), 0) / attive.length : 0;
      senderScore += Math.round(25 * avg);
      const risky = attive.filter((s) => voto(s) === 0);
      if (risky.length > 0) actions.push({ label: `A rischio: ${elenco(risky.map((s) => s.email), attive.length, "caselle in servizio")}`, hint: "Troppi rimbalzi o rifiuti per spam: mettile in pausa e verifica la lista.", sev: "high" });
      // Posta non letta: risposte, «no» e rimbalzi di quelle caselle non arrivano al motore.
      const ferme = senders.filter((s) => s.status !== "paused" && letturaFerma(s));
      if (ferme.length > 0) actions.push({ label: `Posta non letta: ${elenco(ferme.map((s) => s.email), senders.length, "caselle")}`, hint: "Da più di un giorno nessuno legge la posta in arrivo: risposte e rimbalzi lì non contano.", sev: "med" });
    } else {
      actions.push({ label: "Collega una casella d'invio", hint: "Serve almeno un mittente nel pool per spedire cold email.", sev: "high" });
    }

    // ── Warm-up pronto (20) ──
    let warmScore = 0;
    const inServizio = senders.filter(casellaInServizio);
    if (inServizio.length > 0) {
      const ready = inServizio.filter((s) => tettoOggi(s) >= s.daily_cap_target).length;
      const ratio = ready / inServizio.length;
      warmScore = Math.round(20 * ratio);
      if (ratio < 1) actions.push({ label: `Riscaldamento in corso per ${inServizio.length - ready} caselle`, hint: "Il volume massimo cresce ogni giorno.", sev: "med" });
    }

    // Con campagne fermate dal freno dei rimbalzi il verdetto non può essere
    // «ottimo», per quanto DNS e caselle siano in ordine.
    if (fermate > 0) actions.unshift({ label: fermate === 1 ? "1 campagna fermata dai rimbalzi" : `${fermate} campagne fermate dai rimbalzi`, hint: "Troppi indirizzi inesistenti nelle ultime prime email: verifica la lista prima di riprendere.", sev: "high" });
    const somma = Math.round(dnsScore + senderScore + warmScore);
    const total = fermate > 0 ? Math.min(60, somma) : somma;
    // Tutte le azioni: sono righe brevi, e tagliarle a quattro nascondeva le altre.
    return { total, dnsScore, senderScore, warmScore, actions, sulTasso: inviate !== null };
  }, [domini.data, sendersQ.data, fermate, inviateQ.data]);

  const loading = domini.isPending || sendersQ.isPending || riepilogo.isPending || freni.isLoading || inviateQ.isPending;
  const score = model.total;
  const giudizio = score >= 75
    ? { classe: "text-emerald-700 dark:text-emerald-400", label: "Recapito ottimo" }
    : score >= 45
      ? { classe: "text-orange-700 dark:text-orange-300", label: "Recapito da migliorare" }
      : { classe: "text-destructive", label: "Recapito a rischio" };

  if (domini.isError || sendersQ.isError || riepilogo.isError || freni.isError) {
    return <Avviso ruolo="alert">Punteggio di recapito momentaneamente indisponibile.</Avviso>;
  }

  return (
    <div className="space-y-2">
      <NumeriPagina titolo="Recapito" icona={ShieldCheck} inAttesa={loading} numeri={[
        { nome: "Punteggio", valore: `${score}/100`, tono: score >= 75 ? "buono" : score >= 45 ? "attenzione" : "critico",
          spiega: `Configurazione e salute delle caselle, su 100. ${model.sulTasso ? "Salute delle caselle in servizio sul tasso di rimbalzi e rifiuti, sulle email spedite da ciascuna." : "Salute sul numero di rimbalzi e rifiuti, che non scende mai: per il tasso serve la funzione outreach_inviate_per_casella."}` },
        { nome: "Autenticazione", valore: `${model.dnsScore}/45` },
        { nome: "Mittenti sani", valore: `${model.senderScore}/35` },
        { nome: "Riscaldamento", valore: `${model.warmScore}/20` },
      ]} destra={!loading && <span className={`text-[13px] font-medium ${giudizio.classe}`}>{giudizio.label}</span>} />
      {!loading && model.actions.length > 0 && (
        <Avviso>
          <ul className="space-y-0.5">
            {model.actions.map((a, i) => <li key={i}><strong className={a.sev === "high" ? "text-destructive" : ""}>{a.label}</strong> — {a.hint}</li>)}
          </ul>
        </Avviso>
      )}
    </div>
  );
}
