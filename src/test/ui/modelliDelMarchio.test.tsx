import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const s = vi.hoisted(() => ({
  aggiornamenti: [] as Array<{ tabella: string; valori: Record<string, unknown> }>, rifiutate: new Set<string>(),
  successo: vi.fn(), errore: vi.fn(),
}));
const righe: Record<string, Array<Record<string, unknown>>> = {
  bgn_template_pdf: [{ id: "b", color_primary: "#1F4E5F", color_secondary: "#F97316", pdf_cover_bg_color: null }],
  tet_template_pdf: [{ id: "t", color_primary: "#7F1D1D", color_secondary: "#F97316", pdf_cover_bg_color: null }],
  pav_template_pdf: [{ id: "p", color_primary: "#1E3A5F", color_secondary: "#F97316", pdf_cover_bg_color: null }],
};
vi.mock("sonner", () => ({ toast: { success: s.successo, error: s.errore } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  let valori: Record<string, unknown> | null = null;
  const q: Record<string, unknown> = {
    then: (ok: (r: unknown) => unknown) => {
      if (!valori) return Promise.resolve({ data: righe[tabella] ?? [], error: null }).then(ok);
      if (s.rifiutate.has(tabella)) return Promise.resolve({ data: [], error: null }).then(ok);
      s.aggiornamenti.push({ tabella, valori });
      return Promise.resolve({ data: [{ id: "x" }], error: null }).then(ok);
    },
    update: (v: Record<string, unknown>) => { valori = v; return q; },
  };
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  return q;
} } }));
import { ModelliDelMarchio } from "@/components/settings/ModelliDelMarchio";

const apri = (salvati = true) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ModelliDelMarchio azienda="a" primario="#166534" secondario="" salvati={salvati} puoModificare />
  </QueryClientProvider>,
);
beforeEach(() => { s.aggiornamenti.length = 0; s.rifiutate.clear(); s.successo.mockClear(); s.errore.mockClear(); });
afterEach(cleanup);

it("elenca solo i modelli con un colore loro e scrive solo dopo la conferma", async () => {
  apri();
  expect(await screen.findByText("Con un colore loro: 2 su 3")).toBeInTheDocument();
  expect(screen.queryByText("Pavimenti")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Usa i colori del marchio in «Bagni»" }));
  expect(s.aggiornamenti).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Usa i colori del marchio" }));
  await waitFor(() => expect(s.successo).toHaveBeenCalled());
  expect(s.aggiornamenti).toEqual([{ tabella: "bgn_template_pdf", valori: { color_primary: "#1E3A5F", color_secondary: "#F97316", pdf_cover_bg_color: null } }]);
  // «Annulla» nel messaggio rimette i colori di prima.
  s.successo.mock.calls[0][1].action.onClick();
  await waitFor(() => expect(s.aggiornamenti).toHaveLength(2));
  expect(s.aggiornamenti[1].valori.color_primary).toBe("#1F4E5F");
});

it("se un modello non si aggiorna lo dice, invece di dare per fatto tutto", async () => {
  s.rifiutate.add("tet_template_pdf");
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Usa i colori del marchio in tutti" }));
  fireEvent.click(screen.getByRole("button", { name: "Usa i colori del marchio" }));
  await waitFor(() => expect(s.errore).toHaveBeenCalled());
  expect(s.errore.mock.calls[0][0]).toContain("1 su 2");
  expect(s.successo).not.toHaveBeenCalled();
});

it("prima di aver salvato i colori non si possono applicare", async () => {
  apri(false);
  expect(await screen.findByRole("button", { name: "Usa i colori del marchio in tutti" })).toBeDisabled();
  expect(screen.getByText("Scegli i tuoi colori e salva: poi li puoi applicare ai modelli.")).toBeInTheDocument();
});
