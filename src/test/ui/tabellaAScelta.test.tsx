import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));

type Riga = { id: string; nome: string; importo: number | null };
const righe: Riga[] = [
  { id: "a", nome: "Cemento", importo: 300 },
  { id: "b", nome: "Acciaio", importo: null },
  { id: "c", nome: "Blocchi", importo: 120 },
];

function Prova() {
  const tab = useTabellaAScelta<Riga>("prova", [
    { chiave: "nome", titolo: "Articolo", prima: true, valore: (r) => r.nome },
    { chiave: "importo", titolo: "Importo", destra: true, valore: (r) => r.importo },
    { chiave: "nota", titolo: "Nota", spenta: true },
    { chiave: "azioni", titolo: "Azioni", ultima: true },
  ]);
  return <>
    <SceltaColonne colonne={tab.scelta} />
    <table aria-label="Prova">
      <thead><tr>{tab.teste()}</tr></thead>
      <tbody>{tab.ordina(righe).map((r) => <tr key={r.id}>{tab.celle({
        nome: <td>{r.nome}</td>, importo: <td>{r.importo ?? "—"}</td>, nota: <td>nota</td>, azioni: <td>apri</td>,
      })}</tr>)}</tbody>
    </table>
  </>;
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("mette le celle nell'ordine scelto, tiene spente quelle di serie e ordina col clic sulla testa", () => {
  render(<Prova />);
  const tabella = screen.getByRole("table", { name: "Prova" });
  expect(within(tabella).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Articolo", "Importo", "Azioni"]);
  const prime = () => within(tabella).getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent);
  expect(prime()).toEqual(["Cemento", "Acciaio", "Blocchi"]);
  const importo = within(tabella).getByRole("button", { name: "Importo" });
  fireEvent.click(importo);
  // I vuoti in fondo, in qualunque verso.
  expect(prime()).toEqual(["Blocchi", "Cemento", "Acciaio"]);
  fireEvent.click(importo);
  expect(prime()).toEqual(["Cemento", "Blocchi", "Acciaio"]);
  fireEvent.click(importo);
  expect(prime()).toEqual(["Cemento", "Acciaio", "Blocchi"]);
  // «Azioni» non ha valore: la sua testa non ordina.
  expect(within(tabella).queryByRole("button", { name: "Azioni" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Colonne" })).toBeInTheDocument();
});
