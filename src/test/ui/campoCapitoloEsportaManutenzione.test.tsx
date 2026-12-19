/**
 * La tendina del capitolo nella finestra della voce (prima un <datalist> che, con un capitolo già scelto, non mostrava
 * gli altri) e l'esportazione CSV delle parti di Manutenzione.
 */
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { CampoCapitolo } from "@/components/listino/CampoCapitolo";
import { csvManutenzione, nomeFileManutenzione } from "@/pages/azienda/settings/ListinoManutenzione/esportaCsv";

const CAPITOLI = ["Demolizioni e opere murarie", "Impianti", "Finiture"];

function Prova({ iniziale = "" }: { iniziale?: string }) {
  const [v, setV] = useState(iniziale);
  return <CampoCapitolo id="cap" value={v} onChange={setV} capitoli={CAPITOLI} />;
}

describe("Capitolo: la tendina mostra tutti i capitoli", () => {
  it("con un capitolo già scelto, la freccia apre tutti gli altri", () => {
    render(<Prova iniziale="Demolizioni e opere murarie" />);
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti i capitoli" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Demolizioni e opere murarie", "Finiture", "Impianti"]);
    expect(screen.getByRole("option", { name: "Demolizioni e opere murarie" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("option", { name: "Finiture" }));
    expect(screen.getByRole("combobox")).toHaveValue("Finiture");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("scrivendo filtra, e un nome nuovo si può creare", () => {
    render(<Prova />);
    const campo = screen.getByRole("combobox");
    fireEvent.change(campo, { target: { value: "imp" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Impianti", "Nuovo capitolo: «imp»"]);
    fireEvent.change(campo, { target: { value: "Coperture" } });
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(campo).toHaveValue("Coperture");
  });
});

describe("Manutenzione: esporta in CSV", () => {
  const impianto = { id: "i1", company_id: "c", nome: "Caldaia", icona: "🔥", ordine: 10, attivo: true };
  const intervento = { id: "t1", company_id: "c", nome: "Manutenzione ordinaria", categoria: "manutenzione_ordinaria" as const, durata_stimata_h: 1.5, attivo: false };
  const prezzo = {
    id: "p1", company_id: "c", tipo_impianto_id: "i1", tipo_intervento_id: "t1", prezzo_base: 120, iva_percentuale: 22,
    unita: "intervento", attivo: true, note: "=SOMMA(A1)" as string | null, valido_dal: null as string | null, valido_al: null as string | null,
  };
  const dati = { tipiImpianto: [impianto], tipiIntervento: [intervento], listino: [prezzo] };

  it("ogni parte ha le sue colonne, con decimali alla virgola e lo stato a parole", () => {
    expect(csvManutenzione("impianti", dati).split("\r\n")).toEqual(["Nome;Icona;Ordine;Prezzi collegati;Stato", "Caldaia;🔥;10;1;Attivo"]);
    expect(csvManutenzione("interventi", dati).split("\r\n")[1]).toBe("Manutenzione ordinaria;Manutenzione ordinaria;1,5;1;Disattivato");
    const riga = csvManutenzione("prezzi", dati).split("\r\n")[1];
    expect(riga.startsWith("Caldaia;Manutenzione ordinaria;")).toBe(true);
    expect(riga).toContain(";120,00;22;146,40;");
    // una nota che comincia con «=» non diventa una formula in Excel
    expect(riga).not.toContain(";=SOMMA");
  });

  it("il nome del file dice la parte e il giorno", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-19T10:00:00Z"));
    expect(nomeFileManutenzione("prezzi")).toBe("manutenzione-prezzi-2026-12-19.csv");
    vi.useRealTimers();
  });
});
