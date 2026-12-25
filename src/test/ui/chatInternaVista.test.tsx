import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { VistaMessaggi, type VistaMessaggiProps } from "@/components/chat/interna/VistaMessaggi";
import type { Message } from "@/components/chat/interna/tipi";

const msg = (n: number, sender = "luca"): Message => ({
  id: `m${n}`, channel_id: "c", company_id: "az", sender_id: sender, content: `Messaggio ${n}`,
  created_at: new Date(Date.UTC(2026, 11, 24, 9, n)).toISOString(), is_pinned: false, reactions: {},
} as unknown as Message);
const quando = (n: number) => msg(n).created_at;
const nulla = () => {};
const base: VistaMessaggiProps = {
  messaggi: [], pronti: true, errore: false, onRiprova: nulla, altriPrima: false, caricaPrima: nulla, caricandoPrima: false,
  inUscita: [], onRiprovaInvio: nulla, onEliminaInvio: nulla, io: "io",
  profili: new Map([["luca", { id: "luca", first_name: "Luca", last_name: "Marchetti", email: "" }]]),
  nomi: [], aDue: false, ultimaLettura: undefined, siLegge: true, onLetto: nulla, citati: new Map(), evidenziato: null,
  puoSegnareTutti: false, mostraCosti: false, vuota: <p>Vuota</p>,
  azioni: { onRispondi: nulla, onCopia: nulla, onFissa: nulla, onReazione: nulla, onElimina: nulla, onVai: nulla },
};

// jsdom non ha misure: 1000 di contenuto in una finestra di 300.
let altezza = 1000;
const originali = ["scrollHeight", "clientHeight"].map((k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)!] as const);
beforeEach(() => {
  altezza = 1000;
  Object.defineProperty(Element.prototype, "scrollHeight", { configurable: true, get: () => altezza });
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 300 });
});
afterEach(() => { cleanup(); for (const [k, d] of originali) Object.defineProperty(Element.prototype, k, d); });

describe("Colonna dei messaggi", () => {
  it("mentre si legge più su un messaggio nuovo non sposta la pagina, lo segnala e non è letto", () => {
    const onLetto = vi.fn();
    const props = { ...base, onLetto, messaggi: [msg(1), msg(2)], ultimaLettura: quando(2) };
    const { rerender } = render(<VistaMessaggi {...props} />);
    const colonna = screen.getByRole("log");
    act(() => { colonna.scrollTop = 200; fireEvent.scroll(colonna); });
    altezza = 1060;
    rerender(<VistaMessaggi {...props} messaggi={[...props.messaggi, msg(3)]} />);
    expect(colonna.scrollTop).toBe(200);
    expect(screen.getByRole("button", { name: "1 nuovo messaggio" })).toBeInTheDocument();
    expect(onLetto).not.toHaveBeenCalled();
    act(() => { colonna.scrollTop = 760; fireEvent.scroll(colonna); });
    expect(onLetto).toHaveBeenCalledWith(quando(3));
    expect(screen.queryByRole("button", { name: "1 nuovo messaggio" })).not.toBeInTheDocument();
  });

  it("aperta dal programma, o con l'elenco davanti, non segna letto", () => {
    altezza = 300; // sta tutto nella finestra
    const onLetto = vi.fn();
    const props: VistaMessaggiProps = { ...base, onLetto, messaggi: [msg(1)], ultimaLettura: null };
    const { rerender } = render(<VistaMessaggi {...props} siLegge={false} />);
    expect(onLetto).not.toHaveBeenCalled();
    rerender(<VistaMessaggi {...props} siLegge />);
    expect(onLetto).toHaveBeenCalledWith(quando(1));
  });

  it("i messaggi miei non fanno scrivere una lettura", () => {
    const onLetto = vi.fn();
    render(<VistaMessaggi {...base} onLetto={onLetto} messaggi={[msg(1, "io")]} ultimaLettura={null} />);
    expect(onLetto).not.toHaveBeenCalled();
  });

  it("mostra il giorno, il segno dei nuovi e un nome solo per messaggi vicini", () => {
    render(<VistaMessaggi {...base} messaggi={[msg(1), msg(2), msg(3)]} ultimaLettura={quando(1)} />);
    expect(screen.getAllByRole("separator").map((s) => s.getAttribute("aria-label"))).toContain("Nuovi messaggi");
    expect(screen.getAllByText("Luca Marchetti")).toHaveLength(2); // il segno apre un gruppo nuovo
  });

  it("un invio fallito si vede e si può riprovare", () => {
    const onRiprovaInvio = vi.fn();
    render(<VistaMessaggi {...base} messaggi={[msg(1)]} onRiprovaInvio={onRiprovaInvio} inUscita={[
      { id: "u1", canale: "c", companyId: "az", userId: "io", testo: "Non parte", rispostaA: null, file: null, nomeFile: null, allegato: null, stato: "fallito", creato: quando(4) },
    ]} />);
    expect(screen.getByText("Non inviato")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(onRiprovaInvio).toHaveBeenCalledWith("u1");
  });
});
