import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MezzoScansioniSection } from "@/components/mezzi/MezzoScansioniSection";

const stato = vi.hoisted(() => ({ righe: [] as unknown[] }));
vi.mock("@/hooks/useMezzi", () => ({
  useMezzoScansioni: () => ({ data: stato.righe, isLoading: false, error: null as null, refetch: vi.fn() }),
}));

const lettura = (id: string, over: Record<string, unknown> = {}) => ({
  id, azione: "vista", chi: "Davide Moretti", cantiere: null as string | null, nota: null as string | null, quantita: null as number | null, created_at: `2026-12-25T1${id}:00:00Z`, ...over,
});

/** Le letture uguali di fila stanno in una riga sola; quelle che dicono altro restano tutte. */
describe("letture del QR nella scheda", () => {
  beforeEach(() => { stato.righe = []; });

  it("chi inquadra più volte lo stesso giorno è una riga con quante volte", () => {
    stato.righe = [lettura("4"), lettura("3"), lettura("2")];
    render(<MezzoScansioniSection mezzoId="m1" />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("3 volte")).toBeInTheDocument();
  });

  it("non unisce persone, giorni, azioni o note diverse", () => {
    stato.righe = [
      lettura("5"),
      lettura("4", { chi: "Luca Marchetti" }),
      lettura("3", { chi: "Luca Marchetti", nota: "manca la punta" }),
      lettura("2", { azione: "prendo" }),
      lettura("1", { azione: "prendo" }),
      lettura("0", { created_at: "2026-12-24T10:00:00Z" }),
      lettura("9", { created_at: "2026-12-23T10:00:00Z" }),
    ];
    render(<MezzoScansioniSection mezzoId="m1" />);
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByText("manca la punta")).toBeInTheDocument();
  });
});
