import { describe, expect, it } from "vitest";
import {
  Actor,
  Command,
  Stage,
  applyCommand,
  demoAccess,
  gross,
  quoteTotals,
  siteCosts,
  siteProgress,
  stageProgress,
  visibleWorkspace,
} from "../../mobile-v1/model";
import { createSeed } from "../../mobile-v1/seed";
import { quoteDocument } from "../../mobile-v1/documents";

const owner: Actor = {
  role: "Titolare",
  name: "Andrea",
  access: demoAccess("Titolare"),
};
const base = () => ({ operationId: crypto.randomUUID(), expectedRevision: 1 });
describe("Mobile V1 · dominio e integrità della preview", () => {
  it("rifiuta di riusare la ricevuta di un invio con un contenuto diverso", () => {
    const d = createSeed();
    const command: Command = {
      ...base(),
      type: "progress",
      id: "c21",
      value: 2,
      mode: "increment",
      reason: "",
      version: 1,
    };
    const saved = applyCommand(d, command, owner);
    expect(() => applyCommand(saved, { ...command, value: 3 }, owner)).toThrow(
      /dati diversi/,
    );
    expect(
      applyCommand(
        saved,
        { ...command, expectedRevision: saved.revision },
        owner,
      ).stages.find((s) => s.id === "c21")?.done,
    ).toBe(86);
  });
  it("esclude i dati finanziari e gli altri cantieri dalla vista operaio", () => {
    const d = visibleWorkspace(createSeed(), {
      role: "Operaio",
      name: "Paolo",
      access: demoAccess("Operaio"),
      siteIds: ["caviglia"],
    });
    expect(d.sites.map((s) => s.id)).toEqual(["caviglia"]);
    expect(d.accounts).toEqual([]);
    expect(d.invoices).toEqual([]);
    expect(d.costs).toEqual([]);
    expect(d.quotes).toEqual([]);
    expect(d.stages.every((s) => s.siteId === "caviglia")).toBe(true);
  });
  it("rifiuta scritture finanziarie e cantieri non assegnati", () => {
    const d = createSeed(),
      actor: Actor = {
        role: "Operaio",
        name: "Paolo",
        access: demoAccess("Operaio"),
        siteIds: ["caviglia"],
      };
    expect(() =>
      applyCommand(d, { ...base(), type: "cost", value: d.costs[0] }, actor),
    ).toThrow(/permesso/);
    expect(() =>
      applyCommand(
        d,
        {
          ...base(),
          type: "progress",
          id: "p11",
          value: 1,
          mode: "increment",
          reason: "",
          version: 1,
        },
        actor,
      ),
    ).toThrow(/Cantiere/);
  });
  it("crea, riapre e aggiorna fasi e sottofasi preservandone il contesto", () => {
    let d = createSeed();
    const stage: Stage = {
      ...d.stages[0],
      id: "new",
      name: "Fase extra",
      done: 0,
      percent: 0,
      origin: "Extra",
      version: 0,
    };
    d = applyCommand(d, { ...base(), type: "stage", value: stage }, owner);
    const sub = {
      ...stage,
      id: "sub",
      parentId: "new",
      planned: 10,
      unit: "pz",
      name: "Sottofase",
      version: 0,
    };
    d = applyCommand(
      d,
      { ...base(), expectedRevision: d.revision, type: "stage", value: sub },
      owner,
    );
    d = applyCommand(
      d,
      {
        ...base(),
        expectedRevision: d.revision,
        type: "stage",
        value: {
          ...d.stages.find((s) => s.id === "sub")!,
          name: "Sottofase aggiornata",
        },
      },
      owner,
    );
    expect(d.stages.find((s) => s.id === "sub")).toMatchObject({
      name: "Sottofase aggiornata",
      parentId: "new",
      origin: "Extra",
      version: 2,
    });
  });
  it("pesa quantità con unità differenti senza sommarle e riusa le regole delle sottofasi", () => {
    const d = createSeed();
    expect(stageProgress(d.stages.find((s) => s.id === "c2")!, d.stages)).toBe(
      62,
    );
    expect(siteProgress("caviglia", d.stages)).toBe(77);
    expect(siteProgress("inesistente", d.stages)).toBeNull();
    const all = d.stages.map((s) =>
      s.id === "c21" ? { ...s, done: 119.99 } : s,
    );
    expect(stageProgress(all.find((s) => s.id === "c21")!, all)).toBeLessThan(
      100,
    );
  });
  it("applica un incremento una sola volta anche dopo un retry con revisione vecchia", () => {
    const d = createSeed(),
      command: Command = {
        ...base(),
        type: "progress",
        id: "c21",
        value: 6,
        mode: "increment",
        reason: "",
        version: 1,
      };
    const result = applyCommand(d, command, owner),
      again = applyCommand(result, command, owner);
    expect(again.stages.find((s) => s.id === "c21")!.done).toBe(90);
    expect(again.revision).toBe(2);
    expect(
      again.entries.filter((e) => e.id.startsWith(command.operationId)),
    ).toHaveLength(1);
  });
  it("corregge il cumulativo con motivo e conserva il valore prima/dopo nello storico", () => {
    const d = createSeed();
    expect(() =>
      applyCommand(
        d,
        {
          ...base(),
          type: "progress",
          id: "c21",
          value: 80,
          mode: "total",
          reason: "",
          version: 1,
        },
        owner,
      ),
    ).toThrow(/Motivo/);
    const r = applyCommand(
      d,
      {
        ...base(),
        type: "progress",
        id: "c21",
        value: 80,
        mode: "total",
        reason: "Misura verificata",
        version: 1,
      },
      owner,
    );
    expect(r.stages.find((s) => s.id === "c21")!.done).toBe(80);
    expect(r.entries[0].detail).toContain("84 → 80");
    expect(r.entries[0].detail).toContain("Misura verificata");
  });
  it("rifiuta totali oltre contratto, blocchi, fasi derivate e revisioni concorrenti", () => {
    const d = createSeed();
    const cmd = {
      ...base(),
      type: "progress" as const,
      id: "c21",
      value: 130,
      mode: "total" as const,
      reason: "",
      version: 1,
    };
    expect(() => applyCommand(d, cmd, owner)).toThrow(/Quantità/);
    expect(() =>
      applyCommand(d, { ...cmd, id: "b12", value: 1 }, owner),
    ).toThrow(/bloccata/);
    expect(() =>
      applyCommand(d, { ...cmd, id: "c2", value: 10 }, owner),
    ).toThrow(/sottofasi/);
    expect(() =>
      applyCommand(d, { ...cmd, value: 1, expectedRevision: 0 }, owner),
    ).toThrow(/cambiati/);
  });
  it("registra rapportino, foto e ore uomo con un unico incremento atomico", () => {
    const d = createSeed(),
      report = {
        ...d.reports[0],
        id: "report-photo",
        quantity: 5,
        people: 2,
        hours: 6,
        photos: [{ name: "posa.jpg", url: "data:image/jpeg;base64,AA==" }],
        version: 0,
      };
    const command: Command = { ...base(), type: "report", value: report },
      r = applyCommand(d, command, owner);
    expect(r.stages.find((s) => s.id === "c21")!.done).toBe(89);
    expect(r.reports.at(-1)!.photos).toHaveLength(1);
    expect(r.entries[0].detail).toContain("12 ore uomo");
    expect(
      applyCommand(r, command, owner).reports.filter(
        (r) => r.id === "report-photo",
      ),
    ).toHaveLength(1);
  });
  it("un rapportino non valido non lascia una quantità o un diario parziali", () => {
    const d = createSeed(),
      copy = structuredClone(d);
    expect(() =>
      applyCommand(
        d,
        {
          ...base(),
          type: "report",
          value: { ...d.reports[0], id: "bad", quantity: 200 },
        },
        owner,
      ),
    ).toThrow();
    expect(d).toEqual(copy);
  });
  it("fattura e costo collegato valgono una volta sola", () => {
    const d = createSeed();
    expect(siteCosts("brera", d)).toBe(20655.74);
    const r = applyCommand(
      d,
      {
        ...base(),
        type: "invoice",
        value: { ...d.invoices[2], costId: "cost1" },
      },
      owner,
    );
    expect(siteCosts("brera", r)).toBe(10327.87);
    expect(() =>
      applyCommand(
        r,
        {
          ...base(),
          expectedRevision: r.revision,
          type: "cost",
          value: { ...r.costs[0], net: 1 },
        },
        owner,
      ),
    ).toThrow(/collegato/);
  });
  it("verifica il totale di una fattura ripartita e la compatibilità del costo", () => {
    const d = createSeed(),
      invoice = d.invoices[2];
    expect(() =>
      applyCommand(
        d,
        {
          ...base(),
          type: "invoice",
          value: { ...invoice, allocations: [{ siteId: "brera", net: 1 }] },
        },
        owner,
      ),
    ).toThrow(/ripartizioni/);
    expect(() =>
      applyCommand(
        d,
        { ...base(), type: "invoice", value: { ...invoice, costId: "cost2" } },
        owner,
      ),
    ).toThrow(/coincidere/);
    const r = applyCommand(
      d,
      {
        ...base(),
        type: "invoice",
        value: {
          ...invoice,
          allocations: [
            { siteId: "brera", net: 5000 },
            { siteId: "caviglia", net: 5327.87 },
          ],
        },
      },
      owner,
    );
    expect(r.invoices[2].allocations).toHaveLength(2);
  });
  it("salva e modifica opportunità e preventivo con totali arrotondati per riga", () => {
    let d = createSeed();
    d = applyCommand(
      d,
      {
        ...base(),
        type: "opportunity",
        value: {
          ...d.opportunities[0],
          status: "Offerta",
          next: "Inviare offerta",
        },
      },
      owner,
    );
    expect(d.opportunities[0].status).toBe("Offerta");
    const q = {
      ...d.quotes[0],
      lines: [
        { id: "a", description: "Posa", quantity: 3, unit: "m²", price: 10.01 },
      ],
      discount: 10,
      vat: 22,
    };
    expect(quoteTotals(q)).toEqual({
      subtotal: 30.03,
      net: 27.03,
      tax: 5.95,
      total: 32.98,
    });
    d = applyCommand(
      d,
      { ...base(), expectedRevision: d.revision, type: "quote", value: q },
      owner,
    );
    expect(d.quotes[0].version).toBe(2);
    expect(gross(100, 22)).toBe(122);
  });
  it("genera un PDF reale dal preventivo salvato", async () => {
    const d = createSeed();
    const blob = await quoteDocument(d.quotes[0], d);
    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBeGreaterThan(1000);
  });
});
