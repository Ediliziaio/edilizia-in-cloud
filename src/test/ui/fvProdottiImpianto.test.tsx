/**
 * La scheda «Pannelli, inverter e batteria» della fase Impianto: si prova come la usa chi compila,
 * e ogni volta si guarda quello che finirebbe nel preventivo (`righeComponentiFv`).
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { FvProdottiImpianto } from "@/components/fotovoltaico/FvProdottiImpianto";
import { righeComponentiFv } from "@/lib/fotovoltaico/componentiConfigurazione";
import { problemiConfigurazioneFv } from "@/lib/fotovoltaico/configurazioneValidation";
import { INITIAL } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/constants";
import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";

// Il menu con la ricerca misura il proprio spazio: qui non c'è uno schermo.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
Element.prototype.scrollIntoView ??= () => {};

const listino = {
  pannelli: [
    { id: "p450", categoria_fv: "pannello", descrizione: "Modulo 450", marca_fv: "Trina", potenza_w: 450, prezzo_vendita: 180 },
    { id: "pkw", categoria_fv: "pannello", descrizione: "Pannello scritto in kW", potenza_kw: 0.43, prezzo_vendita: 150 },
    { id: "pnudo", categoria_fv: "pannello", descrizione: "Pannello senza potenza", prezzo_vendita: 250 },
  ],
  inverter: [
    { id: "i6", categoria_fv: "inverter", descrizione: "Inverter 6 kW", potenza_kw: 6, prezzo_vendita: 1500 },
    { id: "i0", categoria_fv: "inverter", descrizione: "Inverter senza prezzo", potenza_kw: 3, prezzo_vendita: 0 },
  ],
  accumuli: [
    { id: "b5", categoria_fv: "accumulo", descrizione: "Batteria 5", capacita_kwh: 5, prezzo_vendita: 2500 },
    { id: "bnuda", categoria_fv: "accumulo", descrizione: "Batteria senza capacità", prezzo_vendita: 3000 },
  ],
};
const base: WizardData = { ...INITIAL, numero_pannelli_scelti: 12, potenza_kwp: 5.4, pannello_id: "p450", inverter_id: "i6", consumo_annuo_kwh: 3650, ore_sole_annue: null };

let ora: WizardData;
const leggi = (d: WizardData) => { ora = d; };
function Prova({ da, ...p }: { da: Partial<WizardData>; disabled?: boolean; legato?: boolean; approva?: boolean }) {
  const [data, setData] = useState<WizardData>({ ...base, ...da });
  useEffect(() => leggi(data), [data]);
  return (
    <MemoryRouter>
      <FvProdottiImpianto data={data} update={(k, v) => setData((d) => ({ ...d, [k]: v }))} {...listino}
        disabled={!!p.disabled} legatoAlDisegno={!!p.legato} puoScendereSottoListino={p.approva ?? true} />
    </MemoryRouter>
  );
}
const monta = (da: Partial<WizardData> = {}, p: { disabled?: boolean; legato?: boolean; approva?: boolean } = {}) => render(<Prova da={da} {...p} />);
const riga = (nome: string) => screen.getByRole("listitem", { name: nome });
const scegli = (nome: string, prodotto: string) => {
  fireEvent.click(within(riga(nome)).getAllByRole("button").find((b) => b.hasAttribute("aria-expanded")) as HTMLElement);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(prodotto) }));
};
const scrivi = (etichetta: string, valore: string) => {
  const campo = screen.getByLabelText(etichetta);
  fireEvent.change(campo, { target: { value: valore } });
  fireEvent.blur(campo);
};
const nelPreventivo = (categoria: string) => righeComponentiFv(ora, listino).find((r) => r.categoria === categoria);

afterEach(cleanup);

describe("prodotti dell'impianto", () => {
  it("non c'è più niente da trascinare e i pannelli si contano con + e −", () => {
    monta();
    expect(document.querySelector('input[type="range"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Aumenta · Numero pannelli" }));
    expect(ora).toMatchObject({ numero_pannelli_scelti: 13, potenza_kwp: 5.85 });
  });

  it("tre batterie uguali: tre pezzi, capacità e prezzo per tre", () => {
    monta();
    scegli("Batteria (facoltativa)", "Batteria 5");
    expect(ora).toMatchObject({ accumulo_id: "b5", con_accumulo: true, capacita_accumulo_kwh: 5 });
    fireEvent.change(screen.getByLabelText("Numero batterie"), { target: { value: "3" } });
    expect(ora.capacita_accumulo_kwh).toBe(15);
    expect(nelPreventivo("accumulo")).toMatchObject({ quantita: 3, prezzo_unitario_vendita: 2500, capacita_kwh: 5 });
    fireEvent.click(screen.getByRole("button", { name: "Togli · Batteria (facoltativa)" }));
    expect(ora).toMatchObject({ accumulo_id: null, con_accumulo: false, capacita_accumulo_kwh: 0 });
    expect(nelPreventivo("accumulo")).toBeUndefined();
  });

  it("due inverter; cambiando modello la quantità dell'altro non si trascina", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Aumenta · Numero inverter" }));
    expect(nelPreventivo("inverter")).toMatchObject({ quantita: 2, prezzo_unitario_vendita: 1500 });
    scegli("Inverter", "Inverter senza prezzo");
    expect(nelPreventivo("inverter")).toMatchObject({ articolo_id: "i0", quantita: 1 });
  });

  it("un prodotto senza prezzo si completa sul preventivo, e a quel punto si può andare avanti", () => {
    monta({ inverter_id: "i0" });
    expect(screen.getByText(/Nel listino manca il prezzo/)).toBeVisible();
    expect(problemiConfigurazioneFv(ora, listino).join()).toContain("Prezzo del inverter da verificare");
    scrivi("Prezzo unitario · Inverter", "1.250,50");
    expect(nelPreventivo("inverter")?.prezzo_unitario_vendita).toBe(1250.5);
    expect(problemiConfigurazioneFv(ora, listino)).toEqual([]);
  });

  it("il prezzo cambiato mostra quello del listino e si rimette con un clic", () => {
    monta();
    scrivi("Prezzo unitario · Pannelli", "200");
    expect(nelPreventivo("pannello")?.prezzo_unitario_vendita).toBe(200);
    fireEvent.click(screen.getByRole("button", { name: "Rimetti quello" }));
    expect(nelPreventivo("pannello")?.prezzo_unitario_vendita).toBe(180);
  });

  it("chi non approva gli sconti non scende sotto il listino da qui, ma può salire", () => {
    monta({}, { approva: false });
    scrivi("Prezzo unitario · Inverter", "900");
    expect(nelPreventivo("inverter")?.prezzo_unitario_vendita).toBe(1500);
    expect(screen.getByLabelText("Prezzo unitario · Inverter")).toHaveValue("1.500,00");
    expect(screen.getByText(/usa lo sconto/)).toBeVisible();
    scrivi("Prezzo unitario · Inverter", "1600");
    expect(nelPreventivo("inverter")?.prezzo_unitario_vendita).toBe(1600);
  });

  it("potenza scritta in kW o mancante: niente 540 W di nascosto", () => {
    monta();
    scegli("Pannelli", "Pannello scritto in kW");
    expect(ora.potenza_kwp).toBe(5.16);
    scegli("Pannelli", "Pannello senza potenza");
    expect(screen.getByText(/senza, il calcolo usa 540 W/)).toBeVisible();
    scrivi("Potenza di un pannello in watt", "470");
    expect(ora.potenza_kwp).toBe(5.64);
    expect(nelPreventivo("pannello")?.potenza_unitaria_w).toBe(470);
  });

  it("batteria senza capacità: si scrive, non si inventano 5 kWh", () => {
    monta();
    scegli("Batteria (facoltativa)", "Batteria senza capacità");
    expect(ora.capacita_accumulo_kwh).toBe(0);
    expect(problemiConfigurazioneFv(ora, listino)).toContain("Indica la capacità dell’accumulo");
    scrivi("Capacità di una batteria in kWh", "7,5");
    fireEvent.click(screen.getByRole("button", { name: "Aumenta · Numero batterie" }));
    expect(ora.capacita_accumulo_kwh).toBe(15);
    scrivi("Capacità di una batteria in kWh", "6");
    expect(ora.capacita_accumulo_kwh).toBe(12);
    expect(nelPreventivo("accumulo")).toMatchObject({ quantita: 2, capacita_kwh: 6 });
  });

  it("l'accumulo delle vecchie bozze senza modello dice che il prezzo è stimato", () => {
    monta({ con_accumulo: true, capacita_accumulo_kwh: 7 });
    expect(screen.getByText(/Prezzo stimato, non del tuo listino/)).toHaveTextContent("5.600");
    scegli("Batteria (facoltativa)", "Batteria 5");
    expect(screen.queryByText(/Prezzo stimato/)).toBeNull();
    expect(nelPreventivo("accumulo")?.prezzo_unitario_vendita).toBe(2500);
  });

  it("col tetto disegnato i pannelli si contano nel disegno; in sola lettura non si tocca niente", () => {
    const { unmount } = monta({}, { legato: true });
    expect(screen.getByLabelText("Numero pannelli")).toBeDisabled();
    expect(screen.getByLabelText("Numero inverter")).toBeEnabled();
    unmount();
    monta({ con_accumulo: true, accumulo_id: "b5", capacita_accumulo_kwh: 5 }, { disabled: true });
    for (const campo of [...screen.getAllByRole("button"), ...screen.getAllByRole("textbox"), ...screen.getAllByRole("spinbutton")]) expect(campo).toBeDisabled();
  });
});
