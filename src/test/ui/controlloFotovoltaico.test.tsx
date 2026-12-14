import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  SimulaFirmaFv,
  ControlloFotovoltaico,
} from "@/components/fotovoltaico/ControlloFotovoltaico";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
const props = {
  companyId: DEMO_COMPANY_2_ID,
  progettoId: "fv1",
  utente: "test",
  abilitato: true,
  cliente: "Demo",
  email: "demo@example.invalid",
  totale: 12200,
  iva: 0.22,
  conCondizioni: true,
  leggi: async () =>
    '<html><head></head><body><div class="page">Demo</div></body></html>',
};
beforeEach(() => {
  vi.stubEnv("VITE_UFFICIO_LOCAL_COPY", "1");
  vi.stubGlobal("crypto", webcrypto);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each(["firma", "rifiuto"])(
  "verifica il documento emesso prima della prova di %s",
  async (azione) => {
    render(<SimulaFirmaFv {...props} />);
    fireEvent.click(screen.getByText("Simula firma FV"));
    fireEvent.click(screen.getByText("Controlla documento"));
    const frame = await screen.findByTitle("Documento fotovoltaico");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("default-src 'none'");
    fireEvent.click(screen.getByText("Simula invio"));
    fireEvent.click(screen.getByText("Simula " + azione));
    expect(screen.getByRole("status")).toHaveTextContent(
      azione === "firma" ? "accettato" : "rifiutato",
    );
  },
);
it("esclude altre aziende, sola lettura e copie senza condizioni", () => {
  const v = render(<SimulaFirmaFv {...props} companyId="altra" />);
  expect(screen.queryByText("Simula firma FV")).toBeNull();
  v.rerender(<SimulaFirmaFv {...props} abilitato={false} />);
  expect(screen.queryByText("Simula firma FV")).toBeNull();
  v.rerender(<SimulaFirmaFv {...props} conCondizioni={false} />);
  fireEvent.click(screen.getByText("Simula firma FV"));
  expect(screen.getByText("Controlla documento")).toBeDisabled();
});
it("impedisce l'invio con documento incompleto", async () => {
  render(
    <SimulaFirmaFv {...props} leggi={async () => "<html>errore</html>"} />,
  );
  fireEvent.click(screen.getByText("Simula firma FV"));
  fireEvent.click(screen.getByText("Controlla documento"));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("Simula invio")).toBeNull();
});
it("separa imponibile e IVA e conserva lo zero", () => {
  const v = render(<ControlloFotovoltaico {...props} />);
  expect(v.container.textContent).toContain("10.000,00");
  v.rerender(<ControlloFotovoltaico {...props} iva={0} />);
  expect(v.container.textContent).toMatch(/IVA\s+0,00/);
});
