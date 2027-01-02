import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import TimbraturePersonali from "@/pages/azienda/TimbraturePersonali";

const stato = vi.hoisted(() => ({ errore: "", riprova: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_staff" }) }));
vi.mock("@/components/hr/RichiesteHrPersonali", () => ({ RichiesteHrPersonali: (): null => null }));
vi.mock("@/hooks/useTimbratura", async (originale) => ({
  ...await originale<typeof import("@/hooks/useTimbratura")>(),
  useMyHrProfilo: () => ({ data: stato.errore === "profilo" ? undefined : { id: "p" }, isError: stato.errore === "profilo", refetch: stato.riprova }),
  useMyTodayTimbrature: () => ({ isPending: stato.errore === "attesa", isError: stato.errore === "oggi", refetch: stato.riprova }),
  useMyTimbratureMese: () => ({ isError: stato.errore === "mese", refetch: stato.riprova }),
  useTimbra: () => ({ isPending: false }),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each(["profilo", "oggi", "mese", "attesa"])("distingue assenza dati e lettura incompleta per %s", (errore) => {
  stato.errore = errore;
  render(<TimbraturePersonali />);
  expect(screen.queryByText(/non è ancora stato configurato/)).toBeNull();
  if (errore === "mese") {
    expect(screen.queryByText("Nessuna timbratura per questo mese")).toBeNull();
    expect(screen.queryByText("Giorni presenti")).toBeNull();
    expect(screen.getByText("Nessuna timbratura oggi")).toBeInTheDocument();
  } else {
    expect(screen.queryByText("Nessuna timbratura oggi")).toBeNull();
    expect(screen.queryByText(/timbra entrata/i)).toBeNull();
  }
  if (errore !== "attesa") {
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(stato.riprova).toHaveBeenCalledOnce();
  }
});
