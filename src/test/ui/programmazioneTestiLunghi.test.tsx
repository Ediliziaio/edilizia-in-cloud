/**
 * Note e titoli hanno un limite, e chi scrive lo deve sapere prima (PRG-26, 24/12/2026).
 *
 * Una nota di 1500 caratteri si salvava a 1000 e un titolo di 400 a 300, senza un avviso: chi l'aveva scritta lo
 * scopriva dalla squadra. I limiti sono quelli del server (`programmazioneLavoriAperti.test.ts` li legge dalla funzione).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContatoreTesto } from "@/components/programmazione/ContatoreTesto";
import { DettaglioIntervento } from "@/components/programmazione/DettaglioIntervento";
import { NuovoInterventoLibero } from "@/components/programmazione/NuovoInterventoLibero";
import type { Intervento } from "@/lib/programmazione/giornata";

afterEach(cleanup);
const avviso = () => screen.queryByRole("status")?.textContent ?? null;

describe("il contatore", () => {
  it.each<[string, number, string | null]>([
    ["finché c'è spazio tace", 900, null],
    ["vicino al limite conta", 901, "901 di 1000 caratteri"],
    ["al limite non si perde niente", 1000, "1000 di 1000 caratteri"],
    ["oltre dice quanto si perde: uno", 1001, "Testo troppo lungo: l'ultimo carattere non si salva."],
    ["oltre dice quanto si perde: tanti", 1500, "Testo troppo lungo: gli ultimi 500 caratteri non si salvano."],
  ])("%s (%i)", (_nome, quanti, testo) => {
    const { container } = render(<ContatoreTesto testo={"a".repeat(quanti)} max={1000} />);
    expect(container.textContent || null).toBe(testo);
    // Solo quello che si perde va detto a voce: contare a ogni tasto disturberebbe chi usa un lettore di schermo.
    expect(avviso() !== null).toBe(quanti > 1000);
  });
  it("gli spazi in testa e in coda non contano: il server li toglie", () => {
    const { container } = render(<ContatoreTesto testo={`   ${"a".repeat(1000)}   `} max={1000} />);
    expect(container.textContent).toBe("1000 di 1000 caratteri");
  });
});

describe("nella finestra di modifica", () => {
  const vista = (note: string | null) => render(
    <DettaglioIntervento
      aperto onChiudi={vi.fn()} giorno="2027-01-12" fasi={[]} merce={[]} avvisi={[]} capoCommessa={null} fineLavori={null} squadre={[]}
      i={{ id: "i", tipo: "commessa", orderId: "o", codice: "C", titolo: "Via Tigli", indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note } as Intervento}
      commessa={undefined} personaDi={new Map()} mezzoDi={new Map()} esternoDi={new Map()} squadraDellaPersona={new Map()} assenti={new Set()} senzaDocumenti={new Set()} visti={{}}
      onCambia={vi.fn()} onTogliRisorsa={vi.fn()} onTogli={vi.fn()} onDuplica={vi.fn()} onFisso={vi.fn()} onSalvaSquadra={vi.fn()}
    />,
  );
  it("una nota di 1500 caratteri avvisa; una breve no", () => {
    vista("n".repeat(1500));
    expect(screen.getByRole("textbox", { name: "Note dell'intervento" })).toHaveValue("n".repeat(1500));
    expect(avviso()).toBe("Testo troppo lungo: gli ultimi 500 caratteri non si salvano.");
    cleanup();
    vista("Chiavi dal portiere");
    expect(avviso()).toBeNull();
  });
});

describe("in un'attività nuova", () => {
  it("titolo di 400 e nota di 1500: si dice per ognuno, e il testo resta da accorciare", () => {
    const aggiungi = vi.fn();
    render(<NuovoInterventoLibero genere="altro" testo="" onAggiungi={aggiungi} onIndietro={vi.fn()} />);
    const titolo = screen.getByLabelText("Cosa fare"), note = screen.getByLabelText("Cosa sapere");
    fireEvent.change(titolo, { target: { value: "t".repeat(400) } });
    expect(avviso()).toBe("Testo troppo lungo: gli ultimi 100 caratteri non si salvano.");
    fireEvent.change(note, { target: { value: "n".repeat(1500) } });
    expect(screen.getAllByRole("status").map((x) => x.textContent)).toEqual([
      "Testo troppo lungo: gli ultimi 100 caratteri non si salvano.", "Testo troppo lungo: gli ultimi 500 caratteri non si salvano.",
    ]);
    expect(titolo).toHaveValue("t".repeat(400));
    fireEvent.change(titolo, { target: { value: "Ritiro piastrelle" } });
    fireEvent.change(note, { target: { value: "Bancale 3" } });
    expect(avviso()).toBeNull();
  });
});
