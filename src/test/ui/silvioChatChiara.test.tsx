import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SilvioEsempi } from "@/components/silvio/SilvioEsempi";
import { SilvioErroreInvio } from "@/components/silvio/SilvioErroreInvio";
import { SilvioActionSummary } from "@/components/silvio/SilvioActionSummary";
import { ChatMarkdown } from "@/components/ui/ChatMarkdown";
import { erroreConCodice, erroreDefinitivo, humanizeSilvioError } from "@/lib/silvio/erroreLeggibile";
import type { SilvioPageContext } from "@/hooks/useSilvioPageContext";

afterEach(cleanup);
const t = ((testo: string) => testo) as Parameters<typeof humanizeSilvioError>[1];
const premuta = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);

describe("esempi della chat con Silvio", () => {
  it("parte dall'area della pagina e il clic consegna la domanda, senza inviarla", () => {
    const scegli = vi.fn();
    render(<MemoryRouter initialEntries={["/azienda/fatturazione"]}><SilvioEsempi onScegli={scegli} /></MemoryRouter>);
    expect(premuta()).toEqual(["Cassa"]);
    fireEvent.click(screen.getByRole("button", { name: "Commesse" }));
    fireEvent.click(screen.getByRole("button", { name: "Quali commesse sono in perdita?" }));
    expect(scegli).toHaveBeenCalledExactlyOnceWith("Quali commesse sono in perdita?");
  });
  it("con una commessa aperta la prima linguetta è «Questa pagina»", () => {
    const context = { entity_type: "order", entity_id: "x", route_label: "Commessa" } as SilvioPageContext;
    render(<MemoryRouter initialEntries={["/azienda/commesse/x"]}><SilvioEsempi context={context} onScegli={() => {}} /></MemoryRouter>);
    expect(premuta()).toEqual(["Questa pagina"]);
    expect(screen.getByRole("button", { name: "Quali costi mancano in questa commessa?" })).toBeTruthy();
  });
});

describe("errore di invio", () => {
  it("domanda già salvata: non si riprova alla cieca", () => {
    const riscrivi = vi.fn();
    render(<SilvioErroreInvio errore={{ messaggio: "Errore", testo: "Chi mi deve pagare?", salvata: true }} onRiscrivi={riscrivi} onChiudi={() => {}} />);
    expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rimetti la domanda nel campo" }));
    expect(riscrivi).toHaveBeenCalledWith("Chi mi deve pagare?");
  });
  it("senza permesso non consiglia di aspettare e rimandare", () => {
    expect(erroreDefinitivo("Edge Function returned a non-2xx status code (403)")).toBe(true);
    expect(erroreDefinitivo("Edge Function returned a non-2xx status code (500)")).toBe(false);
    render(<SilvioErroreInvio errore={{ messaggio: "Errore", testo: "x", salvata: true, definitivo: true }} onRiscrivi={() => {}} onChiudi={() => {}} />);
    expect(screen.queryByRole("button", { name: "Rimetti la domanda nel campo" })).toBeNull();
    expect(screen.getByText("La domanda resta salvata qui sopra.")).toBeTruthy();
  });
  it("domanda non partita: si può riprovare", () => {
    const riprova = vi.fn();
    render(<SilvioErroreInvio errore={{ messaggio: "Errore", testo: "x", salvata: false }} onRiprova={riprova} onRiscrivi={() => {}} onChiudi={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(riprova).toHaveBeenCalledOnce();
  });
  it("il messaggio inglese di supabase-js diventa leggibile, col motivo", () => {
    const base = "Edge Function returned a non-2xx status code";
    expect(humanizeSilvioError(base, t)).toBe("Silvio non è riuscito a rispondere.");
    expect(humanizeSilvioError(erroreConCodice({ message: base, context: { status: 429 } }), t)).toContain("Troppe domande");
    expect(humanizeSilvioError(erroreConCodice({ message: base, context: { status: 402 } }), t)).toMatch(/credit/i);
  });
});

describe("azioni e risposte", () => {
  it.each([
    ["mark_payment_received", "Se confermi, la rata risulta pagata con la data di oggi. Non viene inviato niente."],
    ["generic_email", "Se confermi, l’email qui sotto parte subito."],
  ])("%s dice cosa succede confermando", (tipo, frase) => {
    render(<SilvioActionSummary actionType={tipo} payload={{ to: "a@b.example", subject: "Prova", body: "Ciao" }} />);
    expect(screen.getByText(frase)).toBeTruthy();
  });
  it("un link interno si apre nella stessa scheda, uno esterno in una nuova", () => {
    render(<MemoryRouter><ChatMarkdown content={"[Commessa](/azienda/commesse/1) e [Sito](https://example.com)"} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /Commessa/ }).getAttribute("target")).toBeNull();
    expect(screen.getByRole("link", { name: /Sito/ }).getAttribute("target")).toBe("_blank");
  });
});
