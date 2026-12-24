/**
 * «AI della casella email» → Apprendimento. `email_learning_dashboard` risponde `{}` quando chi chiama non ha
 * un'azienda (il superadmin) o non ci sono email nel periodo: la scheda si rompeva leggendo `serie` (24/12/2026).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailLearningDashboard } from "@/components/email-ai/EmailLearningDashboard";

const risposta = vi.hoisted(() => ({ data: {} as unknown }));
vi.mock("@/lib/email-ai/hooks", () => ({ useEmailLearningDashboard: () => ({ data: risposta.data, isLoading: false }) }));

afterEach(cleanup);

describe("Apprendimento della posta senza dati", () => {
  it.each([["riepilogo vuoto", {}], ["nessuna risposta", undefined]])("%s: numeri a zero, nessun errore", (_caso, data) => {
    risposta.data = data;
    render(<EmailLearningDashboard days={30} />);
    expect(screen.getByText("Da rivedere")).toBeTruthy();
    expect(screen.queryByText(/Andamento giornaliero/)).toBeNull();
  });

  it("con una serie disegna l'andamento", () => {
    risposta.data = { totale: 4, da_regola: 3, serie: [{ giorno: "2026-12-24", totale: 4, da_regola: 3, da_haiku: 1, da_manuale: 0 }] };
    render(<EmailLearningDashboard days={30} />);
    expect(screen.getByText(/Andamento giornaliero/)).toBeTruthy();
  });
});
