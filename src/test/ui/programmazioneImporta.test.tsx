import { it, vi, expect } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import Importa from "@/components/programmazione/ImportaGiornata";
import {
  interventoDaCommessa,
  type Giornata,
} from "@/lib/programmazione/giornata";
it("importa solo gli elementi scelti senza cancellare la giornata", async () => {
  const applica = vi.fn();
  const i = interventoDaCommessa(
    {
      id: "a",
      codice: null,
      cliente: "Rossi",
      descrizione: null,
      indirizzo: null,
      inizio: null,
    },
    { persone: ["1", "2"], mezzi: ["m"], note: "Dettaglio", capoId: "2" },
  );
  const g: Giornata = {
    giorno: "2026-12-14",
    interventi: [{ ...i, id: "b", orderId: "b", titolo: "Bianchi" }],
  };
  const q = new QueryClient();
  try {
    render(
      <QueryClientProvider client={q}>
        <Importa
          ambito="test"
          attuale={g}
          versione={3}
          assenti={new Set(["2"])}
          leggi={async (giorno) => ({ giorno, interventi: [i] })}
          verifica={async () => ({ versioni: { [g.giorno]: 3 }, problemi: [] })}
          applica={applica}
          chiudi={() => {}}
        />
      </QueryClientProvider>,
    );
    await screen.findByText(/Rossi/);
    fireEvent.click(screen.getByLabelText("Mezzi e attrezzature"));
    fireEvent.click(screen.getByText("Controlla anteprima"));
    expect(applica).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText("Aggiungi alla bozza"));
    const risultato = applica.mock.calls[0][0] as Giornata;
    expect(risultato.interventi[0]).toBe(g.interventi[0]);
    expect(risultato.interventi[1]).toMatchObject({
      persone: ["1"],
      capoId: null,
      mezzi: [],
      note: "Dettaglio",
    });
  } finally {
    cleanup();
    q.clear();
  }
});
