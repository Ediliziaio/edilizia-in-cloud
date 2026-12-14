import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { BozzaStudio, StudioUtente } from "@/components/preventivi/BozzaStudio";
import { StudioDocumento } from "@/components/preventivi/StudioDocumento";
import {
  collezioni,
  CollezioniComputo,
} from "@/components/computo/CollezioniComputo";
import {
  modelloComputoDiSerie,
  modelloComputoSchema,
} from "@/lib/computo/modelloComputo";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});
function Example({ user = "anna", id = "azienda-a:tetti" }) {
  const [value, setValue] = useState({ title: "Iniziale" });
  return (
    <StudioUtente.Provider value={user}>
      <StudioDocumento
        titolo="Studio"
        azioni={
          <BozzaStudio
            id={id}
            value={value}
            dirty={value.title !== "Iniziale"}
            restore={setValue}
          />
        }
      >
        <input
          aria-label="Titolo"
          value={value.title}
          onChange={(e) => setValue({ title: e.target.value })}
        />
      </StudioDocumento>
    </StudioUtente.Provider>
  );
}
it("mantiene campi e zoom in modalità estesa, annulla e ripete anche al valore di partenza", () => {
  render(<Example />);
  const input = screen.getByLabelText("Titolo");
  fireEvent.change(input, { target: { value: "Rifacimento tetto" } });
  fireEvent.click(screen.getByText("Schermo intero"));
  fireEvent.change(screen.getByRole("slider"), { target: { value: 52 } });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByLabelText("Titolo")).toBe(input);
  expect(screen.getByRole("slider")).toHaveValue("52");
  fireEvent.click(screen.getByLabelText("Annulla ultimo intervento"));
  expect(input).toHaveValue("Iniziale");
  fireEvent.click(screen.getByLabelText("Ripeti modifica"));
  expect(input).toHaveValue("Rifacimento tetto");
});
it("recupera solo su richiesta, nella stessa azienda e per lo stesso utente", async () => {
  const v = render(<Example />);
  fireEvent.change(screen.getByLabelText("Titolo"), {
    target: { value: "Copertura" },
  });
  await waitFor(
    () => expect(screen.getByText("Bozza in questa scheda")).toBeTruthy(),
    { timeout: 3000 },
  );
  v.unmount();
  for (const props of [
    { user: "luca" },
    { id: "azienda-b:tetti" },
    { id: "azienda-a:bagni" },
  ]) {
    const other = render(<Example {...props} />);
    expect(screen.queryByText("Riprendi bozza")).toBeNull();
    other.unmount();
  }
  render(<Example />);
  expect(screen.getByLabelText("Titolo")).toHaveValue("Iniziale");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByText("Riprendi bozza"));
  expect(screen.getByLabelText("Titolo")).toHaveValue("Copertura");
});
it("le sei collezioni producono modelli validi e preservano condizioni e prezzi", () => {
  const m = modelloComputoDiSerie();
  const change = vi.fn();
  render(<CollezioniComputo m={m} cambia={change} />);
  expect(collezioni).toHaveLength(6);
  for (const [name] of collezioni) {
    fireEvent.click(screen.getByText(name));
    const [patch] = change.mock.calls.at(-1)!;
    expect(Object.keys(patch).sort()).toEqual([
      "colorePrimario",
      "copertina",
      "dimensioneTitolo",
      "fontFamiglia",
      "fontTitoli",
      "modelloOffertaId",
    ]);
    expect(modelloComputoSchema.safeParse({ ...m, ...patch }).success).toBe(
      true,
    );
  }
});

