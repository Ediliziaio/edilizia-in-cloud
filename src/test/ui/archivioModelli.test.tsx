import { it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Archivio from "@/components/quotes/ArchivioModelli";
import Consuntivi from "@/components/quotes/ConsuntiviModello";
import { base, modelli } from "@/lib/preventivi/modelliLavoro";
const db = vi.hoisted(() => ({
  insert: vi.fn(),
  single: vi.fn(),
  range: vi.fn(),
  eq: vi.fn(),
  storico: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() {
        return this;
      },
      eq(k: string, v: string) {
        db.eq(k, v);
        return this;
      },
      order() {
        return this;
      },
      range: () => ({ abortSignal: db.range }),
      single: db.single,
      insert: db.insert,
    }),
    rpc: (_nome: string, args: unknown) => ({
      abortSignal: () => db.storico(args),
    }),
  },
}));
it("salva solo righe e misure sulla versione successiva e ripristina una versione precedente", async () => {
  const modello = { ...modelli[0], misure: base };
  const apri = vi.fn();
  db.range.mockResolvedValue({
    data: [{ nome: "Casa", versione: 1, created_at: "2026-10-01" }],
  });
  db.insert.mockResolvedValue({ error: null as null });
  db.single.mockResolvedValue({ data: { contenuto: modello } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Archivio company="A" modello={modello} apri={apri} />
    </QueryClientProvider>,
  );
  const vecchia = await screen.findByText(/Apri Casa/);
  fireEvent.change(screen.getByLabelText("Nome del modello aziendale"), {
    target: { value: " CASA " },
  });
  fireEvent.click(screen.getByText("Salva versione 2"));
  await waitFor(() =>
    expect(db.insert).toHaveBeenCalledWith({
      company_id: "A",
      nome: "Casa",
      versione: 2,
      contenuto: { righe: modello.righe, misure: base },
    }),
  );
  await waitFor(() => expect(db.range).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(vecchia.matches(":disabled")).toBe(false));
  fireEvent.click(vecchia);
  await waitFor(() =>
    expect(apri).toHaveBeenCalledWith({ ...modello, nome: "Casa · v1" }),
  );
  expect(db.eq).toHaveBeenCalledWith("company_id", "A");
  expect(db.eq).toHaveBeenCalledWith("versione", 1);
});
it("propone ore e costo da tre commesse distinte solo dopo conferma", async () => {
  const r = { ...modelli[0].righe[0], regola: "manuale" as const, q: 1 };
  db.storico.mockResolvedValue({
    data: Array.from({ length: 3 }, () => ({
      id: crypto.randomUUID(),
      commessaId: crypto.randomUUID(),
      numero: "QA",
      codice: null as null,
      descrizione: r.nome,
      tipoLavoro: null as null,
      unita: r.um,
      quantita: 1,
      completataIl: new Date(Date.now() - 86400000).toISOString(),
      stessoCodice: false,
      ore: 8,
      kmAndata: null as null,
      kmRimborsati: null as null,
      tariffaKm: null as null,
      vendutoUnitario: 304,
      costi: {
        acquisti: 0,
        operai: 176,
        ditte: 0,
        mezzi: 0,
        altri: 0,
        trasporti: 0,
      },
    })),
  });
  const applica = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Consuntivi company="A" righe={[r]} misure={base} applica={applica} />
    </QueryClientProvider>,
  );
  const usa = await screen.findByText("Usa costi storici in anteprima");
  expect(db.storico).toHaveBeenCalledWith(
    expect.objectContaining({ p_azienda: "A" }),
  );
  expect(applica).not.toHaveBeenCalled();
  fireEvent.click(usa);
  expect(applica.mock.calls[0][0][0]).toMatchObject({
    costo: 176,
    fonte: "Storico aziendale",
  });
});
