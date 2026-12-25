import type { VendorKPI } from "@/hooks/useVendorReport";
import { CASI_MINIMI } from "@/lib/reporting/definizioniReport";
import { SOGLIE_VENDITORI as SOGLIE } from "@/lib/reporting/venditoriRegole";

export type VendorDiagnosisSeverity = "good" | "info" | "warning" | "critical";

export interface VendorIntegrationHealth {
  unassignedContacts: number;
  unassignedOpportunities: number;
  unassignedAppointments: number;
  appointmentsWithoutContact: number;
  pastUncompletedAppointments: number;
  staleOpenOpportunities: number;
}

export interface VendorAction {
  key: string;
  severity: VendorDiagnosisSeverity;
  title: string;
  /** Frasi con i segnaposto, unite da « · »: i valori stanno in `valori`, così a schermo si traducono. */
  detail: string[];
  valori?: Record<string, string | number>;
}

export interface VendorOperationalDiagnosis {
  openOpportunities: number;
  pipelineCoverage: number;
  unresolvedAppointments: number;
  integrationIssues: number;
  healthScore: number;
  healthLabel: "In controllo" | "Da monitorare" | "Critico";
  healthSeverity: VendorDiagnosisSeverity;
  primaryRisk: string;
  actions: VendorAction[];
}

const EMPTY_INTEGRATION: VendorIntegrationHealth = {
  unassignedContacts: 0,
  unassignedOpportunities: 0,
  unassignedAppointments: 0,
  appointmentsWithoutContact: 0,
  pastUncompletedAppointments: 0,
  staleOpenOpportunities: 0,
};

export function buildVendorOperationalDiagnosis(
  kpi: VendorKPI | null | undefined,
  integration: VendorIntegrationHealth | null | undefined = EMPTY_INTEGRATION,
): VendorOperationalDiagnosis {
  const health = integration ?? EMPTY_INTEGRATION;

  // «Nessuna attività» vuol dire niente di niente: opp_totali conta solo le
  // opportunità CREATE nel periodo, e chi ha chiuso contratti nati prima o ha
  // solo appuntamenti non è un venditore senza dati.
  const attivita = kpi
    ? kpi.opp_totali + kpi.opp_vinte + kpi.opp_perse + kpi.opp_aperte + kpi.appuntamenti_fissati
    : 0;
  if (!kpi || attivita <= 0) {
    const integrationIssues = countIntegrationIssues(health);
    return {
      openOpportunities: 0,
      pipelineCoverage: 0,
      unresolvedAppointments: health.pastUncompletedAppointments,
      integrationIssues,
      healthScore: integrationIssues > 0 ? 55 : 0,
      healthLabel: integrationIssues > 0 ? "Da monitorare" : "Da monitorare",
      healthSeverity: integrationIssues > 0 ? "warning" : "info",
      primaryRisk: integrationIssues > 0
        ? `${integrationIssues} record CRM/calendario non sono collegati correttamente.`
        : "Nessuna opportunità venditore nel periodo selezionato.",
      actions: integrationIssues > 0
        ? [buildAssignmentAction(health)]
        : [
            {
              key: "check-assignment",
              severity: "info",
              title: "Assegna un venditore",
              detail: ["I numeri dei venditori servono quando contatti, appuntamenti e trattative hanno un venditore."],
            },
          ],
    };
  }

  const openOpportunities = Math.max(0, kpi.opp_aperte);
  const pipelineCoverage = computePipelineCoverage(kpi);
  const unresolvedAppointments = Math.max(0, health.pastUncompletedAppointments);
  const integrationIssues = countIntegrationIssues(health);
  const healthScore = computeHealthScore(kpi, health, pipelineCoverage);
  const healthLabel = healthScore >= 85 ? "In controllo" : healthScore >= 65 ? "Da monitorare" : "Critico";
  const healthSeverity: VendorDiagnosisSeverity =
    healthLabel === "In controllo" ? "good" : healthLabel === "Da monitorare" ? "warning" : "critical";
  const actions = buildActions(kpi, health, pipelineCoverage);

  return {
    openOpportunities,
    pipelineCoverage,
    unresolvedAppointments,
    integrationIssues,
    healthScore,
    healthLabel,
    healthSeverity,
    primaryRisk: buildPrimaryRisk(kpi, health, pipelineCoverage, integrationIssues),
    actions: actions.length
      ? actions.slice(0, 5)
      : [
          {
            key: "protect-sales-system",
            severity: "good",
            title: "Sotto controllo",
            detail: ["Ogni trattativa ha una prossima azione e ogni appuntamento un esito."],
          },
        ],
  };
}

