/** I contenuti del PDF partono chiusi e dicono quante voci sono già scelte. */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("@/lib/serramenti/queries", () => ({ useTemplatePdf: () => ({ data: { perche_noi_default: ["Posa nostra"], soluzione_default: [] as never[] } }) }));
import { StepContenuti } from "@/components/serramenti/StepContenuti";

it("chiusi con il conteggio, senza contare le esigenze; aperti mostrano le sezioni", () => {
  const onChange = vi.fn();
  const { rerender } = render(<StepContenuti form={{ esigenze: [{ titolo: "Freddo", descrizione: "" }] }} onChange={onChange} senzaEsigenze />);
  const riga = screen.getByRole("button", { name: /Contenuti del preventivo/ });
  expect(riga).toHaveTextContent("Soluzione proposta, perché scegliere voi, cosa è incluso e prossimi passi.");
  expect(riga).not.toHaveTextContent("scelt");
  rerender(<StepContenuti form={{ perche_noi: ["Posa nostra"], incluso_investimento: ["Smaltimento"] }} onChange={onChange} senzaEsigenze />);
  expect(riga).toHaveTextContent("2 voci scelte");
  expect(screen.queryByText("Riapplica tutto")).toBeNull();
  fireEvent.click(riga);
  expect(screen.getByText("Riapplica tutto")).toBeInTheDocument();
  expect(screen.getByText("Prossimi passi")).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});