import {
  stileSettore,
  estraiPagina,
  differenzePagina,
  modificaBlocchi,
} from "@/components/preventivi/PagineStudio";
it("applica le sei collezioni nei due schemi dei moduli senza toccare foto e contenuti", () => {
  for (const [i, [, color]] of collezioni.entries()) {
    const it = stileSettore(
      { colore_primario: "", pdf_cover_image_url: "foto" },
      i,
    );
    const en = stileSettore({ color_primary: "" }, i);
    expect(it).toMatchObject({
      colore_primario: color,
      pdf_cover_bg_color: color,
    });
    expect(en).toMatchObject({
      color_primary: color,
      pdf_cover_bg_color: color,
    });
    for (const x of [it, en])
      expect(Object.keys(x)).not.toContain("pdf_cover_image_url");
  }
});
it("ripristina testi e stile senza trasferire prezzi, allegati o identità", () => {
  const v = {
    company_id: "a",
    logo_url: "foo",
    color_primary: "#111111",
    pdf_cover_title_size: null as number | null,
    chi_siamo: "<p>Siamo noi</p>",
    esigenze: [
      { id: "a", titolo: "Schermo", descrizione: "Bagno", prezzo: 60 },
    ],
  };
  const copia = estraiPagina(v, false);
  expect(copia).not.toHaveProperty("company_id");
  expect(copia).not.toHaveProperty("logo_url");
  const dopo = {
    ...v,
    ...stileSettore(v, 0),
    esigenze: [{ ...v.esigenze[0], prezzo: 90, titolo: "Nuovo" }],
  };
  const patch = differenzePagina(dopo, false, {
    ...copia,
    company_id: "b",
    logo_url: "no",
    "esigenze:a:prezzo": 4,
  });
  const ripristinato = modificaBlocchi(dopo, patch);
  expect(ripristinato).toMatchObject({
    company_id: "a",
    logo_url: "foo",
    pdf_cover_title_size: null as number | null,
    esigenze: [{ titolo: "Schermo", prezzo: 90 }],
  });
});
it("la versione del computo esclude IVA e condizioni contrattuali collegate", () => {
  const m = modelloComputoDiSerie();
  const copia = estraiPagina(m, true);
  expect(copia).not.toHaveProperty("ivaAliquota");
  expect(copia).not.toHaveProperty("condizioniContrattuali");
  expect(modelloComputoSchema.safeParse({ ...m, ...copia }).success).toBe(true);
});

it("ripristina vista e finiture senza modificare gli altri blocchi", () => {
  const base = { modulo_intervento: "completo", studio_vista: "interni", studio_presentazione: "premium",
    studio_finiture: [{ nome: "Sabbia", colore: "#cbbeaa" }], altro: "prima" };
  const copia = estraiPagina({ pdf_blocchi: base }, false);
  expect(copia).not.toHaveProperty("pdf_blocchi");
  const oggi = { pdf_blocchi: { modulo_intervento: "completo", altro: "oggi" } };
  const ripristinato = modificaBlocchi(oggi, differenzePagina(oggi, false, copia));
  expect(ripristinato.pdf_blocchi).toMatchObject({ altro: "oggi", studio_vista: "interni", studio_presentazione: "premium" });
  expect(estraiPagina(ripristinato, false)).toEqual(copia);
});

it("ripristina solo lo stile originale dopo più cambi di collezione", () => {
  const m = modelloComputoDiSerie();
  const cambia = vi.fn();
  const {rerender} = render(<CollezioniComputo m={m} cambia={cambia} />);
  fireEvent.click(screen.getByText("Editoriale"));
  rerender(<CollezioniComputo m={{...m,...cambia.mock.calls[0][0]}} cambia={cambia} />);
  fireEvent.click(screen.getByText("Naturale"));
  fireEvent.click(screen.getByText("Ripristina stile iniziale"));
  const ripristino = cambia.mock.calls.at(-1)![0];
  expect(ripristino.colorePrimario).toBe(m.colorePrimario);
  expect(ripristino.copertina).toBe(m.copertina);
  expect(ripristino).not.toHaveProperty("sezioni");
  expect(screen.queryByText("Ripristina stile iniziale")).toBeNull();
});
