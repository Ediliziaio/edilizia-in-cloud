import { CASI_MINIMI } from "@/lib/reporting/definizioniReport";

export type CallCenterDiagnosisSeverity = "good" | "info" | "warning" | "critical";

/** I tassi e i tempi possono mancare (`null`): divisore zero, nessun dato. */
export interface CallCenterOperationalInput {
  lead_assegnati: number;
  lead_lavorati: number;
  pct_lead_lavorati: number | null;
  lead_contattati: number;
  tasso_contatto: number | null;
  tentativi_totali: number;
  tentativi_per_contatto: number | null;
  avg_speed_to_lead_min: number | null;
  median_speed_to_lead_min: number | null;
  pct_entro_5min: number | null;
  pct_entro_1ora: number | null;
  pct_oltre_24ore: number | null;
  appuntamenti_fissati: number;
  tasso_app_su_contattati: number | null;
  tasso_app_su_assegnati: number | null;
  show_up_count: number;
  tasso_show_up: number | null;
  durata_media_min: number | null;
  chiamate_per_giorno: number;
  giorni_lavorati: number;
}

export interface CallCenterAction {
  key: string;
  severity: CallCenterDiagnosisSeverity;
  title: string;
  /** Frase con i segnaposto: i valori stanno in `valori`, una durata in `minuti`. */
  detail: string;
  valori?: Record<string, string | number>;
  minuti?: number;
}

export interface CallCenterOperationalDiagnosis {
  unworkedLeads: number;
  workedNoAnswerLeads: number;
  missedContactLeads: number;
  healthScore: number;
  healthLabel: "In controllo" | "Da monitorare" | "Critico";
  healthSeverity: CallCenterDiagnosisSeverity;
  primaryRisk: string;
  actions: CallCenterAction[];
}

export function buildCallCenterOperationalDiagnosis(
  kpi: CallCenterOperationalInput | null | undefined,
  /** Richiami con la data passata, adesso: finché ce ne sono, niente è «sotto controllo». */
  richiamiScaduti = 0,
): CallCenterOperationalDiagnosis {
  if (!kpi || kpi.lead_assegnati <= 0) {
    return {
      unworkedLeads: 0,
      workedNoAnswerLeads: 0,
      missedContactLeads: 0,
      healthScore: 0,
      healthLabel: "Da monitorare",
      healthSeverity: "info",
      primaryRisk: "Nessun lead assegnato nel periodo.",
      actions: [
        ...azioneRichiami(richiamiScaduti),
        {
          key: "assign-leads",
          severity: "info",
          title: "Assegna i contatti agli operatori",
          detail: "I numeri delle chiamate servono quando ogni contatto ha un operatore assegnato.",
        },
      ],
    };
  }

  const unworkedLeads = Math.max(0, kpi.lead_assegnati - kpi.lead_lavorati);
  const workedNoAnswerLeads = Math.max(0, kpi.lead_lavorati - kpi.lead_contattati);
  const missedContactLeads = Math.max(0, kpi.lead_assegnati - kpi.lead_contattati);
  const healthScore = computeHealthScore(kpi);
  const healthLabel = healthScore >= 85 ? "In controllo" : healthScore >= 65 ? "Da monitorare" : "Critico";
  const healthSeverity: CallCenterDiagnosisSeverity =
    healthLabel === "In controllo" ? "good" : healthLabel === "Da monitorare" ? "warning" : "critical";
  const actions = [...azioneRichiami(richiamiScaduti), ...buildActions(kpi, { unworkedLeads, workedNoAnswerLeads })];

  return {
    unworkedLeads,
    workedNoAnswerLeads,
    missedContactLeads,
    healthScore,
    healthLabel,
    healthSeverity,
    primaryRisk: buildPrimaryRisk(kpi, unworkedLeads, workedNoAnswerLeads),
    actions: actions.length
      ? actions
      : [
          {
            key: "protect-system",
            severity: "good",
            title: "Sotto controllo",
            detail: "Continuate così: prima chiamata entro 5 minuti e almeno 3 tentativi nelle prime 24 ore.",
          },
        ],
  };
}

function azioneRichiami(n: number): CallCenterAction[] {
  return n > 0 ? [{ key: "richiami-scaduti", severity: "critical", title: "Fai i richiami scaduti", detail: "{n} telefonate in programma con la data già passata.", valori: { n } }] : [];
}