function buildActions(
  kpi: VendorKPI,
  health: VendorIntegrationHealth,
  pipelineCoverage: number,
): VendorAction[] {
  const actions: VendorAction[] = [];
  const integrationIssues = countIntegrationIssues(health);

  if (integrationIssues > 0) {
    actions.push(buildAssignmentAction(health));
  }

  if (health.staleOpenOpportunities > 0) {
    actions.push({
      key: "recover-stale-pipeline",
      severity: health.staleOpenOpportunities >= 8 ? "critical" : "warning",
      title: "Riprendi le trattative ferme",
      detail: ["{n} trattative scadute, senza prossima azione o ferme da oltre 14 giorni"],
      valori: { n: formatNumber(health.staleOpenOpportunities) },
    });
  }

  if (health.pastUncompletedAppointments > 0) {
    actions.push({
      key: "close-appointment-outcomes",
      severity: health.pastUncompletedAppointments >= 6 ? "critical" : "warning",
      title: "Scrivi com'è andata agli appuntamenti",
      detail: ["{n} appuntamenti già passati senza esito"],
      valori: { n: formatNumber(health.pastUncompletedAppointments) },
    });
  }

  // Show-up senza esiti = non calcolabile: gli appuntamenti da esitare li
  // segnala già «close-appointment-outcomes», non sono no-show.
  const conEsito = kpi.appuntamenti_effettuati + kpi.appuntamenti_no_show;
  if (kpi.tasso_show_up != null && kpi.tasso_show_up < SOGLIE.tasso_show_up.buono && conEsito >= CASI_MINIMI) {
    actions.push({
      key: "reduce-no-show",
      severity: kpi.tasso_show_up < SOGLIE.tasso_show_up.critico ? "critical" : "warning",
      title: "Conferma gli appuntamenti il giorno prima",
      detail: ["{n} clienti non si sono presentati: si fa il {percentuale} degli appuntamenti"],
      valori: { n: formatNumber(kpi.appuntamenti_no_show), percentuale: formatPct(kpi.tasso_show_up) },
    });
  }

  if (kpi.tasso_app_to_close != null && kpi.tasso_app_to_close < SOGLIE.tasso_app_to_close.buono && kpi.appuntamenti_effettuati >= CASI_MINIMI) {
    actions.push({
      key: "improve-sales-conversion",
      severity: kpi.tasso_app_to_close < SOGLIE.tasso_app_to_close.critico ? "critical" : "warning",
      title: "Segui di più chi ha già avuto un appuntamento",
      detail: ["Solo il {percentuale} degli appuntamenti fatti diventa una vendita"],
      valori: { percentuale: formatPct(kpi.tasso_app_to_close) },
    });
  }

  if (pipelineCoverage > 0 && pipelineCoverage < 3 && kpi.fatturato_generato > 0) {
    actions.push({
      key: "increase-pipeline-coverage",
      severity: pipelineCoverage < 2 ? "critical" : "warning",
      title: "Servono più trattative aperte",
      detail: ["Le trattative aperte valgono {n} volte il venduto: meglio almeno 3"],
      valori: { n: formatNumber(pipelineCoverage) },
    });
  }

  if (kpi.avg_giorni_chiusura >= SOGLIE.avg_giorni_chiusura.critico && kpi.opp_vinte >= CASI_MINIMI) {
    actions.push({
      key: "shorten-sales-cycle",
      severity: "warning",
      title: "Accorcia i tempi di vendita",
      detail: ["In media servono {n} giorni: una scadenza sul preventivo aiuta"],
      valori: { n: formatNumber(kpi.avg_giorni_chiusura) },
    });
  }

  if (kpi.fatturato_perso > kpi.fatturato_generato && kpi.opp_perse > 0) {
    actions.push({
      key: "review-lost-reasons",
      severity: "warning",
      title: "Guarda perché si perdono le trattative",
      detail: ["Perse per {perso}, vinte per {vinto}"],
      valori: { perso: formatCurrency(kpi.fatturato_perso), vinto: formatCurrency(kpi.fatturato_generato) },
    });
  }

  return actions;
}

