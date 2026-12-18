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