function buildActions(
  kpi: CallCenterOperationalInput,
  counts: { unworkedLeads: number; workedNoAnswerLeads: number },
): CallCenterAction[] {
  const actions: CallCenterAction[] = [];

  const lavorati = kpi.pct_lead_lavorati;
  const contatto = kpi.tasso_contatto;
  const speed = kpi.avg_speed_to_lead_min;
  const oltre24 = kpi.pct_oltre_24ore;
  const appSuContattati = kpi.tasso_app_su_contattati;

  if (counts.unworkedLeads > 0 && ((lavorati ?? 0) < 95 || counts.unworkedLeads >= 3)) {
    actions.push({
      key: "recover-unworked",
      severity: counts.unworkedLeads >= 10 ? "critical" : "warning",
      title: "Chiama chi non è mai stato chiamato",
      detail: "{n} contatti assegnati senza nessuna chiamata registrata.",
      valori: { n: counts.unworkedLeads },
    });
  }

  // Senza una prima chiamata misurata non c'è un tempo da giudicare.
  if (speed != null && kpi.lead_lavorati >= CASI_MINIMI && (speed > 60 || (oltre24 ?? 0) > 20)) {
    actions.push({
      key: "speed-sla",
      severity: "critical",
      title: "Chiama prima i nuovi contatti",
      detail: "La prima chiamata arriva in media dopo {durata}: l'obiettivo è entro 5 minuti.",
      minuti: speed,
    });
  } else if (speed != null && kpi.lead_lavorati >= CASI_MINIMI && speed > 5) {
    actions.push({
      key: "speed-improve",
      severity: "warning",
      title: "Accorcia l'attesa della prima chiamata",
      detail: "In media {durata}: un avviso immediato e l'assegnazione automatica aiutano.",
      minuti: speed,
    });
  }

  if (counts.workedNoAnswerLeads > 0 && contatto != null && contatto < 60) {
    actions.push({
      key: "no-answer",
      severity: contatto < 40 ? "critical" : "warning",
      title: "Richiama chi non ha risposto",
      detail: "{n} contatti chiamati non hanno mai risposto: prova in un'altra fascia oraria.",
      valori: { n: counts.workedNoAnswerLeads },
    });
  }

  if (appSuContattati != null && appSuContattati < 10 && kpi.lead_contattati >= CASI_MINIMI) {
    actions.push({
      key: "script",
      severity: "warning",
      title: "Rivedi cosa si dice al telefono",
      detail: "Solo il {percentuale} di chi risponde fissa un appuntamento.",
      valori: { percentuale: formatPct(appSuContattati) },
    });
  }

  if (kpi.tasso_show_up != null && kpi.tasso_show_up < 50 && kpi.appuntamenti_fissati >= CASI_MINIMI) {
    actions.push({
      key: "show-up",
      severity: "warning",
      title: "Conferma gli appuntamenti il giorno prima",
      detail: "Solo il {percentuale} degli appuntamenti fissati viene fatto.",
      valori: { percentuale: formatPct(kpi.tasso_show_up) },
    });
  }

  if (kpi.chiamate_per_giorno > 0 && kpi.chiamate_per_giorno < 25 && kpi.giorni_lavorati >= 3) {
    actions.push({
      key: "volume",
      severity: "warning",
      title: "Fate più chiamate",
      detail: "{n} chiamate al giorno: sotto le 25 è difficile recuperare chi non risponde.",
      valori: { n: formatNumber(kpi.chiamate_per_giorno) },
    });
  }

  return actions.slice(0, 4);
}

function buildPrimaryRisk(
  kpi: CallCenterOperationalInput,
  unworkedLeads: number,
  workedNoAnswerLeads: number,
) {
  if (unworkedLeads > 0) return `${unworkedLeads} lead non lavorati stanno bloccando il follow-up.`;
  if (kpi.avg_speed_to_lead_min != null && kpi.avg_speed_to_lead_min > 60) return `Prima chiamata lenta: media ${formatMinutes(kpi.avg_speed_to_lead_min)}.`;
  if (workedNoAnswerLeads > 0) return `${workedNoAnswerLeads} lead lavorati sono ancora senza risposta.`;
  if (kpi.tasso_app_su_contattati != null && kpi.tasso_app_su_contattati < 10 && kpi.lead_contattati > 0) return "I contatti rispondono, ma pochi fissano appuntamento.";
  return "Nessun rischio operativo urgente rilevato.";
}

/**
 * Media delle sole componenti misurabili: un tasso senza divisore (nessun lead
 * contattato, nessuna prima chiamata) non è uno zero e non abbassa il punteggio.
 * Se non si misura niente il punteggio è 0: ci sono lead assegnati e nessuno lavorato.
 */
function computeHealthScore(kpi: CallCenterOperationalInput) {
  const componenti = [
    scoreAgainstTarget(kpi.pct_lead_lavorati, 90),
    scoreAgainstTarget(kpi.tasso_contatto, 60),
    scoreAgainstTarget(kpi.tasso_app_su_contattati, 20),
    scoreSpeed(kpi.avg_speed_to_lead_min),
  ].filter((v): v is number => v !== null);
  if (componenti.length === 0) return 0;
  return Math.round(componenti.reduce((s, v) => s + v, 0) / componenti.length);
}

function scoreAgainstTarget(value: number | null, target: number): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  if (target <= 0) return 0;
  return clamp((value / target) * 100, 0, 100);
}

function scoreSpeed(minutes: number | null): number | null {
  if (minutes == null || !Number.isFinite(minutes)) return null;
  if (minutes <= 5) return 100;
  if (minutes <= 60) return clamp(90 - ((minutes - 5) / 55) * 30, 55, 90);
  return clamp(55 - (minutes - 60) / 2, 0, 55);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatMinutes(value: number) {
  if (value < 60) return `${formatNumber(value)} min`;
  return `${formatNumber(value / 60)} h`;
}

function formatPct(value: number) {
  return `${formatNumber(value)}%`;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("it-IT", {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 1,
  }).format(value);
}
