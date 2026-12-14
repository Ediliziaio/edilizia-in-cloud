import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CantieriPreferiti } from "@/components/orders/generali/CantieriPreferiti";

it("riordina, ricorda solo per profilo e omette i cantieri non più accessibili", () => {
  const nomi = new Map([["a", "Via Roma"], ["b", "Via Po"]]);
  const pagina = (profilo: string) => <MemoryRouter><CantieriPreferiti nomi={nomi} profilo={profilo} /></MemoryRouter>;
  const { rerender } = render(pagina("co:io"));
  fireEvent.click(screen.getByText("Cantieri preferiti"));
  for (const value of ["a", "b"]) fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  fireEvent.click(screen.getByLabelText("Sposta prima Via Po"));
  rerender(pagina("co:altro"));
  expect(screen.queryByRole("link")).toBeNull();
  rerender(pagina("co:io"));
  expect(screen.getAllByRole("link").map(l => l.getAttribute("href"))).toEqual(["/azienda/ordini/b", "/azienda/ordini/a"]);
  nomi.delete("a");
  rerender(pagina("co:io"));
  expect(screen.queryByText("Via Roma")).toBeNull();
  fireEvent.click(screen.getByText("Cantieri preferiti"));
  fireEvent.click(screen.getByLabelText("Rimuovi dai preferiti Via Po"));
  expect(screen.queryByRole("link")).toBeNull();
});
