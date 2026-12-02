import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HrAnagraficheControllo } from "@/components/personale/HrAnagraficheControllo";
import { analizzaAnagraficheHr, type AnalisiAnagraficheHr, type ProfiloControlloHr } from "@/lib/personale/hrAnagraficheControllo";
import { carattereControlloCF } from "../../../supabase/functions/_shared/italianFiscalValidation";

const mock = vi.hoisted(() => ({ useControllo: vi.fn(), refetch: vi.fn() }));
vi.mock("@/hooks/useHrAnagraficheControllo", () => ({ useHrAnagraficheControllo: mock.useControllo }));

const cf = (prefix: string) => prefix + carattereControlloCF(prefix);
function profilo(id: string, cognome: string, extra: Partial<ProfiloControlloHr> = {}): ProfiloControlloHr {
  return {
    id, company_id: "demo", nome: "Sofía", cognome,
    employee_id: null, matricola: null, codice_fiscale: null,
    data_assunzione: null, data_cessazione: null, attivo: null,
    ...extra,
  };
}

function fixture() {
  return [
    profilo("conflict-a", "Conflitti", { employee_id: "dip-a", codice_fiscale: cf("TSTNNA90A41H501"), matricola: "D-54", attivo: false }),
    profilo("conflict-b", "Conflitti", { employee_id: "dip-a", codice_fiscale: cf("TSTNNA90A42H501"), reparto: "Contabilità" }),
    profilo("distinct-a", "Distinte", { codice_fiscale: cf("TSTNNA90A43H501") }),
    profilo("distinct-b", "Distinte", { codice_fiscale: cf("TSTNNA90A44H501") }),
    profilo("historic-a", "Storiche", {
      employee_id: "dip-b", data_assunzione: "2020-01-02", data_cessazione: "2020-12-31", attivo: false,
    }),
    profilo("historic-b", "Storiche", {
      employee_id: "dip-b", data_assunzione: "2021-01-02", data_cessazione: "2022-12-31", attivo: false,
    }),
    profilo("unknown-a", "Omonime"),
    profilo("unknown-b", "Omonime"),
  ];
}

interface RispostaControllo {
  allowed: boolean;
  permissionsLoading: boolean;
  companyId: string;
  data: (AnalisiAnagraficheHr & { companyId: string; userId: string }) | undefined;
  query: { isError: boolean; refetch: typeof mock.refetch };
}

function risposta(rows = fixture()): RispostaControllo {
  return {
    allowed: true, permissionsLoading: false, companyId: "demo",
    data: { companyId: "demo", userId: "user", ...analizzaAnagraficheHr("demo", rows) },
    query: { isError: false, refetch: mock.refetch },
  };
}

function Posizione() {
  const { pathname, search } = useLocation();
  return <output aria-label="Rotta attuale">{pathname}{search}</output>;
}

function mount() {
  const onClose = vi.fn();
  const element = <MemoryRouter initialEntries={["/azienda/personale?tab=presenze"]}>
    <HrAnagraficheControllo onClose={onClose} />
    <Posizione />
  </MemoryRouter>;
  const view = render(element);
  return { ...view, onClose, refresh: () => view.rerender(<MemoryRouter><HrAnagraficheControllo onClose={onClose} /><Posizione /></MemoryRouter>) };
}

function riepilogoGruppo(nome: string) {
  return screen.getByText(nome, { selector: "summary > span:first-child" }).closest("summary")!;
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.useControllo.mockReturnValue(risposta());
});
afterEach(cleanup);

