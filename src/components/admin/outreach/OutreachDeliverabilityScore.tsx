import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ShieldCheck, CheckCircle2, AlertTriangle, Loader2, ChevronRight } from "lucide-react";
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

export function OutreachDeliverabilityScore({ companyId, onGoto }: { companyId: string; onGoto?: () => void }) {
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
  const theme = score >= 75
    ? { ring: "text-emerald-500", bg: "from-emerald-500/10", text: "text-emerald-700", label: "Recapito ottimo" }
    : score >= 45
      ? { ring: "text-amber-500", bg: "from-amber-500/10", text: "text-amber-700", label: "Recapito da migliorare" }
      : { ring: "text-rose-500", bg: "from-rose-500/10", text: "text-rose-700", label: "Recapito a rischio" };

  if (domini.isError || sendersQ.isError || riepilogo.isError || freni.isError) {
    return <p role="alert" className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Punteggio di recapito momentaneamente indisponibile.</p>;
  }

  const R = 26, C = 2 * Math.PI * R;

  return (
    <section className={`rounded-xl border border-border bg-gradient-to-br ${theme.bg} to-transparent shadow-sm`}>
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        {/* Gauge */}
        <div className="flex items-center gap-3 sm:w-64 sm:shrink-0">
          <div className="relative h-16 w-16 shrink-0">
            <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
              <circle cx="32" cy="32" r={R} fill="none" strokeWidth="6" className="stroke-muted" />
              {!loading && (
                <circle cx="32" cy="32" r={R} fill="none" strokeWidth="6" strokeLinecap="round"
                  className={`${theme.ring} transition-all`} strokeDasharray={C}
                  strokeDashoffset={C - (C * score) / 100} />
              )}
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              {loading ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                : <span className="text-lg font-bold tabular-nums">{score}</span>}
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className={`h-4 w-4 shrink-0 ${theme.text}`} />
              <span className={`text-sm font-semibold leading-tight ${theme.text}`}>{theme.label}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground"
              title={model.sulTasso ? "Salute delle caselle in servizio sul tasso di rimbalzi e rifiuti, sulle email spedite da ciascuna." : "Salute sul numero di rimbalzi e rifiuti, che non scende mai: per il tasso serve la funzione outreach_inviate_per_casella."}>
              Configurazione e salute delle caselle, su 100{model.sulTasso ? "" : " · salute sul numero, non sul tasso"}.
            </p>
          </div>
        </div>

        {/* Breakdown + azioni */}
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            {[
              { k: "Autenticazione", v: model.dnsScore, max: 45 },
              { k: "Mittenti sani", v: model.senderScore, max: 35 },
              { k: "Riscaldamento", v: model.warmScore, max: 20 },
            ].map((c) => (
              <div key={c.k} className="rounded-lg border border-border bg-card/60 px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{c.k}</div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-sm font-semibold tabular-nums">{loading ? "—" : c.v}</span>
                  <span className="text-[10px] text-muted-foreground">/ {c.max}</span>
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/50" style={{ width: loading ? "0%" : `${(c.v / c.max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>

          {!loading && (
            model.actions.length > 0 ? (
              <ul className="space-y-1">
                {model.actions.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-[11px]">
                    <AlertTriangle className={`mt-0.5 h-3 w-3 shrink-0 ${a.sev === "high" ? "text-rose-500" : "text-amber-500"}`} />
                    <span><b className="text-foreground">{a.label}</b> <span className="text-muted-foreground">— {a.hint}</span></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-1.5 text-[11px] text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Tutto a posto: dominio autenticato, mittenti sani e pronti.
              </p>
            )
          )}
          {onGoto && (
            <button onClick={onGoto} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline">
              Vai alle impostazioni d'invio <ChevronRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
