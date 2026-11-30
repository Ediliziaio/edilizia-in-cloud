import { beforeEach, describe, expect, it, vi } from "vitest";
import { savePipelineTransition } from "@/lib/api/pipelineTransitions";
import {
  planPipelineTransition,
  type PipelineDocument,
} from "@/lib/orders/pipelineTransitions";
const state = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
  filters: [] as unknown[][],
  readError: false,
  writeError: false,
  responses: 1,
  deliveries: 0,
  lines: [] as Array<{id: string; quantita: number | null; unita_misura: string | null}>,
  deliveryRows: null as Array<{id: string; tipo: string; quantita: number; unita_misura: string; destinazione: string}> | null,
  quantityReadError: false,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      let updating = false;
      let from = 0, to = Number.POSITIVE_INFINITY;
      const query = {
        select: () => query,
        limit: () => query,
        order: () => query,
        range: (start: number, end: number) => {
          from = start; to = end; state.filters.push(["range", table, start, end]); return query;
        },
        eq: (...args: unknown[]) => {
          state.filters.push(args);
          return query;
        },
        is: (...args: unknown[]) => {
          state.filters.push(args);
          return query;
        },
        or: (...args: unknown[]) => {
          state.filters.push(args);
          return query;
        },
        update: (patch: Record<string, unknown>) => {
          updating = true;
          state.updates.push(patch);
          return query;
        },
        single: async () => ({
          data: updating ? (state.writeError ? null : { id: "1" }) : state.row,
          error: (updating ? state.writeError : state.readError)
            ? { message: "denied" }
            : null,
        }),
        then: (resolve: (value: unknown) => void) =>
          resolve({
            data:
              table === "supplier_rfq_suppliers"
                ? Array.from({ length: state.responses }, () => ({ id: "s" }))
                : table === "ddt_consegne"
                  ? (state.deliveryRows ?? Array.from({ length: state.deliveries }, (_, i) => ({
                      id: `consegna-${i}`, tipo: "ingresso", quantita: 1, unita_misura: "pz", destinazione: "magazzino",
                    }))).slice(from, to + 1)
                  : table === "ddt_righe" ? state.lines.slice(from, to + 1)
                  : [],
            error: state.quantityReadError && ["ddt_righe", "ddt_consegne"].includes(table) ? {message: "quantity unavailable"} : null,
          }),
      };
      return query;
    },
  },
}));
vi.mock("@/lib/api/surveys", () => ({ logActivity: vi.fn() }));
const doc: PipelineDocument = {
  id: "1",
  label: "SOP-1",
  status: "draft",
  stage: "da_pianificare",
  href: "/detail",
};
beforeEach(() => {
  state.row = {
    id: "1",
    status: "draft",
    updated_at: "2026-10-26",
    client_signature_url: null,
    estimate_id: null,
    order_id: null,
  };
  state.updates = [];
  state.filters = [];
  state.readError = false;
  state.writeError = false;
  state.responses = 1;
  state.deliveries = 0;
  state.lines = []; state.deliveryRows = null; state.quantityReadError = false;
});
describe("Salvataggio pipeline", () => {
  it("salva con perimetro aziendale, confronto stato e timestamp, e aggiorna le date del rilievo", async () => {
    await savePipelineTransition(
      planPipelineTransition("survey", doc, "in_corso")!,
      "co",
      "user",
    );
    expect(state.updates[0]).toMatchObject({ status: "in_progress" });
    expect(state.updates[0].started_at).toBeTruthy();
    expect(state.filters).toContainEqual(["company_id", "co"]);
    expect(state.filters).toContainEqual(["status", "draft"]);
    expect(state.filters).toContainEqual(["updated_at", "2026-10-26"]);
    expect(state.filters).toContainEqual(["client_signature_url", null]);
  });
  it("non scrive quando lo stato è cambiato, una firma è arrivata o RLS non restituisce la riga", async () => {
    for (const extra of [
      { status: "signed" },
      { client_signature_url: "firma.png" },
    ]) {
      state.row = { ...state.row, ...extra };
      await expect(
        savePipelineTransition(
          planPipelineTransition("survey", doc, "in_corso")!,
          "co",
          "user",
        ),
      ).rejects.toThrow();
    }
    state.readError = true;
    await expect(
      savePipelineTransition(
        planPipelineTransition("survey", doc, "in_corso")!,
        "co",
        "user",
      ),
    ).rejects.toThrow();
    expect(state.updates).toHaveLength(0);
  });
  it("se l’update non restituisce la riga segnala errore, mai successo fittizio", async () => {
    state.writeError = true;
    await expect(
      savePipelineTransition(
        planPipelineTransition("survey", doc, "completato")!,
        "co",
        "user",
      ),
    ).rejects.toThrow("Spostamento non salvato");
  });
  it("ricontrolla le risposte prima di portare un’offerta in valutazione", async () => {
    state.row = { id: "1", status: "inviata" };
    state.responses = 0;
    const plan = planPipelineTransition(
      "rfq",
      { ...doc, status: "inviata", stage: "inviata", responses: 1 },
      "in_valutazione",
    )!;
    await expect(savePipelineTransition(plan, "co", "user")).rejects.toThrow();
    expect(state.updates).toHaveLength(0);
  });
  it("verifica senza caricare merce e salva autore e data", async () => {
    state.row = {
      id: "1",
      stato: "ricevuto",
      has_damages: false,
      quantita_ricevuta: 2,
    };
    const plan = planPipelineTransition(
      "ddt",
      { ...doc, status: "ricevuto", stage: "ricevuto", quantity: 2 },
      "verificato",
    )!;
    await savePipelineTransition(plan, "co", "user");
    expect(state.updates[0]).toMatchObject({
      stato: "verificato",
      verified_by: "user",
    });
    expect(state.updates[0]).not.toHaveProperty("quantita_ricevuta");
    expect(state.filters).toContainEqual(["quantita_ricevuta", 2]);
  });
});

