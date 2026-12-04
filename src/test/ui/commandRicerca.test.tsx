import "@testing-library/jest-dom/vitest";
import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
afterEach(cleanup);

function elenco(props: ComponentProps<typeof Command> = {}) {
  return render(
    <Command {...props}>
      <CommandInput aria-label="Ricerca di prova" />
      <CommandList>
        <CommandEmpty>Nessun risultato</CommandEmpty>
        <CommandItem value="uno" keywords={["EDIL PIÙ"]}>EDIL PIÙ</CommandItem>
        <CommandItem value="due" keywords={["D’AMBROSIO Serramenti"]}>D’AMBROSIO Serramenti</CommandItem>
      </CommandList>
    </Command>,
  );
}

describe("ricerca condivisa dei menu Command", () => {
  it.each(["edil piu", "  EDIL   PIÙ  ", "edil\u00a0\u00a0piu"])("normalizza anche le parole chiave e gli spazi: %s", (query) => {
    elenco();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
    expect(screen.getByRole("option", { name: "EDIL PIÙ" })).toBeVisible();
    expect(screen.queryByText("Nessun risultato")).not.toBeInTheDocument();
  });

  it("riconosce gli apostrofi digitati e quelli tipografici nei nomi", () => {
    elenco();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "D'AMBROSIO" } });
    expect(screen.getByRole("option", { name: "D’AMBROSIO Serramenti" })).toBeVisible();
  });

  it("rispetta il filtro specifico fornito dal chiamante", () => {
    const filter = vi.fn((_value: string, search: string) => search === "tutto" ? 1 : 0);
    elenco({ filter });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "tutto" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(filter).toHaveBeenCalledWith("uno", "tutto", ["EDIL PIÙ"]);
  });

  it("una nuova ricerca riparte dall’inizio dell’elenco invece di lasciare i risultati sopra lo scorrimento", () => {
    elenco();
    const list = screen.getByRole("listbox");
    list.scrollTop = 240;
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "EDIL" } });
    expect(list.scrollTop).toBe(0);
  });

  it("il riposizionamento tardivo della vecchia selezione non nasconde il risultato della nuova ricerca", async () => {
    elenco();
    const list = screen.getByRole("listbox");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "EDIL" } });
    // cmdk scorre la selezione precedente in un layout effect successivo.
    list.scrollTop = 240;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(list.scrollTop).toBe(0);
  });

  it("non rifiltra i risultati già selezionati dal server", () => {
    elenco({ shouldFilter: false });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ricerca gestita dal server" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });
});
