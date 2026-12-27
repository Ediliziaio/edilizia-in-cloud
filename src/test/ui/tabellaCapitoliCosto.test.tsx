import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { TabellaCapitoli, type VoceTabella } from "@/components/preventivatore/TabellaCapitoli";
import { pickedToComputoVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { calcMargineRiga, calcRigaImporto } from "@/lib/preventivi/calcoliComputo";
import { dettagliPerSalvataggio } from "@/lib/computo/vociDettagli";
import type { StatoCostoProgressivo } from "@/lib/preventivi/progressioneVoce";

function monta(stato: StatoCostoProgressivo["stato"] = "da_definire", conCosti = true) {
  const libera = pickedToComputoVoce(
    { descrizione: "Posa", unita_misura: "cad", quantita: 2, prezzo_unitario: 100, costo_materiali: 0, costo_manodopera: 0 },
    { progetto_id: "prova", company_id: "demo", capitolo_nome: "Lavori", ordine: 0 },
  );
  expect(libera.progressione_dati?.costo?.stato).toBe("da_definire");
  libera.progressione_dati!.costo = { stato, motivo: "Nota privata" };
  let corrente: VoceTabella = libera;
  function Editor() {
    const [righe, cambia] = useState<VoceTabella[]>([libera]);
    return <TabellaCapitoli value={righe} onChange={(v) => { corrente = v[0]; cambia(v); }}
      companyId="demo" progettoId="prova" emptyCapitoli={[]} onCapitoli={vi.fn()} onRename={vi.fn()}
      onEliminaCapitolo={vi.fn()} onAdd={() => undefined} conCosti={conCosti} showMargine
      config={{ prefisso: "rst", capitoliFrequenti: [], unita: ["cad"], esempio: "", importoRiga: calcRigaImporto,
        Selettore: (): null => null, daListino: () => libera }} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider><Editor /></TooltipProvider></QueryClientProvider>);
  if (conCosti) fireEvent.click(screen.getByText(/Aggiungi il costo/));
  return () => corrente;
}

function scrivi(nome: string, value: string) {
  const campo = screen.getByLabelText(nome);
  fireEvent.change(campo, { target: { value } });
  fireEvent.blur(campo);
}

it.each(["Materiali", "Manodopera"])("partendo da %s mostra il margine solo con entrambe le quote", (primo) => {
  const riga = monta();
  scrivi(primo, "30");
  expect(screen.queryByText(/Costo unitario .*margine/)).toBeNull();
  expect(riga().progressione_dati?.costo?.stato).toBe("da_definire");
  scrivi(primo === "Materiali" ? "Manodopera" : "Materiali", "10");
  expect(riga().progressione_dati?.costo).toEqual({ stato: "confermato", motivo: "Nota privata" });
  expect(screen.getByText(/Costo unitario .*margine 60%/)).toBeInTheDocument();
  expect(calcMargineRiga(riga())).toEqual({ margineEur: 120, marginePct: 60 });
  const pubblica = dettagliPerSalvataggio(riga());
  expect(pubblica.progressione_dati).not.toHaveProperty("costo");
  expect(calcMargineRiga({ ...riga(), ...pubblica })).toEqual(calcMargineRiga(riga()));
  scrivi(primo, "");
  expect(primo === "Materiali" ? riga().costo_materiali : riga().costo_manodopera).toBeNull();
  expect(riga().progressione_dati?.costo?.stato).toBe("da_definire");
  expect(calcMargineRiga(riga()).marginePct).toBeNull();
  expect(screen.queryByText(/Costo unitario .*margine/)).toBeNull();
  scrivi(primo, "0");
  expect(calcMargineRiga(riga()).marginePct).toBe(90);
});

it.each(["indicativo", "attesa_fornitore", "attesa_misura", "non_applicabile"] as const)("non conferma lo stato %s", (stato) => {
  const riga = monta(stato);
  scrivi("Materiali", "30");
  scrivi("Manodopera", "10");
  expect(riga().progressione_dati?.costo).toEqual({ stato, motivo: "Nota privata" });
  expect(calcMargineRiga(riga()).marginePct).toBeNull();
  expect(screen.queryByText(/Costo unitario .*margine/)).toBeNull();
});

it("non conferma la voce vuota e toglie il margine se si cancella l’ultimo costo", () => {
  const riga = monta();
  scrivi("Materiali", "0");
  expect(riga().progressione_dati?.costo?.stato).toBe("da_definire");
  scrivi("Manodopera", "0");
  expect(riga().progressione_dati?.costo?.stato).toBe("da_definire");
  scrivi("Manodopera", "25");
  expect(calcMargineRiga(riga()).marginePct).toBe(75);
  scrivi("Manodopera", "");
  expect(calcMargineRiga(riga()).marginePct).toBeNull();
  expect(screen.getByText(/Aggiungi il costo/)).toBeInTheDocument();
});

it("senza il permesso sui costi non mostra né campi né margine", () => {
  monta("da_definire", false);
  expect(screen.queryByText(/Aggiungi il costo|Costo unitario .*margine/)).toBeNull();
  expect(screen.queryByLabelText("Materiali")).toBeNull();
});
