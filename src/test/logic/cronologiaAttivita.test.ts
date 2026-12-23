import { describe, expect, it } from "vitest";
import { cambiRegistro, fraseBreve, fraseRegistro, vociCronologia, type Passaggio, type RigaRegistro } from "@/lib/attivita/cronologia";
import type { Action } from "@/lib/attivita/collaboration";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";

const t = (testo: string, valori?: Record<string, string | number>) => testo.replace(/\{(\w+)\}/g, (_, k) => String(valori?.[k] ?? ""));
const nome = (id: string) => ({ anna: "Anna Bianchi", luca: "Luca Sala" })[id] ?? "Utente";
const riga = (r: Partial<RigaRegistro>): RigaRegistro => ({ id: "1", created_at: "2026-12-22T10:00:00Z", actor_name: "Anna Bianchi", event_type: "task_updated", ...r });
const azione = (a: Partial<Action>): Action => ({ id: "a", actor: "anna", recipient: "luca", task_id: "t", kind: "delegate", created_at: "2026-12-22T09:00:00Z", ...a });
const passaggio = (p: Partial<Passaggio>): Passaggio => ({
  id: 1, actor: "anna", assigned_to: "luca", previous_status: "da_fare", next_status: "in_corso", previous_project: null, next_project: null, created_at: "2026-12-22T10:00:00.100Z", ...p,
});

describe("Cronologia dell'attività", () => {
  it("mette incarichi e modifiche in un elenco solo, dal più recente", () => {
    const voci = vociCronologia({
      azioni: [azione({ subject: "Controlla pavimento" }), azione({ id: "letto", kind: "read" })],
      registro: [riga({ changes: { due_date: "2026-12-24" }, prima_id: "t", prima_due_date: "2026-12-04T00:00:00+00:00" })],
      nascita: { quando: "2026-12-20T08:00:00Z", chi: "luca" }, nome, t,
    });
    expect(voci.map(v => `${v.chi} ${v.frase}`)).toEqual([
      "Anna Bianchi ha modificato scadenza",
      "Anna Bianchi ha affidato a Luca Sala",
      "Luca Sala ha creato l'attività",
    ]);
    expect(voci[0].cambi).toEqual([{ campo: "due_date", prima: "2026-12-04", dopo: "2026-12-24" }]);
    expect(voci[1].testo).toBe("Controlla pavimento");
  });
  it("non ripete il passaggio di stato che il registro racconta già", () => {
    const registro = [riga({ event_type: "task_status_changed", changes: { status: "in_corso" }, prima_id: "t", prima_status: "da_fare" })];
    expect(vociCronologia({ azioni: [], registro, passaggi: [passaggio({})], nome, t })).toHaveLength(1);
    // Un minuto dopo è un'altra cosa, avvenuta da un'altra parte.
    const voci = vociCronologia({ azioni: [], registro, passaggi: [passaggio({ created_at: "2026-12-22T10:01:00Z", previous_status: "in_corso", next_status: "completata" })], nome, t });
    expect(voci).toHaveLength(2);
    expect(voci[0]).toMatchObject({ frase: "ha cambiato stato", cambi: [{ campo: "status", prima: "in_corso", dopo: "completata" }] });
  });
  it("il cambio di persona sparisce solo se il registro parla della persona", () => {
    const solo = passaggio({ previous_status: "da_fare", next_status: "da_fare" });
    const con = (changes: Record<string, unknown>) => vociCronologia({ azioni: [], registro: [riga({ changes })], passaggi: [solo], nome, t });
    expect(con({ assigned_to: "luca" })).toHaveLength(1);
    expect(con({ title: "Nuovo" }).map(v => v.frase)).toContain("ha affidato a Luca Sala");
    expect(vociCronologia({ azioni: [], passaggi: [{ ...solo, assigned_to: null }], nome, t })[0].frase).toBe("ha tolto l’assegnatario");
  });
  it("la stessa modifica ripetuta di seguito è una riga sola", () => {
    const commento = (id: string, created_at: string) => riga({ id, created_at, event_type: "task_comment_added" });
    const voci = vociCronologia({ azioni: [], registro: [commento("1", "2026-12-22T10:00:00Z"), commento("2", "2026-12-22T10:05:00Z"), commento("3", "2026-12-22T10:09:00Z")], nome, t });
    expect(voci).toHaveLength(1);
    expect(voci[0].volte).toBe(3);
  });
  it("un commento diventato incarico è una riga sola", () => {
    const commento = riga({ event_type: "task_comment_added", details: { preview: "Porta la scheda colori urgente" }, created_at: "2026-12-22T09:00:00.400Z" });
    const righe = (a: Partial<Action>) => vociCronologia({ azioni: [azione({ subject: "Porta la scheda colori", ...a })], registro: [commento], nome, t });
    expect(righe({ reference_id: "c1" }).map(v => v.frase)).toEqual(["ha affidato a Luca Sala"]);
    expect(righe({})).toHaveLength(2);
    expect(righe({ reference_id: "c1", created_at: "2026-12-22T08:00:00Z" })).toHaveLength(2);
  });
  it("l'inizio si aggiunge solo se manca", () => {
    const nascita = { quando: "2026-12-20T08:00:00Z", chi: "anna" };
    expect(vociCronologia({ azioni: [], registro: [riga({ event_type: "task_created" })], nascita, nome, t })).toHaveLength(1);
    expect(vociCronologia({ azioni: [], nascita, nome, t })[0].frase).toBe("ha creato l'attività");
  });
  it("senza la fotografia di prima non inventa il «prima»", () => {
    expect(cambiRegistro(riga({ changes: { status: "in_corso" } }))).toEqual([]);
    expect(cambiRegistro(riga({ prima_id: "t", prima_due_date: "2026-12-24T00:00:00", changes: { due_date: "2026-12-24", updated_at: "x" } }))).toEqual([]);
  });
  it("dice cosa è cambiato con parole normali", () => {
    expect(fraseRegistro(riga({ changes: { internal_project_id: "x", updated_at: "y" } }), t)).toBe("ha modificato progetto");
    expect(fraseRegistro(riga({ changes: { title: 1, notes: 1, status: 1, priority: 1, due_date: 1, category: 1 } }), t)).toBe("ha modificato titolo, note, stato, priorità +2");
    expect(fraseRegistro(riga({ description: "ha annullato la modifica: scadenza", changes: { due_date: "2026-12-24" } }), t)).toBe("ha annullato la modifica: scadenza");
    expect(fraseRegistro(riga({ event_type: "altro", description: "ha chiuso l'attivita" }), t)).toBe("ha chiuso l'attività");
    const stato = riga({ event_type: "task_status_changed", prima_id: "t", prima_status: "da_fare", changes: { status: "in_corso" } });
    expect(fraseBreve(stato, DEFAULT_TASK_STATUS_DEFINITIONS, t)).toBe("ha cambiato stato: Da fare → In corso");
  });
});
