import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampoDecimale } from "@/components/ui/campo-decimale";

/**
 * CampoDecimale sostituisce gli <input type="number"> per superfici, misure e
 * prezzi: un type="number" cancella da solo un valore a metà come "10." prima
 * ancora che il codice lo veda, e scrivere "10,5" un carattere alla volta
 * diventava "105". Qui si verifica che il punto/virgola digitato resti visibile
 * mentre si scrive, e che il valore finale sia quello giusto.
 */

afterEach(cleanup);

function Wrapper({ onCommit }: { onCommit: (v: number | null) => void }) {
  const [v, setV] = useState<number | null>(null);
  return (
    <CampoDecimale
      value={v}
      onCommit={(n: number | null) => { setV(n); onCommit(n); }}
      aria-label="Misura"
    />
  );
}

describe("CampoDecimale", () => {
  it("scrivere un decimale cifra per cifra non perde il punto", () => {
    const onCommit = vi.fn();
    render(<Wrapper onCommit={onCommit} />);
    const input = screen.getByLabelText("Misura") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "10" } });
    fireEvent.change(input, { target: { value: "10." } });
    expect(input.value).toBe("10.");
    fireEvent.change(input, { target: { value: "10.5" } });
    expect(input.value).toBe("10.5");
    expect(onCommit).toHaveBeenLastCalledWith(10.5);
  });

  it("accetta anche la virgola", () => {
    const onCommit = vi.fn();
    render(<Wrapper onCommit={onCommit} />);
    const input = screen.getByLabelText("Misura") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2,2" } });
    expect(onCommit).toHaveBeenLastCalledWith(2.2);
  });

  it("il campo vuoto commit null, non 0", () => {
    const onCommit = vi.fn();
    render(<Wrapper onCommit={onCommit} />);
    const input = screen.getByLabelText("Misura") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.change(input, { target: { value: "" } });
    expect(onCommit).toHaveBeenLastCalledWith(null);
  });
});
