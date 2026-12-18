import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CampoDataFiltro } from "@/components/fatturazione/CampoDataFiltro";

describe("campo data dei filtri", () => {
  it("al filtro arriva solo una data plausibile, non l'anno scritto a metà", () => {
    const onCambia = vi.fn();
    render(<CampoDataFiltro aria-label="Dal" valore="" onCambia={onCambia} />);
    const campo = screen.getByLabelText("Dal") as HTMLInputElement;
    for (const v of ["0002-01-01", "0020-01-01", "0202-01-01"]) fireEvent.change(campo, { target: { value: v } });
    expect(onCambia).not.toHaveBeenCalled();
    expect(campo.value).toBe("0202-01-01");
    fireEvent.change(campo, { target: { value: "2025-01-01" } });
    expect(onCambia).toHaveBeenCalledTimes(1);
    expect(onCambia).toHaveBeenCalledWith("2025-01-01");
  });
  it("segue il filtro quando cambia da fuori", () => {
    const { rerender } = render(<CampoDataFiltro aria-label="Dal" valore="2025-01-01" onCambia={() => {}} />);
    rerender(<CampoDataFiltro aria-label="Dal" valore="" onCambia={() => {}} />);
    expect((screen.getByLabelText("Dal") as HTMLInputElement).value).toBe("");
  });
});

import { RiepilogoFatture, TESTI_RICEVUTE } from "@/components/fatturazione/RiepilogoFatture";
import { sommaRicevute } from "@/lib/fatturazione/mesiRicevute";

describe("numeri in alto con i filtri", () => {
  const fatture = [{ id: "a", data_fattura: "2026-12-01", stato: "ricevuta", tipo_documento: "TD01", totale_documento: 122, imponibile_totale: 100, iva_totale: 22 }];
  it("mostrano la somma dell'elenco filtrato, con la sua etichetta", () => {
    const { container } = render(<RiepilogoFatture mesi={[sommaRicevute(fatture, new Map([["a", { pagato: 0, residuo: 122 }]]), "2026-12-18")]}
      meseScelto={null} testi={TESTI_RICEVUTE} etichettaDocumenti="fatture ricevute" etichettaPeriodo="con i filtri" />);
    expect(container.textContent).toContain("Ricevuto con i filtri");
    expect(container.textContent).toContain("1 fatture ricevute");
    expect(container.textContent).toMatch(/Da pagare\s*122/);
  });
  it("con un filtro che non trova niente restano gli zeri, non sparisce la riga", () => {
    const { container } = render(<RiepilogoFatture mesi={[sommaRicevute([], new Map(), "2026-12-18")]}
      meseScelto={null} testi={TESTI_RICEVUTE} etichettaDocumenti="fatture ricevute" etichettaPeriodo="con i filtri" />);
    expect(container.textContent).toContain("0 fatture ricevute");
  });
});
