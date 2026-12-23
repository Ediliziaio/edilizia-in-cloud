import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { dividiAziende, leggiDividiPer } from "@/components/admin/company/pipelineGroups";
import { afterEach, describe, expect, it } from "vitest";
import { CompanyPipelineView, type PipelineCompany } from "@/components/admin/company/CompanyPipelineView";

afterEach(cleanup);
const chiavi = (c: ReturnType<typeof dividiAziende>) => Object.fromEntries(c.map(x => [x.label, x.aziende.map(a => a.id).join()]));
const piano = { name: "Pro", price_monthly: 247 };
const azienda = (n: number, extra: Partial<PipelineCompany> = {}): PipelineCompany => ({
  id: `a${n}`, name: `Impresa ${n}`, status: "active", created_at: "2026-01-01T00:00:00Z", trial_ends_at: null, logo_url: null,
  subscription_plans: piano, payment_method: "bonifico", ...extra,
});
const mostra = (companies: PipelineCompany[], extra: { totale?: number; staff?: number | null } = {}) => render(
  <MemoryRouter><CompanyPipelineView companies={companies} totale={extra.totale ?? companies.length} healthScores={{ a1: { score: 20, health: "critical" } }}
    staff={() => (extra.staff === undefined ? 7 : extra.staff)} commesse={() => 3} accesso={() => <span>Oggi</span>}
    indirizzo={id => `/admin/aziende/${id}?list=q%3Dx`} azioni={c => <button>Azioni {c.name}</button>} /></MemoryRouter>);

describe("Clienti a colonne", () => {
  it("non mostra come incasso il prezzo di chi non paga", () => {
    mostra([azienda(1), azienda(2, { payment_method: "comped" }), azienda(3, { status: "trial", payment_method: "none" })]);
    const attivi = screen.getByRole("region", { name: "Attivo: 2 aziende" });
    expect(within(attivi).getByText(/^247,00/, { selector: "header span" })).toBeInTheDocument();
    expect(within(attivi).getByText("1 paga · 1 regalata · 1 da seguire")).toBeInTheDocument();
    expect(within(attivi).getByText("Regalato")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "In prova: 1 aziende" })).getByText("Non paga")).toBeInTheDocument();
  });
  it("la scheda porta al cliente ricordando l'elenco e ha le sue azioni", () => {
    mostra([azienda(1)], { staff: null });
    expect(screen.getByRole("link", { name: "Impresa 1" })).toHaveAttribute("href", "/admin/aziende/a1?list=q%3Dx");
    expect(screen.getByRole("button", { name: "Azioni Impresa 1" })).toBeInTheDocument();
    expect(screen.getByText("N/D")).toBeInTheDocument();
    expect(screen.getByText("Critico 20")).toBeInTheDocument();
  });
  it("con tante aziende le mostra a blocchi e dice se ne mancano", () => {
    const { container } = mostra(Array.from({ length: 45 }, (_, i) => azienda(i)), { totale: 1200 });
    expect(container.querySelectorAll("[data-scheda]")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 5" }));
    expect(container.querySelectorAll("[data-scheda]")).toHaveLength(45);
    expect(screen.getByRole("note")).toHaveTextContent("45 aziende di 1200");
  });
  it("divide per salute, incasso, piano e ultimo accesso senza inventare", () => {
    const oggi = new Date("2026-12-22T12:00:00Z");
    const tutte = [azienda(1), azienda(2, { payment_method: "comped", subscription_plans: { name: "Top", price_monthly: 547 } }), azienda(3, { status: "trial", subscription_plans: null })];
    const dati = { salute: { a1: { health: "critical" } }, accessi: { a1: "2026-12-22T08:00:00Z", a2: "2026-11-01T08:00:00Z" } };
    expect(chiavi(dividiAziende(tutte, "salute", dati, oggi))).toEqual({ Critico: "a1", "Senza voto": "a2,a3" });
    expect(chiavi(dividiAziende(tutte, "incasso", dati, oggi))).toEqual({ Paga: "a1", Regalato: "a2", "In prova": "a3" });
    expect(dividiAziende(tutte, "piano", dati, oggi).map(c => c.label)).toEqual(["Top", "Pro", "Senza piano"]);
    expect(chiavi(dividiAziende(tutte, "accesso", dati, oggi))).toEqual({ Oggi: "a1", "Oltre 30 giorni": "a2", "Mai entrate": "a3" });
    // Accessi non ancora letti: non sono aziende «mai entrate».
    expect(chiavi(dividiAziende(tutte, "accesso", { ...dati, accessi: null }, oggi))).toEqual({ "Dato non disponibile": "a1,a2,a3" });
    expect(leggiDividiPer("boh")).toBe("stato");
  });
  it("non disegna colonne vuote", () => {
    mostra([azienda(1, { status: "trial" })]);
    expect(screen.getAllByRole("region")).toHaveLength(1);
  });
  it("uno stato sconosciuto finisce in Altro", () => {
    mostra([azienda(1, { status: "boh" })]);
    expect(screen.getByRole("region", { name: "Altro: 1 aziende" })).toBeInTheDocument();
  });
});
