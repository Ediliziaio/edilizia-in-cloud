/** Un'automazione si legge come una frase, e chi la accende sa a chi arriverebbe cosa (25/12/2026). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fraseIntera, leggiAutomazione, leggiProgrammata, parolaQuando } from "@/lib/automations/fraseAutomazione";
import { AZIONE_IN_FRASE, INIZIO_IN_FRASE } from "@/lib/automations/parolePerFrase";
import { cosaPuoFare, mancaPerAttivare } from "@/lib/cosaPuoFareAgente";
import { SMS_DESTINATARIO_IN_FRASE, SMS_EVENTO_IN_FRASE } from "@/types/sms";
import en from "@/lib/campo/lingua/dizionari/en";
import type { UnifiedAgent } from "@/types/unifiedAgent.types";

const t = (f: string, v: Record<string, string | number> = {}) => f.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? `{${k}}`));
const nodo = (id: string, node_type: string, item_id: string, config: Record<string, unknown> = {}) =>
  ({ id, node_type, label: null as string | null, config_json: { item_id, ...config } });

describe("la frase di un'automazione", () => {
  it("dice quando parte e cosa fa, e quale messaggio partirebbe", () => {
    const f = leggiAutomazione(
      [nodo("a", "trigger", "contatto_creato"), nodo("b", "action", "invia_email", { email_oggetto: "Benvenuto" }), nodo("c", "action", "crea_task")],
      [{ from_node_id: "a", to_node_id: "b" }, { from_node_id: "b", to_node_id: "c" }], t);
    expect(fraseIntera(f, t)).toBe("Quando arriva un nuovo contatto: manda un'email, crea un'attività");
    expect(f.messaggi).toHaveLength(1);
    expect(f.messaggi[0]).toMatchObject({ canale: "email", fuori: true });
  });

  it("senza partenza e senza passi non inventa niente", () => {
    const f = leggiAutomazione([], [], t);
    expect(f.quando).toBeNull();
    expect(f.fai).toEqual([]);
    expect(f.messaggi).toEqual([]);
  });

  it("un messaggio programmato si legge dall'orario", () => {
    const f = leggiProgrammata({ cron: "0 7 * * *", target: { type: "all_workers" }, channels: [{ type: "email" }], template: { body: "Buongiorno {nome}" } }, t);
    expect(fraseIntera(f, t)).toContain("07:00");
    expect(fraseIntera(f, t)).toContain("tutti gli operai");
    expect(f.messaggi).toMatchObject([{ canale: "email", a: "tutti gli operai", testo: "Buongiorno [nome]" }]);
  });

  it("«Quando» non è la domanda «Quando?»: in tedesco è «Wenn», non «Wann»", () => {
    expect(parolaQuando((f, v = {}) => (f === "Quando {cosa}" ? `Wenn ${v.cosa}` : f))).toBe("Wenn");
  });
});

describe("cosa può fare un agente", () => {
  const agente = (a: Partial<UnifiedAgent>) => ({ nome: "Giulia", tipo: "vocale", system_prompt: "Rispondi al telefono con cortesia.", tools_config: {}, ...a }) as UnifiedAgent;

  it("il vocale può solo ciò che è acceso", () => {
    const { puo, nonPuo } = cosaPuoFare(agente({ tools_config: { edilizia_tools: { create_appointment: { enabled: true } } } as never }));
    expect(puo).toEqual(["fissare appuntamenti"]);
    expect(nonPuo).toContain("cercare nel listino");
  });

  it("dice cosa manca per attivarlo", () => {
    expect(mancaPerAttivare(agente({ system_prompt: "ciao" }))).toEqual(["Istruzioni troppo brevi: scrivi come deve comportarsi", "Collegamento vocale mancante"]);
    expect(mancaPerAttivare(agente({ tipo: "whatsapp" }))).toEqual([]);
  });
});

it("le parole passate come variabile hanno la traduzione (il controllo comune vede solo t(\"…\"))", () => {
  const sorgente = readFileSync("src/lib/cosaPuoFareAgente.ts", "utf8");
  const agenti = [...sorgente.matchAll(/, "([a-zà-ù][^"_]+)"[\],)]/g)].map((m) => m[1]);
  const frasi = [
    ...Object.values(INIZIO_IN_FRASE).flatMap(([f, , vuoto]) => [f, vuoto]), ...Object.values(AZIONE_IN_FRASE),
    ...Object.values(SMS_EVENTO_IN_FRASE), ...Object.values(SMS_DESTINATARIO_IN_FRASE), ...agenti,
  ].filter((f): f is string => !!f);
  expect(frasi.length).toBeGreaterThan(100);
  expect(frasi.filter((f) => !(f in (en as Record<string, string>)))).toEqual([]);
});
