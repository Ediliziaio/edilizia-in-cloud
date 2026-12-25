/** Un'automazione che cambia lo stato di un'attività ne scrive anche la data di chiusura. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCommercialScopedDatabase } from "../../../supabase/functions/_shared/commercialScopedDatabase";
import { chiusuraAttivita } from "../../../supabase/functions/_shared/chiusuraAttivita";

function db(righe: Record<string, unknown>, guasta?: string) {
  const letture: { tabella: string; filtri: Record<string, unknown> }[] = [];
  return { letture, from: (tabella: string) => {
    const lettura = { tabella, filtri: {} as Record<string, unknown> }; letture.push(lettura);
    const catena = {
      select: () => catena,
      eq: (campo: string, valore: unknown) => { lettura.filtri[campo] = valore; return catena; },
      maybeSingle: async () => (tabella === guasta ? { data: null as unknown, error: { message: "giù" } } : { data: righe[tabella] ?? null, error: null as unknown }),
    };
    return catena;
  } };
}

describe("data di chiusura scritta dal motore", () => {
  it("«completata» mette adesso, uno stato aperto la toglie", async () => {
    const prima = Date.now();
    const { completed_at } = await chiusuraAttivita(db({}), "az", "t1", "completata");
    expect(Date.parse(completed_at!)).toBeGreaterThanOrEqual(prima);
    expect(await chiusuraAttivita(db({ tasks: { completed_at: "2026-12-01T08:00:00Z" } }), "az", "t1", "in_corso")).toEqual({ completed_at: null });
  });
  it("vale anche per uno stato dell'azienda che significa «fatta», letto solo in quell'azienda", async () => {
    const finto = db({ company_task_statuses: { stage: "done" } });
    expect((await chiusuraAttivita(finto, "az", "t1", "custom_archiviata")).completed_at).toBeTruthy();
    expect(finto.letture.map((l) => l.filtri)).toEqual([{ company_id: "az", value: "custom_archiviata" }, { id: "t1", company_id: "az" }]);
  });
  it("se era già chiusa tiene la sua data", async () => {
    expect(await chiusuraAttivita(db({ tasks: { completed_at: "2026-12-01T08:00:00Z" } }), "az", "t1", "completata")).toEqual({ completed_at: "2026-12-01T08:00:00Z" });
  });
  it("una lettura fallita si dice, non diventa «aperta»", async () => {
    expect((await chiusuraAttivita(db({}, "company_task_statuses"), "az", "t1", "custom_x")).errore).toContain("giù");
    expect((await chiusuraAttivita(db({}, "tasks"), "az", "t1", "completata")).errore).toContain("giù");
  });
  it("funziona anche nelle aziende col perimetro commerciale, dove le attività passano dalla coda", async () => {
    const chieste: any[] = [];
    const nativo = { ...db({ company_task_statuses: { stage: "done" } }), rpc: async (nome: string, dati: any) => {
      if (nome === "commercial_automation_database_mode") return { data: { restricted: true, tables: ["tasks"], flow_id: "f", scope: null as unknown }, error: null as unknown };
      chieste.push([nome, dati.p_table, dati.p_operation]);
      return { data: { data: { completed_at: "2026-12-01T08:00:00Z" }, error: null as unknown }, error: null as unknown };
    } };
    const chiuso = await createCommercialScopedDatabase(nativo as any, { companyId: "az", queueId: "q" });
    expect(await chiusuraAttivita(chiuso, "az", "t1", "custom_archiviata")).toEqual({ completed_at: "2026-12-01T08:00:00Z" });
    expect(chieste).toEqual([["commercial_automation_database", "tasks", "select"]]);
  });
  it("il motore la scrive insieme allo stato", () => {
    const motore = readFileSync("supabase/functions/process-automation/index.ts", "utf8");
    const passo = motore.slice(motore.indexOf('case "update_task": {'), motore.indexOf('case "internal_notification": {'));
    expect(passo).toContain("await chiusuraAttivita(supabase, companyId, taskId, String(ncfg.task_status))");
    expect(passo).toContain("updateData.completed_at = chiusura.completed_at;");
  });
});
