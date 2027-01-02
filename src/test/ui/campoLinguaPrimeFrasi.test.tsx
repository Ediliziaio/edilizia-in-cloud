/** Nell'area operai arrivano prima le frasi delle sue schermate, poi il dizionario intero. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const d = vi.hoisted(() => ({ carica: vi.fn(), caricaCampo: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { id: "op-1", lingua: "ro", updated_at: "2026-11-23T00:00:00Z" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ update: () => ({ eq: async () => ({ error: null as null }) }) }) } }));
vi.mock("@/lib/campo/lingua/dizionari/ro?dizionario", () => ({ default: null, ...d }));
vi.mock("@/lib/campo/lingua/dizionari/ro", () => ({ default: null, ...d }));

import { LinguaCampoProvider, useT } from "@/lib/campo/lingua/LinguaCampo";

function Prova() {
  const t = useT();
  return <p data-testid="t">{t("Riprova")} · {t("Altrove")}</p>;
}
const apri = (percorso: string) => {
  window.history.pushState({}, "", percorso);
  render(<LinguaCampoProvider><Prova /></LinguaCampoProvider>);
};
const testo = () => screen.getByTestId("t").textContent;

beforeEach(() => {
  localStorage.clear();
  d.carica.mockReset().mockResolvedValue({ Riprova: "Încearcă", Altrove: "Altundeva" });
  d.caricaCampo.mockReset().mockResolvedValue({ Riprova: "Încearcă" });
});
afterEach(() => { cleanup(); window.history.pushState({}, "", "/"); });

it("mostra subito le frasi dell'operaio e completa quando arriva il resto", async () => {
  let arriva!: (v: Record<string, string>) => void;
  d.carica.mockReturnValue(new Promise(ok => { arriva = ok; }));
  apri("/campo");
  await waitFor(() => expect(testo()).toBe("Încearcă · Altrove"));
  await act(async () => arriva({ Riprova: "Încearcă", Altrove: "Altundeva" }));
  await waitFor(() => expect(testo()).toBe("Încearcă · Altundeva"));
});

it("se il dizionario intero non arriva restano le frasi dell'operaio", async () => {
  d.carica.mockRejectedValue(new Error("Failed to fetch"));
  apri("/campo");
  await waitFor(() => expect(testo()).toBe("Încearcă · Altrove"));
});

it("se manca il file piccolo usa quello intero", async () => {
  d.caricaCampo.mockRejectedValue(new Error("404"));
  apri("/campo");
  await waitFor(() => expect(testo()).toBe("Încearcă · Altundeva"));
});

it("fuori dall'area operai carica solo quello intero", async () => {
  apri("/azienda");
  await waitFor(() => expect(testo()).toBe("Încearcă · Altundeva"));
  expect(d.caricaCampo).not.toHaveBeenCalled();
});
