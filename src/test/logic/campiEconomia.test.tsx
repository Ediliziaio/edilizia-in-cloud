import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CampoNumero } from "@/components/termoidraulico/campiEconomia";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));

it("in Full Electric e Conto Termico un refuso non cancella il prezzo", () => {
  const salva = vi.fn();
  const campo = (v: number) => <CampoNumero id="prova" etichetta="Prezzo" valore={v} onCommit={salva} />;
  const { rerender } = render(campo(1800));
  const input = screen.getByLabelText("Prezzo") as HTMLInputElement;
  const scrivi = (value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };
  scrivi("1.8oo");
  expect(salva).not.toHaveBeenCalled();
  expect(input.value).toBe("1.800");
  expect(screen.getByRole("alert")).toBeTruthy();
  scrivi("1.200,50");
  expect(salva).toHaveBeenLastCalledWith(1200.5);
  rerender(campo(4000));
  expect(input.value).toBe("4.000");
  scrivi("0");
  expect(salva).toHaveBeenLastCalledWith(0);
  scrivi("");
  expect(salva).toHaveBeenLastCalledWith(null);
});
