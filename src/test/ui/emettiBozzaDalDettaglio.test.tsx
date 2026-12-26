import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FatturaElettronicaPannello } from "@/components/fatturazione/FatturaElettronicaPannello";
import sorgenteDettaglio from "@/pages/azienda/fatturazione/DocumentoDetail.tsx?raw";
import type { ReactNode } from "react";
import type { DocumentoFiscale } from "@/types/fatturazione";

/**
 * Emettere una bozza dal dettaglio del documento (12/10/2026).
 *
 * Chi apriva una bozza dal dettaglio trovava «Emetti» solo dentro la modifica.
 * Ora l'azione sta anche sul dettaglio e nel riquadro «Stato fattura elettronica»,
 * dove i passi la descrivono: assegna il numero definitivo e porta la fattura a
 * «Da inviare allo SDI». Proforma e preventivo hanno il loro flusso e non la vedono.
 */

const doc = (x: Record<string, unknown>) =>
  ({ numero: "1", sdi_errori: [], ...x }) as unknown as DocumentoFiscale;
const noop = () => {};

/**
 * Il riquadro adesso contiene AvvisoNumerazione, che legge col react-query: senza il
 * Provider il test muore con «No QueryClient set» (16/11/2026).
 */
const conQuery = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

// Il pannello conta giorni di calendario locali, mentre le date della fixture
// usano ISO UTC: a mezzogiorno coincidono anche nei runner UTC ed Europe/Rome.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("FatturaElettronicaPannello: «Emetti» per una bozza", () => {
  it("una bozza col gancio onEmetti mostra «Emetti» e chiede conferma prima di assegnare il numero", async () => {
    const onEmetti = vi.fn();
    render(
      conQuery(<FatturaElettronicaPannello
        doc={doc({ tipo: "fattura", stato: "bozza", numero: "Bozza TEST0001" })}
        azienda={null}
        tipoLabel="Fattura"
        onEsportaXml={noop}
        onEmetti={onEmetti}
      />),
    );

    // Il riquadro dice che è una bozza modificabile ed espone «Emetti».
    expect(screen.getByText(/Non è ancora stata emessa/)).toBeInTheDocument();
    const emetti = screen.getByRole("button", { name: "Emetti" });
    // Prima si emette: «Invia allo SDI» non c'è ancora.
    expect(screen.queryByRole("button", { name: /Invia allo SDI/ })).not.toBeInTheDocument();

    // La conferma avverte che il numero definitivo è assegnato adesso, senza ritorno.
    fireEvent.click(emetti);
    expect(await screen.findByText(/numero definitivo/i)).toBeInTheDocument();
    // Dal 01/12/2026 la data si sceglie lì: oggi se non la si cambia.
    expect(screen.getByText(/la data è quella qui sotto, oggi se non la cambi/)).toBeInTheDocument();
    expect(screen.getByTestId("data-emissione-scelta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Emetti documento" }));
    expect(onEmetti).toHaveBeenCalledTimes(1);
    // La data scelta arriva a chi emette: senza, il documento prenderebbe oggi.
    expect(onEmetti).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it("senza il gancio onEmetti il riquadro resta com'era: nessun pulsante «Emetti»", () => {
    render(
      conQuery(<FatturaElettronicaPannello
        doc={doc({ tipo: "fattura", stato: "bozza" })}
        azienda={null}
        tipoLabel="Fattura"
        onEsportaXml={noop}
      />),
    );
    expect(screen.queryByRole("button", { name: "Emetti" })).not.toBeInTheDocument();
  });

  it("una volta emessa (da inviare allo SDI) compare «Invia allo SDI» e non più «Emetti»", () => {
    // Anche passando onEmetti, lo stato comanda: a documento emesso tocca l'invio.
    render(
      conQuery(<FatturaElettronicaPannello
        doc={doc({ tipo: "fattura", stato: "emessa" })}
        azienda={null}
        tipoLabel="Fattura"
        onEsportaXml={noop}
        onInvia={noop}
        onEmetti={noop}
      />),
    );
    expect(screen.getByRole("button", { name: /Invia allo SDI/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Emetti" })).not.toBeInTheDocument();
  });
});

describe("DocumentoDetail: l'azione «Emetti» sul dettaglio", () => {
  it("riusa useEmittiDocumento e rilegge il documento a emissione riuscita", () => {
    expect(sorgenteDettaglio).toContain("useEmittiDocumento");
    expect(sorgenteDettaglio).toContain("emittiMutation.mutate({ id: doc.id, data: data ?? null }, { onSuccess: () => { void refetch(); } })");
  });

  it("mostra «Emetti» solo per una bozza SDI nativa, mai per fatturazione esterna, proforma o preventivo", () => {
    expect(sorgenteDettaglio).toContain(
      'const canEmettere = !fatturazioneEsterna && (!billing.scoped||billing.emit) && doc.stato === "bozza" && TIPI_SDI.includes(doc.tipo) && !isProforma && !isPreventivo;',
    );
  });

  it("porta il gancio «Emetti» anche nel riquadro «Stato fattura elettronica»", () => {
    expect(sorgenteDettaglio).toContain("onEmetti={canEmettere ? handleEmetti : undefined}");
    expect(sorgenteDettaglio).toContain("isEmitting={emittiMutation.isPending}");
  });
});

/**
 * Emessa ma non ancora partita: quanti giorni restano dei 12 dalla data del
 * documento (01/12/2026). Oltre il termine si manda lo stesso, e il riquadro
 * non aggiunge altro.
 */
describe("Giorni per mandarla allo SDI", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());
  const giorniFa = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const daInviare = (data: string) =>
    doc({ tipo: "fattura", stato: "emessa", numero: "FPR 74/26", data_emissione: data, sdi_stato: null });

  it("una fattura di ieri: restano 11 giorni", () => {
    render(conQuery(<FatturaElettronicaPannello doc={daInviare(giorniFa(1))} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    expect(screen.getByTestId("giorni-per-sdi")).toHaveTextContent("Restano 11 giorni per mandarla allo SDI");
  });

  it("dopo mezzanotte conta la data locale del documento, non il giorno UTC", () => {
    vi.setSystemTime(new Date(2026, 11, 3, 0, 30));
    render(conQuery(<FatturaElettronicaPannello doc={daInviare("2026-12-02")} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    expect(screen.getByTestId("giorni-per-sdi")).toHaveTextContent("Restano 11 giorni per mandarla allo SDI");
  });

  it("il dodicesimo giorno lo dice", () => {
    render(conQuery(<FatturaElettronicaPannello doc={daInviare(giorniFa(12))} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    expect(screen.getByTestId("giorni-per-sdi")).toHaveTextContent("Oggi è l'ultimo dei 12 giorni");
  });

  it("oltre il termine: si può inviare lo stesso, e nient'altro", () => {
    render(conQuery(<FatturaElettronicaPannello doc={daInviare(giorniFa(15))} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    const riga = screen.getByTestId("giorni-per-sdi");
    expect(riga).toHaveTextContent("sono passati da 3 giorni: si può inviare lo stesso");
    expect(riga.textContent).not.toMatch(/sanzion|multa|tardiv/i);
  });

  it.each([
    ["2026-12-02T23:30:00", 12],
    ["2026-12-03T00:30:00", 11],
  ] as const)("usa il giorno del browser anche a cavallo della mezzanotte: %s", (now, remaining) => {
    vi.setSystemTime(new Date(now));
    render(conQuery(<FatturaElettronicaPannello doc={daInviare("2026-12-02")} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    expect(screen.getByTestId("giorni-per-sdi")).toHaveTextContent(`Restano ${remaining} giorni per mandarla allo SDI`);
  });

  it("una bozza non ha ancora nessun conto alla rovescia", () => {
    render(conQuery(<FatturaElettronicaPannello doc={doc({ tipo: "fattura", stato: "bozza", numero: "Bozza TEST0001", data_emissione: giorniFa(1) })} azienda={null} tipoLabel="Fattura" onEsportaXml={noop} />));
    expect(screen.queryByTestId("giorni-per-sdi")).not.toBeInTheDocument();
  });
});