it.each([0, 1])(
  "il nuovo flusso verifica le consegne effettive (%i) senza fidarsi della testata 308",
  async (delivered) => {
    state.row = {
      id: "1",
      stato: "ricevuto",
      ricezione_esplicita: true,
      quantita_ricevuta: 308,
      has_damages: false,
    };
    state.deliveries = delivered;
    const plan = planPipelineTransition(
      "ddt",
      { ...doc, status: "ricevuto", stage: "ricevuto", quantity: 1 },
      "verificato",
    )!;
    if (!delivered) {
      await expect(savePipelineTransition(plan, "co", "user")).rejects.toThrow(
        "controllo nel dettaglio",
      );
      expect(state.updates).toHaveLength(0);
    } else {
      await savePipelineTransition(plan, "co", "user");
      expect(state.updates[0]).toMatchObject({ stato: "verificato" });
      expect(state.updates[0]).not.toHaveProperty("quantita_ricevuta");
    }
    expect(state.filters).toContainEqual(["ddt_id", "1"]);
    expect(state.filters).toContainEqual(["company_id", "co"]);
  },
);

describe("Quantità per unità nella verifica pipeline", () => {
  const piano = () => planPipelineTransition("ddt", {...doc, status: "ricevuto", stage: "ricevuto", quantity: 1}, "verificato")!;
  const ricevuto = (scalar: number | null = 0) => {state.row = {id: "1", stato: "ricevuto", quantita_ricevuta: scalar, has_damages: false};};
  it("riconosce righe miste positive anche con totale legacy zero, senza sommarle o modificarle", async () => {
    ricevuto(); state.lines = [{id: "kg", quantita: 8, unita_misura: "kg"}, {id: "pz", quantita: 3, unita_misura: "pz"}];
    await savePipelineTransition(piano(), "co", "user");
    expect(state.updates).toHaveLength(1); expect(state.updates[0]).toMatchObject({stato: "verificato"});
    expect(state.updates[0]).not.toHaveProperty("quantita_ricevuta");
    expect(state.filters).toContainEqual(["ddt_ricezione_id", "1"]);
    expect(state.filters).toContainEqual(["quantita_ricevuta", 0]);
  });
  it("le righe prive di quantità ricevute prevalgono su una vecchia somma di testata", async () => {
    ricevuto(308); state.lines = [{id: "zero", quantita: 0, unita_misura: "kg"}, {id: "nonletta", quantita: null, unita_misura: "pz"}];
    await expect(savePipelineTransition(piano(), "co", "user")).rejects.toThrow("controllo nel dettaglio"); expect(state.updates).toHaveLength(0);
  });
  it("un ingresso interamente reso e un servizio non costituiscono merce ancora ricevuta", async () => {
    ricevuto(308); state.row.ricezione_esplicita = true;
    state.deliveryRows = [{id: "i", tipo: "ingresso", quantita: 5, unita_misura: "kg", destinazione: "magazzino"}, {id: "r", tipo: "reso", quantita: 5, unita_misura: "kg", destinazione: "magazzino"}, {id: "s", tipo: "servizio", quantita: 2, unita_misura: "ore", destinazione: "cantiere"}];
    await expect(savePipelineTransition(piano(), "co", "user")).rejects.toThrow("controllo nel dettaglio"); expect(state.updates).toHaveLength(0);
    state.deliveryRows[1].unita_misura = "pz";
    await savePipelineTransition(piano(), "co", "user"); expect(state.updates).toHaveLength(1);
  });
  it("legge anche le righe oltre la prima pagina REST e gestisce la testata null", async () => {
    ricevuto(null); state.lines = Array.from({length: 250}, (_, i) => ({id: `z-${i}`, quantita: 0, unita_misura: "kg"}));
    state.lines.push({id: "ultima", quantita: 1, unita_misura: "pz"});
    await savePipelineTransition(piano(), "co", "user"); expect(state.updates).toHaveLength(1);
    expect(state.filters).toContainEqual(["range", "ddt_righe", 250, 499]);
    expect(state.filters).toContainEqual(["quantita_ricevuta", null]);
  });
  it("non ripiega sul totale della testata quando la rilettura delle quantità fallisce", async () => {
    ricevuto(308); state.quantityReadError = true;
    await expect(savePipelineTransition(piano(), "co", "user")).rejects.toThrow(); expect(state.updates).toHaveLength(0);
  });
});
