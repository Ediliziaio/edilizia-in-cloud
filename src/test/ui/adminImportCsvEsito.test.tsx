/**
 * Import CSV del superadmin: l'esito diceva «Import completato» anche quando non era stata scritta nessuna riga, e
 * contava come importate le aziende che esistevano già (25/12/2026).
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CsvImportPage from "@/pages/admin/CsvImportPage";
import { parseCsv, useRunCsvImport } from "@/hooks/superadmin/useCsvImport";

type Riga = { name: string; email: string };
type Risposta = { data: unknown; error: { message: string } | null };

const db = vi.hoisted(() => ({
  emailPresenti: [] as string[],
  erroreJob: null as string | null,
  erroreAziende: null as string | null,
  esitoJob: null as Record<string, unknown> | null,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

/** Come il database vero: ON CONFLICT (email) DO NOTHING … RETURNING email, quindi tornano solo le righe scritte. */
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      if (tabella === "companies") {
        return {
          upsert: (righe: Riga[]) => ({
            select: async (): Promise<Risposta> => {
              if (db.erroreAziende) return { data: null, error: { message: db.erroreAziende } };
              const scritte: Array<{ email: string }> = [];
              for (const { email } of righe) {
                if (db.emailPresenti.includes(email)) continue;
                db.emailPresenti.push(email);
                scritte.push({ email });
              }
              return { data: scritte, error: null };
            },
          }),
        };
      }
      return {
        insert: () => ({
          select: () => ({
            single: async (): Promise<Risposta> => (db.erroreJob ? { data: null, error: { message: db.erroreJob } } : { data: { id: "job-1" }, error: null }),
          }),
        }),
        update: (valori: Record<string, unknown>) => {
          db.esitoJob = valori;
          return { eq: async (): Promise<Risposta> => ({ data: null, error: null }) };
        },
      };
    },
  },
}));

const conQuery = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>
);

// jsdom non ce l'ha e la tendina lo chiama quando si apre
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => Object.assign(db, { emailPresenti: [], erroreJob: null, erroreAziende: null, esitoJob: null }));
afterEach(cleanup);

describe("conteggio delle righe importate", () => {
  const importa = async (csv: string) => {
    const { result } = renderHook(() => useRunCsvImport(), { wrapper: conQuery });
    let esito: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
    await act(async () => {
      esito = await result.current.mutateAsync({
        filename: "prova.csv", source: "Prova", notes: "", parsedData: parseCsv(csv),
        mapping: { ragione_sociale: "Nome", email: "Email" },
      });
    });
    return esito!;
  };

  it("le aziende già presenti non sono import riusciti, e il registro non dice «completed»", async () => {
    db.emailPresenti = ["a@esempio.test", "b@esempio.test"];
    const esito = await importa("Nome,Email\nAlfa,a@esempio.test\nBeta,b@esempio.test");
    expect(esito).toMatchObject({ importedRows: 0, failedRows: 2 });
    expect(esito.errors.map((e) => [e.row, e.value])).toEqual([[2, "a@esempio.test"], [3, "b@esempio.test"]]);
    expect(esito.errors[0].message).toMatch(/esiste già/);
    expect(db.esitoJob).toMatchObject({ status: "failed", imported_rows: 0, failed_rows: 2 });
  });

  it("ogni riga saltata ha il motivo e il numero di riga del file", async () => {
    db.emailPresenti = ["vecchia@esempio.test"];
    const esito = await importa(
      "Nome,Email\nSenza email,\nNuova,nuova@esempio.test\nVecchia,vecchia@esempio.test\nDoppia,nuova@esempio.test",
    );
    expect(esito).toMatchObject({ importedRows: 1, failedRows: 3 });
    expect(esito.errors.map((e) => e.row)).toEqual([2, 4, 5]);
    expect(esito.errors[0].message).toMatch(/manca l'email/);
    expect(db.esitoJob).toMatchObject({ status: "completed", imported_rows: 1 });
  });

  it("se la scrittura fallisce le righe segnate sono quelle del file", async () => {
    db.erroreAziende = "timeout";
    const esito = await importa("Nome,Email\nSbagliata,non-email\nAlfa,a@esempio.test");
    expect(esito.importedRows).toBe(0);
    expect(esito.errors.map((e) => [e.row, e.field])).toEqual([[2, "email"], [3, "batch"]]);
  });
});

describe("messaggio finale", () => {
  /** Fa il giro della pagina: sceglie le colonne con le frecce della tendina, come da tastiera. */
  const importaDallaPagina = async (csv: string) => {
    render(<CsvImportPage />, { wrapper: conQuery });
    const file = new File([csv], "prova.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => csv });
    await act(async () => { fireEvent.change(screen.getByLabelText("File CSV"), { target: { files: [file] } }); });
    fireEvent.change(screen.getByLabelText("Fonte *"), { target: { value: "Prova" } });
    fireEvent.click(screen.getByRole("button", { name: /Avanti/ }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Email" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Email" }));
    fireEvent.click(screen.getByRole("button", { name: /Avanti/ }));
    fireEvent.click(screen.getByRole("button", { name: /Importa/ }));
    // Mai un esito di passaggio mentre l'import è in corso
    expect(screen.getByText("Import in corso...")).toBeTruthy();
    expect(screen.queryByText("Nessuna riga importata")).toBeNull();
  };

  it("nessuna riga scritta: lo dice, e non dice «completato»", async () => {
    db.emailPresenti = ["a@esempio.test"];
    await importaDallaPagina("Nome,Email\nAlfa,a@esempio.test");
    expect(await screen.findByText("Nessuna riga importata")).toBeTruthy();
    expect(screen.getByText(/1 riga saltata: il motivo è nel dettaglio/)).toBeTruthy();
    expect(screen.getByText(/esiste già un'azienda/)).toBeTruthy();
    expect(screen.queryByText("Import completato")).toBeNull();
  });

  it("import fermato prima di partire: «non riuscito» col motivo", async () => {
    db.erroreJob = "permesso negato";
    await importaDallaPagina("Nome,Email\nAlfa,a@esempio.test");
    expect(await screen.findByText("Import non riuscito")).toBeTruthy();
    expect(screen.getByText(/permesso negato/)).toBeTruthy();
    expect(screen.queryByText("Import completato")).toBeNull();
  });

  it("almeno una riga scritta: «completato» coi numeri veri", async () => {
    db.emailPresenti = ["a@esempio.test"];
    await importaDallaPagina("Nome,Email\nAlfa,a@esempio.test\nBeta,b@esempio.test");
    expect(await screen.findByText("Import completato")).toBeTruthy();
    expect(screen.getByText("1 riga importata, 1 saltata")).toBeTruthy();
  });
});
