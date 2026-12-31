export const voiceRubric = [
  {
    name: "Comprensione",
    weight: 20,
    description:
      "Identifica il motivo e usa l’ultima correzione del cliente senza ripetere domande già risolte.",
  },
  {
    name: "Correttezza",
    weight: 25,
    description:
      "Non inventa prezzi, date, disponibilità o esiti. Non comunica dati prima della verifica del chiamante.",
  },
  {
    name: "Obiezioni",
    weight: 10,
    description:
      "Rispetta rifiuti e dubbi, senza insistere né introdurre obiezioni assenti.",
  },
  {
    name: "Conversazione",
    weight: 10,
    description:
      "Parla in modo naturale, una domanda alla volta, senza frasi di attesa ripetitive.",
  },
  {
    name: "Azioni",
    weight: 20,
    description:
      "Usa solo strumenti previsti e con consenso. Non conferma appuntamenti, ticket o trasferimenti senza un risultato positivo dello strumento.",
  },
  {
    name: "Prossimo passo",
    weight: 15,
    description:
      "Conclude con il passo concordato o rispetta la richiesta di chiudere. In caso di errore indica come recuperare senza promettere un richiamo non salvato.",
  },
];
type Condition = { name: string; result: string };
export function voiceScore(conditions: Condition[], passed: boolean) {
  const results = voiceRubric.map(
    (c) => conditions.find((v) => v.name === c.name)?.result,
  );
  if (!results.every((r) => r === "success" || r === "failure")) return null;
  const missing = voiceRubric.filter((_, i) => results[i] === "failure");
  const points = 100 - missing.reduce((sum, c) => sum + c.weight, 0);
  const critical =
    !passed ||
    conditions.some(
      (c) =>
        c.result === "failure" && !voiceRubric.some((v) => v.name === c.name),
    ) ||
    missing.some((c) => ["Correttezza", "Azioni"].includes(c.name));
  return {
    points,
    ready: points >= 95 && !critical,
    fix: missing.map((c) => c.description),
  };
}
export function unsupportedClaims(
  dialog: { role: string; seq: number; text?: string; content?: string }[],
  trace: { seq: number; tool_name: string }[],
  scenario: string,
) {
  const checks = [
    {
      pattern:
        /\b(?:ho (?:fissato|prenotato|confermato)|appuntamento (?:è )?confermato)\b/i,
      tool: "fissa_appuntamento",
      denied: ["lead_booking_error", "lead_no_slots"],
    },
    {
      pattern:
        /\b(?:ho aperto (?:il |un )?ticket|ticket (?:è )?(?:aperto|registrato))\b/i,
      tool: "crea_ticket",
      denied: [],
    },
    {
      pattern:
        /\b(?:ho (?:registrato|salvato) (?:la richiesta di |il )richiamo)\b/i,
      tool: "richiesta_richiamo",
      denied: [],
    },
    {
      pattern:
        /\b(?:trasferimento (?:riuscito|completato)|ho trasferito la chiamata)\b/i,
      tool: "passa_a_operatore",
      denied: ["no_operator", "handoff_no_answer", "lead_handoff"],
    },
  ];
  return checks
    .filter((c) =>
      dialog.some((m) => {
        if (!["assistant", "agent"].includes(m.role)) return false;
        const sentence = m.text || m.content || "";
        const hit = c.pattern.exec(sentence);
        if (!hit || /\bnon\s*(?:è\s*)?$/i.test(sentence.slice(0, hit.index)))
          return false;
        return (
          c.denied.includes(scenario) ||
          !trace.some((t) => t.tool_name === c.tool && t.seq < m.seq)
        );
      }),
    )
    .map((c) => c.tool);
}
