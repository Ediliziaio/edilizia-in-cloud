import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AssistenteVisivo } from "@/components/silvio/AssistenteVisivo";
import { passiGuidati } from "@/lib/silvio/passiGuidati";

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

const pagine: [string, string][] = [
  ["/azienda/ordini", ""], ["/azienda/ordini", "?tab=rapportini"], ["/azienda/ordini/nuovo", ""],
  ["/azienda/documenti", ""], ["/azienda/documenti/nuovo", "?tipo=fattura"], ["/azienda/attivita", ""],
];

function sorgenti(cartella: string): string[] {
  return readdirSync(cartella).flatMap(nome => {
    const f = join(cartella, nome);
    return statSync(f).isDirectory() ? (nome === "test" ? [] : sorgenti(f)) : f.endsWith(".tsx") ? [readFileSync(f, "utf8")] : [];
  });
}

it("ogni passo ha il suo controllo vero nel gestionale", () => {
  const codice = sorgenti("src").join("\n");
  for (const [pagina, ricerca] of pagine)
    for (const [marcatore] of passiGuidati(pagina, ricerca)!)
      expect(codice.includes(`data-silvio-passo="${marcatore}"`) || codice.includes(`data-silvio-passo={nuova ? "${marcatore}"`), marcatore).toBe(true);
}, 120_000);

it("le altre schede non mostrano percorsi di creazione", () => {
  expect(passiGuidati("/azienda/ordini", "?tab=acquisto")).toBeUndefined();
  expect(passiGuidati("/azienda/documenti", "?tab=sdi")).toBeUndefined();
  expect(passiGuidati("/azienda/documenti/nuovo", "?tipo=ddt")).toBeUndefined();
});

it("premendo il pulsante evidenziato la guida va avanti, dentro la finestra", async () => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 110, 50));
  const comando = vi.fn();
  const vista = (aperta: boolean) => <>
    <button data-silvio-passo="scrivi-rapportini" onClick={comando}>Scrivi rapportini</button>
    {aperta && <div role="dialog" data-state="open" data-silvio-passo="scegli-lavoro">Scelta</div>}
    <AssistenteVisivo pagina="/azienda/ordini" ricerca="?tab=rapportini" disponibile />
  </>;
  const { rerender } = render(vista(false));
  fireEvent.click(screen.getByRole("button",{name:"Guida interattiva"}));
  fireEvent.click(screen.getByText("Scrivere un rapportino"));
  fireEvent.click(screen.getByText("Scrivi rapportini"));
  rerender(vista(true));
  await act(async () => { vi.advanceTimersByTime(600); });
  expect(comando).toHaveBeenCalledOnce();
  const finestra = screen.getByRole("dialog");
  expect(finestra.contains(screen.getByRole("complementary"))).toBe(true);
  expect(finestra.hasAttribute("data-silvio-evidenziato")).toBe(true);
  vi.useRealTimers();
});

it("riparte nella pagina aperta dal pulsante", () => {
  sessionStorage.setItem("silvio-continua", String(Date.now()));
  render(<AssistenteVisivo pagina="/azienda/ordini/nuovo" disponibile />);
  expect(screen.getByRole("complementary")).toHaveTextContent("Scegli il cliente");
});

it("sulle fatture parte anche con una scheda che la pagina ignora, non nelle altre schede", () => {
  for (const ricerca of ["", "?tab=ricevute", "?tipo=fattura"]) expect(passiGuidati("/azienda/documenti", ricerca)?.[0][0], ricerca).toBe("nuovo-documento");
  for (const ricerca of ["?tab=sdi", "?tab=incassi", "?tipo=ddt"]) expect(passiGuidati("/azienda/documenti", ricerca), ricerca).toBeUndefined();
});

it("segue la fattura anche nella bozza appena creata", () => {
  expect(passiGuidati("/azienda/documenti/cf574ba7-246f-43f5-9700-2d250f97ff34")?.[0][0]).toBe("fattura-cliente");
  expect(passiGuidati("/azienda/documenti/fatture-ricevute")).toBeUndefined();
});

it("la ripresa supera la pagina di passaggio della nuova fattura", () => {
  sessionStorage.setItem("silvio-continua", String(Date.now()));
  render(<AssistenteVisivo pagina="/azienda/documenti/nuovo" ricerca="?tipo=fattura" disponibile />).unmount();
  render(<AssistenteVisivo pagina="/azienda/documenti/cf574ba7-246f-43f5-9700-2d250f97ff34" disponibile />);
  expect(screen.getByRole("complementary")).toHaveTextContent("Cerca il cliente");
  expect(sessionStorage.getItem("silvio-continua")).toBeNull();
});