function buildAssignmentAction(health: VendorIntegrationHealth): VendorAction {
  return {
    key: "fix-crm-assignment",
    severity: countIntegrationIssues(health) >= 10 ? "critical" : "warning",
    title: "Completa i collegamenti mancanti",
    detail: [
      health.unassignedContacts > 0 ? "{contatti} contatti senza venditore" : "",
      health.unassignedOpportunities > 0 ? "{trattative} trattative senza venditore" : "",
      health.unassignedAppointments > 0 ? "{appuntamenti} appuntamenti senza venditore" : "",
      health.appointmentsWithoutContact > 0 ? "{senzaContatto} appuntamenti senza contatto" : "",
    ].filter(Boolean),
    valori: {
      contatti: formatNumber(health.unassignedContacts), trattative: formatNumber(health.unassignedOpportunities),
      appuntamenti: formatNumber(health.unassignedAppointments), senzaContatto: formatNumber(health.appointmentsWithoutContact),
    },
  };
}

function buildPrimaryRisk(
  kpi: VendorKPI,
  health: VendorIntegrationHealth,
  pipelineCoverage: number,
  integrationIssues: number,
) {
  if (integrationIssues > 0) return `${formatNumber(integrationIssues)} record CRM/calendario non sono collegati correttamente.`;
  if (health.staleOpenOpportunities > 0) return `${formatNumber(health.staleOpenOpportunities)} opportunità aperte sono senza prossimo passo o ferme da oltre 14 giorni.`;
  if (health.pastUncompletedAppointments > 0) return `${formatNumber(health.pastUncompletedAppointments)} appuntamenti passati non hanno ancora un esito.`;
  if (kpi.tasso_app_to_close != null && kpi.tasso_app_to_close < SOGLIE.tasso_app_to_close.critico && kpi.appuntamenti_effettuati > 0) return "Gli appuntamenti vengono fatti, ma convertono poco in vendite.";
  if (pipelineCoverage > 0 && pipelineCoverage < 3) return `Pipeline coverage ${formatNumber(pipelineCoverage)}x: forecast commerciale fragile.`;
  return "Nessun rischio operativo urgente rilevato.";
}

function computeHealthScore(kpi: VendorKPI, health: VendorIntegrationHealth, pipelineCoverage: number) {
  // Un tasso non calcolabile (niente chiuso, nessun appuntamento con esito)
  // esce dal conto e il suo peso si ridistribuisce: prima valeva 0 e bastava
  // un mese senza appuntamenti per finire «Critico».
  const parti: { valore: number | null; peso: number }[] = [
    { valore: kpi.tasso_chiusura == null ? null : scoreAgainstTarget(kpi.tasso_chiusura, SOGLIE.tasso_chiusura.buono), peso: 0.22 },
    { valore: kpi.tasso_show_up == null ? null : scoreAgainstTarget(kpi.tasso_show_up, SOGLIE.tasso_show_up.buono), peso: 0.18 },
    { valore: kpi.tasso_app_to_close == null ? null : scoreAgainstTarget(kpi.tasso_app_to_close, SOGLIE.tasso_app_to_close.buono), peso: 0.22 },
    { valore: scoreAgainstTarget(pipelineCoverage, 3), peso: 0.18 },
    { valore: scoreIntegration(health), peso: 0.2 },
  ];
  const presenti = parti.filter((p): p is { valore: number; peso: number } => p.valore != null);
  const pesi = presenti.reduce((a, p) => a + p.peso, 0);
  return pesi > 0 ? Math.round(presenti.reduce((a, p) => a + p.valore * p.peso, 0) / pesi) : 0;
}

function computePipelineCoverage(kpi: VendorKPI) {
  if (kpi.fatturato_generato > 0) {
    return roundOne(kpi.pipeline_valore / kpi.fatturato_generato);
  }
  if (kpi.pipeline_valore > 0 && kpi.importo_medio_chiusura > 0) {
    return roundOne(kpi.pipeline_valore / kpi.importo_medio_chiusura);
  }
  return 0;
}

function countIntegrationIssues(health: VendorIntegrationHealth) {
  return Math.max(0,
    health.unassignedContacts +
      health.unassignedOpportunities +
      health.unassignedAppointments +
      health.appointmentsWithoutContact,
  );
}

function scoreIntegration(health: VendorIntegrationHealth) {
  const hardIssues = countIntegrationIssues(health);
  const operationalIssues = health.pastUncompletedAppointments + health.staleOpenOpportunities;
  return clamp(100 - hardIssues * 6 - operationalIssues * 4, 0, 100);
}

function scoreAgainstTarget(value: number, target: number) {
  if (target <= 0) return 0;
  return clamp((Number(value || 0) / target) * 100, 0, 100);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function roundOne(value: number) {
  return Math.round(value * 10) / 10;
}

function formatPct(value: number | null | undefined) {
  return `${formatNumber(value ?? 0)}%`;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("it-IT", {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 1,
  }).format(value);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0, useGrouping: "always" }).format(value);
}