describe("Controllo anagrafiche", () => {
  it("distingue conflitti, dati da completare, omonime distinte e rapporti storici nei filtri", () => {
    mount();
    expect(screen.getByRole("button", { name: "Da approfondire" })).toHaveAttribute("aria-pressed", "true");
    expect(within(riepilogoGruppo("Sofía Omonime")).getByText("Dati da completare")).toBeVisible();
    expect(screen.queryByText("Sofía Distinte", { selector: "summary > span:first-child" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Storici" }));
    expect(within(screen.getAllByText("Sofía Storiche", { selector: "summary > span:first-child" })[0].closest("summary")!)
      .getByText("Rapporti storici compatibili")).toBeVisible();
    expect(screen.queryByText("Sofía Omonime", { selector: "summary > span:first-child" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Tutti" }));
    expect(within(riepilogoGruppo("Sofía Distinte")).getByText("Identificativi diversi")).toBeVisible();
    expect(screen.getAllByText("Collegamenti da verificare", { selector: "summary > span" }).length).toBeGreaterThan(0);

    const search = screen.getByRole("textbox", { name: "Cerca nel controllo anagrafiche" });
    fireEvent.change(search, { target: { value: "sofia distinte" } });
    expect(riepilogoGruppo("Sofía Distinte")).toBeVisible();
    expect(screen.queryByText("Sofía Omonime", { selector: "summary > span:first-child" })).toBeNull();
    fireEvent.change(search, { target: { value: "D-54" } });
    expect(screen.queryByText("Sofía Distinte", { selector: "summary > span:first-child" })).toBeNull();
    expect(screen.getAllByText("Sofía Conflitti", { selector: "summary > span:first-child" }).length).toBeGreaterThan(0);
    fireEvent.change(search, { target: { value: "nessuna occorrenza" } });
    expect(screen.getByText("Nessun gruppo corrisponde ai filtri.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti i confronti" }));
    expect(search).toHaveValue("");
    expect(riepilogoGruppo("Sofía Distinte")).toBeVisible();
  });

  it("mostra l'evidenza e distingue stato sconosciuto da inattivo, aprendo la scheda per ID", () => {
    const { onClose } = mount();
    const summaries = screen.getAllByText("Sofía Conflitti", { selector: "summary > span:first-child" });
    const summary = summaries[0].closest("summary")!;
    const confronto = summary.closest("details")!;
    expect(confronto).not.toHaveAttribute("open");
    fireEvent.click(summary);
    expect(confronto).toHaveAttribute("open");
    expect(within(confronto).getAllByText(/Gli identificativi sono in conflitto/).every(e => e.textContent?.includes("Profili 1 e 2"))).toBe(true);

    const [prima, seconda] = within(confronto).getAllByRole("article");
    expect(within(prima).getByText("Inattivo")).toBeVisible();
    expect(within(seconda).getByText("Da verificare")).toBeVisible();
    expect(within(seconda).queryByText("Inattivo")).toBeNull();
    expect(within(seconda).getByText("Contabilità")).toBeVisible();
    expect(within(seconda).getAllByText("Non indicata")).toHaveLength(2);
    const link = within(seconda).getByRole("link", { name: "Apri profilo 2: Sofía Conflitti" });
    const destinazione = "/azienda/personale?tab=profili&hr_profilo=conflict-b";
    expect(link).toHaveAttribute("href", destinazione);
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Rotta attuale")).toHaveTextContent(destinazione);
  });

  it("dichiara quante coppie sono state esaminate in un confronto parziale", () => {
    mock.useControllo.mockReturnValue(risposta(Array.from({ length: 11 }, (_, i) => profilo(`p-${i}`, "Omonime"))));
    mount();
    const summary = riepilogoGruppo("Sofía Omonime");
    fireEvent.click(summary);
    const confronto = within(summary.closest("details")!);
    expect(confronto.getByText("Confronto parziale: mostrate 50 di 55 coppie.")).toBeVisible();
    expect(confronto.getAllByRole("article")).toHaveLength(11);
  });

  it("riunisce i riferimenti allo stesso insieme di profili in un solo confronto", () => {
    const codiceFiscale = cf("TSTNNA90A41H501");
    const collegamento = { codice_fiscale: codiceFiscale, employee_id: "dip-a" };
    mock.useControllo.mockReturnValue(risposta([
      profilo("p-1", "Omonime", collegamento),
      profilo("p-2", "Omonime", collegamento),
    ]));
    mount();
    const summary = riepilogoGruppo("Sofía Omonime");
    fireEvent.click(summary);
    const confronto = within(summary.closest("details")!);
    expect(within(summary).getByText("Dati da completare")).toBeVisible();
    expect(screen.getByText("Profili da confrontare").parentElement).toHaveTextContent(/Profili da confrontare\s*2/);
    expect(screen.getByText("Gruppi da approfondire").parentElement).toHaveTextContent(/Gruppi da approfondire\s*1/);
    expect(screen.getByRole("status")).toHaveTextContent("1 gruppi visualizzati");
    expect(confronto.getByText("Nome condiviso · Codice fiscale condiviso · Collegamento dipendente condiviso")).toBeVisible();
    expect(confronto.getByRole("listitem")).toHaveTextContent(/Codice fiscale coincidente e valido.*Collegamento alla stessa scheda dipendente/);
    expect(confronto.getAllByRole("article")).toHaveLength(2);
  });

  it("trova un gruppo digitando il cognome con apostrofo ASCII e senza accento", () => {
    mock.useControllo.mockReturnValue(risposta([
      profilo("p-1", "D’Àngelo"),
      profilo("p-2", "D ’ Angelo"),
    ]));
    mount();
    const search = screen.getByRole("textbox", { name: "Cerca nel controllo anagrafiche" });
    fireEvent.change(search, { target: { value: "sofia d'angelo" } });
    expect(screen.getByText(/Sofía D’Àngelo/, { selector: "summary > span:first-child" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("1 gruppi visualizzati");
  });

  it("mantiene distinti i confronti che condividono un solo profilo", () => {
    const codiceFiscale = cf("TSTNNA90A41H501");
    mock.useControllo.mockReturnValue(risposta([
      profilo("p-1", "Omonime", { codice_fiscale: codiceFiscale }),
      profilo("p-2", "Omonime"),
      profilo("p-3", "Distinte", { codice_fiscale: codiceFiscale }),
    ]));
    mount();
    expect(screen.getByRole("status")).toHaveTextContent("2 gruppi visualizzati");
    expect(screen.getByText("Profili da confrontare").parentElement).toHaveTextContent(/Profili da confrontare\s*3/);
    const dialog = screen.getByRole("dialog", { name: "Controllo anagrafiche" });
    expect(within(dialog).getAllByText("2 profili", { selector: "summary span span" })).toHaveLength(2);
    expect(within(dialog).queryByText("3 profili", { selector: "summary span span" })).toBeNull();
  });

  it("mostra attesa, errore e riprova e nasconde subito i risultati alla revoca", () => {
    const successo = risposta();
    const loading: RispostaControllo = { ...successo, data: undefined };
    mock.useControllo.mockReturnValue(loading);
    const { refresh } = mount();
    expect(screen.getByRole("status")).toHaveTextContent("Confronto delle anagrafiche in corso");
    mock.useControllo.mockReturnValue({ ...successo, query: { ...successo.query, isError: true } });
    refresh();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossibile completare il controllo");
    expect(screen.queryByText("Sofía Omonime", { selector: "summary > span:first-child" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(mock.refetch).toHaveBeenCalledOnce();

    mock.useControllo.mockReturnValue(successo);
    refresh();
    expect(riepilogoGruppo("Sofía Omonime")).toBeVisible();
    mock.useControllo.mockReturnValue({ ...successo, allowed: false, permissionsLoading: true });
    refresh();
    expect(screen.getByRole("status")).toHaveTextContent("Verifica dei permessi in corso");
    expect(screen.queryByText("Sofía Omonime", { selector: "summary > span:first-child" })).toBeNull();
    mock.useControllo.mockReturnValue({ ...successo, allowed: false });
    refresh();
    expect(screen.getByRole("status")).toHaveTextContent("non disponibile con i permessi attuali");
  });
});
