import { Phone, Users, Zap, CalendarCheck, Timer, Target, PhoneCall, Clock } from "lucide-react";
import { KPICard, type ColorKey } from "@/components/reporting/shared/KPICard";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { variazionePercento, variazionePunti } from "@/lib/reporting/variazioneKpi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { fasciaSoglie, tassiOperatore, testoNumero, testoPercento } from "@/lib/reporting/callCenterNumeri";

/** Il colore della scheda: senza dato è neutro (blu), mai rosso né verde. */
function colore(v: number | null | undefined, soglie: readonly [number, number], meglioSeMinore = false): ColorKey {
  const f = fasciaSoglie(v, soglie, meglioSeMinore);
  return f === null ? "blue" : f === "buono" ? "green" : f === "medio" ? "yellow" : "red";
}

/** L'anello si disegna solo se il tasso esiste. */
function anello(v: number | null | undefined, soglie: [number, number]) {
  return typeof v === "number" ? { pct: v, soglie } : null;
}

interface Props {
  kpi: CallCenterKPI | null;
  /** Gli stessi numeri sul periodo prima (stessi giorni, tanti mesi prima). */
  prima?: CallCenterKPI | null;
  isLoading: boolean;
}

export function CallCenterKPISection({ kpi, prima, isLoading }: Props) {
  const t = useT();
  const p = prima ?? null;
  // Senza il periodo prima (o con zero lead) niente frase di confronto.
  const conPrima = !!p && (p.lead_assegnati ?? 0) > 0;
  if (!kpi && !isLoading) {
    return (
      <div className="text-center py-10 max-sm:py-4">
        <p className="text-muted-foreground">{t("Nessun dato disponibile per il periodo selezionato.")}</p>
        <p className="text-sm text-muted-foreground/70 mt-1 max-sm:hidden">{t("Verifica che i lead abbiano un operatore assegnato.")}</p>
      </div>
    );
  }

  const loc = intlCampo();
  const pct = (v: number | null | undefined) => testoPercento(v, loc);
  const num = (v: number | null | undefined, unita = "") => testoNumero(v, unita, loc);
  // Il tasso di contatto comune (contattati ogni 100 lead assegnati), accanto a quello sui lavorati.
  const contattoSuiLead = kpi ? tassiOperatore(kpi).contattoSuiLead : null;

  const cards = [
    {
      title: t("Speed to Lead"),
      value: num(kpi?.avg_speed_to_lead_min, " min"),
      subtitle: kpi?.median_speed_to_lead_min != null
        ? t("Mediana: {median_speed_to_lead_min} min · {pct_entro_5min} entro 5 min", { median_speed_to_lead_min: num(kpi.median_speed_to_lead_min), pct_entro_5min: pct(kpi?.pct_entro_5min) })
        : t("{pct_entro_5min} entro 5 min", { pct_entro_5min: pct(kpi?.pct_entro_5min) }),
      icon: Zap,
      colorKey: colore(kpi?.avg_speed_to_lead_min, [5, 60], true),
      benchmark: t("<5 min ottimo, <60 min buono"),
      variazione: conPrima && kpi?.avg_speed_to_lead_min != null ? variazionePercento(kpi.avg_speed_to_lead_min, p?.avg_speed_to_lead_min, true) : null,
    },
    {
      // Sui lead LAVORATI, non su tutti i lead: il nome lo dice, il sottotitolo dà anche quello sui lead.
      title: t("Contatto sui lead lavorati"),
      value: pct(kpi?.tasso_contatto),
      subtitle: t("{lead_contattati} contattati su {lead_lavorati} lavorati · {percentuale} dei lead assegnati", { lead_contattati: kpi?.lead_contattati ?? 0, lead_lavorati: kpi?.lead_lavorati ?? 0, percentuale: pct(contattoSuiLead) }),
      icon: Phone,
      colorKey: colore(kpi?.tasso_contatto, [40, 60]),
      benchmark: "40–70%",
      anello: anello(kpi?.tasso_contatto, [40, 60]),
      variazione: conPrima ? variazionePunti(kpi?.tasso_contatto, p?.tasso_contatto) : null,
    },
    {
      title: t("Tentativi / Contatto"),
      value: num(kpi?.tentativi_per_contatto),
      subtitle: t("{tentativi_totali} chiamate totali", { tentativi_totali: kpi?.tentativi_totali ?? 0 }),
      icon: PhoneCall,
      colorKey: colore(kpi?.tentativi_per_contatto, [3, 5], true),
      benchmark: t("<3 ottimo, <5 ok"),
      variazione: conPrima ? variazionePercento(kpi?.tentativi_per_contatto, p?.tentativi_per_contatto, true) : null,
    },
    {
      title: t("Appuntamenti Fissati"),
      value: `${kpi?.appuntamenti_fissati ?? 0}`,
      subtitle: t("{tasso_app_su_contattati} su contattati · {tasso_app_su_assegnati} su assegnati", { tasso_app_su_contattati: pct(kpi?.tasso_app_su_contattati), tasso_app_su_assegnati: pct(kpi?.tasso_app_su_assegnati) }),
      icon: CalendarCheck,
      colorKey: colore(kpi?.tasso_app_su_contattati, [10, 20]),
      benchmark: t("20–40% su contattati"),
      variazione: conPrima ? variazionePercento(kpi?.appuntamenti_fissati, p?.appuntamenti_fissati) : null,
    },
    {
      title: t("Show-Up Rate"),
      value: pct(kpi?.tasso_show_up),
      subtitle: t("{show_up_count} / {appuntamenti_fissati} appuntamenti", { show_up_count: kpi?.show_up_count ?? 0, appuntamenti_fissati: kpi?.appuntamenti_fissati ?? 0 }),
      icon: Users,
      colorKey: colore(kpi?.tasso_show_up, [50, 70]),
      benchmark: t(">70% ottimo"),
      anello: anello(kpi?.tasso_show_up, [50, 70]),
      variazione: conPrima ? variazionePunti(kpi?.tasso_show_up, p?.tasso_show_up) : null,
    },
    {
      title: t("Lead Lavorati"),
      value: pct(kpi?.pct_lead_lavorati),
      subtitle: t("{lead_lavorati} / {lead_assegnati} assegnati", { lead_lavorati: kpi?.lead_lavorati ?? 0, lead_assegnati: kpi?.lead_assegnati ?? 0 }),
      icon: Target,
      colorKey: colore(kpi?.pct_lead_lavorati, [70, 90]),
      benchmark: ">90%",
      anello: anello(kpi?.pct_lead_lavorati, [70, 90]),
      variazione: conPrima ? variazionePunti(kpi?.pct_lead_lavorati, p?.pct_lead_lavorati) : null,
    },
    {
      title: t("Chiamate / Giorno"),
      value: `${kpi?.chiamate_per_giorno ?? 0}`,
      subtitle: t("{giorni_lavorati} giorni attivi nel periodo", { giorni_lavorati: kpi?.giorni_lavorati ?? 0 }),
      icon: Clock,
      // Zero chiamate con zero giorni attivi è «nessuna attività», non un voto.
      colorKey: (kpi?.giorni_lavorati ?? 0) > 0 ? colore(kpi?.chiamate_per_giorno, [20, 50]) : "blue" as ColorKey,
      benchmark: t("50–100/gg"),
      variazione: conPrima ? variazionePercento(kpi?.chiamate_per_giorno, p?.chiamate_per_giorno) : null,
    },
    {
      title: t("Durata Media Chiamata"),
      value: num(kpi?.durata_media_min, " min"),
      subtitle: t("Solo chiamate con risposta"),
      icon: Timer,
      colorKey: "blue" as ColorKey,
      benchmark: t("3–8 min"),
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 max-sm:grid-cols-2 max-sm:gap-2">
      {cards.map(card => (
        <KPICard key={card.title} {...card} isLoading={isLoading} />
      ))}
    </div>
  );
}
