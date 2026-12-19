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
  detail: string;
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
        {
          key: "assign-leads",
          severity: "info",
          title: "Verifica assegnazione lead",
          detail: "La reportistica chiamate diventa utile quando ogni lead ha un operatore assegnato.",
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
  const actions = buildActions(kpi, { unworkedLeads, workedNoAnswerLeads });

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
            title: "Sistema sotto controllo",
            detail: "Mantieni SLA sotto 5 minuti, almeno 3 tentativi nelle prime 24 ore e controllo qualità sugli appuntamenti.",
          },
        ],
  };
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
      title: "Recupera lead non lavorati",
      detail: `${counts.unworkedLeads} lead sono assegnati ma non hanno ancora una chiamata registrata.`,
    });
  }

  // Senza una prima chiamata misurata non c'è un tempo da giudicare.
  if (speed != null && (speed > 60 || (oltre24 ?? 0) > 20)) {
    actions.push({
      key: "speed-sla",
      severity: "critical",
      title: "Ripristina SLA di prima chiamata",
      detail: `Speed to lead medio ${formatMinutes(speed)}; obiettivo operativo: prima chiamata entro 5 minuti.`,
    });
  } else if (speed != null && speed > 5) {
    actions.push({
      key: "speed-improve",
      severity: "warning",
      title: "Riduci il tempo di presa in carico",
      detail: `Speed to lead medio ${formatMinutes(speed)}; prova notifiche immediate e assegnazione automatica.`,
    });
  }

  if (counts.workedNoAnswerLeads > 0 && contatto != null && contatto < 60) {
    actions.push({
      key: "no-answer",
      severity: contatto < 40 ? "critical" : "warning",
      title: "Aumenta recupero senza risposta",
      detail: `${counts.workedNoAnswerLeads} lead lavorati non risultano contattati: pianifica richiamo a fasce orarie diverse.`,
    });
  }

  if (appSuContattati != null && appSuContattati < 10 && kpi.lead_contattati >= 5) {
    actions.push({
      key: "script",
      severity: "warning",
      title: "Rivedi script e qualificazione",
      detail: `Solo il ${formatPct(appSuContattati)} dei contattati diventa appuntamento.`,
    });
  }

  if (kpi.chiamate_per_giorno > 0 && kpi.chiamate_per_giorno < 25 && kpi.giorni_lavorati >= 3) {
    actions.push({
      key: "volume",
      severity: "warning",
      title: "Aumenta volume chiamate",
      detail: `${formatNumber(kpi.chiamate_per_giorno)} chiamate/giorno: sotto il benchmark minimo operativo.`,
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
