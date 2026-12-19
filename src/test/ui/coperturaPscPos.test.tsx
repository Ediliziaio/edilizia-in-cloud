import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RevisioneProposteAiPos } from "@/components/sicurezza/pos/ProposteAiPos";

afterEach(cleanup);

it("mostra nelle proposte le pagine del PSC analizzate e quelle rimaste fuori", () => {
  render(<RevisioneProposteAiPos modalitaVuota={false} preesistenti={[]} onClose={vi.fn()} onApplica={vi.fn()}
    risultato={{ lavorazioni: [], copertura_psc: { revisione: "02", totale: 60, usate: "1-6", parziali: "6", escluse: "7-60" } }} />);
  expect(screen.getByText("Analizzate le pagine 1-6; non analizzate: 7-60.")).toBeInTheDocument();
  expect(screen.getByText("Analizzate solo in parte: 6.")).toBeInTheDocument();
});
