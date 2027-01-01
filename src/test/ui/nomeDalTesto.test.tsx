import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, it } from "vitest";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

it("l'interruttore senza nome prende la scritta accanto", () => {
  render(<div><div><p>Avvisami per email</p><p>Una volta al giorno</p></div><Switch /></div>);
  expect(screen.getByRole("switch", { name: "Avvisami per email" })).toBeInTheDocument();
});
it("un nome scritto a mano o un'etichetta collegata non si toccano", () => {
  render(<><div><p>Altro testo</p><Switch aria-label="Attiva" /></div><div><p>Testo vicino</p><Checkbox id="s" /><label htmlFor="s">Spunta</label></div></>);
  expect(screen.getByRole("switch", { name: "Attiva" })).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Spunta" })).not.toHaveAttribute("aria-labelledby");
});
it("in un elenco ogni riga prende la propria scritta; se è ambiguo non inventa", () => {
  render(<><ul><li><span>Cantiere Rossi</span><Switch /></li><li><span>Cantiere Verdi</span><Switch /></li></ul><div><p>Di chi è?</p><Checkbox /><Checkbox /></div></>);
  expect(screen.getAllByRole("switch").map((e) => document.getElementById(e.getAttribute("aria-labelledby")!)?.textContent)).toEqual(["Cantiere Rossi", "Cantiere Verdi"]);
  for (const e of screen.getAllByRole("checkbox")) expect(e).not.toHaveAttribute("aria-labelledby");
});
it("anche il menu a tendina dice di cosa si occupa, non solo il valore scelto", () => {
  render(<div><span>Stato della commessa</span><Select value="a"><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">Aperta</SelectItem></SelectContent></Select></div>);
  expect(screen.getByRole("combobox", { name: "Stato della commessa" })).toHaveTextContent("Aperta");
});
it("chi passa un ref lo riceve", () => {
  const r = createRef<HTMLButtonElement>();
  render(<div><p>Testo</p><Switch ref={r} /></div>);
  expect(r.current).toBe(screen.getByRole("switch"));
});
