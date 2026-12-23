import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DivisorioColonne, useMisuraColonna } from "@/components/attivita/DivisorioColonne";

function Prova() {
  const [misura, setMisura] = useMisuraColonna("prova:larghezza", 34, 30, 48);
  return <DivisorioColonne etichetta="Larghezza calendario" valore={misura} min={30} max={48} base={34} onChange={setMisura} />;
}
const divisorio = () => screen.getByRole("separator", { name: "Larghezza calendario" });
const misura = () => Number(divisorio().getAttribute("aria-valuenow"));

beforeEach(() => { localStorage.clear(); document.documentElement.dir = ""; });

describe("Divisorio tra elenco e calendario", () => {
  it("si sposta con le frecce, resta nei limiti e ricorda la misura", () => {
    const { unmount } = render(<Prova />);
    fireEvent.keyDown(divisorio(), { key: "ArrowLeft" });
    expect(misura()).toBe(35);
    fireEvent.keyDown(divisorio(), { key: "End" });
    fireEvent.keyDown(divisorio(), { key: "ArrowLeft" });
    expect(misura()).toBe(48);
    unmount();
    render(<Prova />);
    expect(misura()).toBe(48);
    fireEvent.doubleClick(divisorio());
    expect(misura()).toBe(34);
  });

  it("in arabo le frecce seguono il lato in cui sta il calendario", () => {
    document.documentElement.dir = "rtl";
    render(<Prova />);
    fireEvent.keyDown(divisorio(), { key: "ArrowRight" });
    expect(misura()).toBe(35);
  });

  it.each([["testo", 34], ["900", 48], ["0", 0]])("una misura salvata «%s» diventa %s", (salvata, attesa) => {
    localStorage.setItem("prova:larghezza", salvata);
    render(<Prova />);
    expect(misura()).toBe(attesa);
  });
});
