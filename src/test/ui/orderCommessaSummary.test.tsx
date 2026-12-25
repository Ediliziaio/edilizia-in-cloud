import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OrderStatusWorkflow } from "@/components/orders/OrderStatusWorkflow";
import { OrderCommessaSummary } from "@/components/orders/OrderCommessaSummary";
import type { ComponentProps } from "react";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const oggi = (giorno: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${giorno}T10:00:00`) });
const statuses = [{ id: "1", name: "Aperta", color: "#64748b", position: 0 }, { id: "2", name: "In corso", color: "#123456", position: 1 }];
const actions = () => ({ onOpenWork: vi.fn(), onOpenPlanning: vi.fn(), onOpenTasks: vi.fn() });
function mount(props: Partial<ComponentProps<typeof OrderCommessaSummary>> = {}) {
  const callbacks = actions();
  render(<OrderCommessaSummary {...callbacks} {...props} />);
  return callbacks;
}

describe("Riepilogo commessa condiviso", () => {
  it("il controllo dello stato sta nel riquadro «Stato commessa»; senza, il nome in sola lettura", () => {
    mount({ statusName: "In lavorazione" });
    expect(screen.getByText("In lavorazione")).toBeVisible();
    cleanup();
    mount({ statusName: "In lavorazione", statoControllo: <button>Cambia</button>, tempi: <span>In linea</span> });
    expect(screen.queryByText("In lavorazione")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cambia" })).toBeVisible();
    expect(screen.getByText("In linea")).toBeVisible();
  });
  it("non inventa avanzamento o date se non ci sono dati", () => {
    mount();
    expect(screen.getByText("Stato non impostato")).toBeVisible();
    expect(screen.getByText("Senza fasi")).toBeVisible();
    expect(screen.getByText("Da pianificare")).toBeVisible();
    expect(screen.getByText("Nessuna attività aperta")).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
  it("distingue l'avanzamento medio dal numero di fasi completate", () => {
    mount({ progress: { total: 10, done: 0, inCorso: 10, avgPct: 90 } });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");
    expect(screen.getByText("0/10 completate · 10 in corso")).toBeVisible();
  });
  it.each([
    [{ workStartDate: "2026-09-01", workEndDate: "2026-10-01" }, "Fine 1 ott 2026", "Inizio 1 set 2026"],
    [{ workStartDate: "2026-09-01" }, "Inizio 1 set 2026", "Fine non impostata"],
    [{ expectedDate: "2026-10-03" }, "Posa 3 ott 2026", "Inizio non impostato"],
    [{ workEndDate: "invalid" }, "Da pianificare", "Nessuna data impostata"],
  ])("rende le date senza confondere posa e fine lavori: %j", (dates, main, secondary) => {
    oggi("2026-08-20");
    mount(dates);
    expect(screen.getByText(main)).toBeVisible();
    expect(screen.getByText(secondary)).toBeVisible();
  });
  it("data di fine passata e lavori non finiti: scrive i giorni di ritardo al posto del 100%", () => {
    oggi("2026-12-23");
    const date = { workStartDate: "2026-12-14", workEndDate: "2026-12-17" };
    mount({ ...date, progress: { total: 3, done: 0, inCorso: 1, avgPct: 20 } });
    expect(screen.getByText("In ritardo di 6 giorni")).toBeVisible();
    expect(screen.getByText("Fine 17 dic 2026")).toBeVisible();
    expect(screen.queryByText("100%")).not.toBeInTheDocument();
    cleanup();
    mount({ workEndDate: "2026-12-22", progress: { total: 3, done: 0, inCorso: 1, avgPct: 20 } });
    expect(screen.getByText("In ritardo di 1 giorno")).toBeVisible();
    cleanup();
    mount({ workEndDate: "2026-12-23", progress: { total: 3, done: 0, inCorso: 1, avgPct: 20 } });
    expect(screen.queryByText(/In ritardo/)).not.toBeInTheDocument();
  });
  it.each([
    ["lavori finiti", { progress: { total: 3, done: 3, inCorso: 0, avgPct: 100 } }],
    ["commessa chiusa", { chiusa: true, progress: { total: 3, done: 0, inCorso: 1, avgPct: 20 } }],
    ["fasi non ancora lette", { progressLoading: true }],
    ["fasi non leggibili", { progressError: true }],
  ])("nessun ritardo scritto con %s", (_caso, props) => {
    oggi("2026-12-23");
    mount({ workStartDate: "2026-12-14", workEndDate: "2026-12-17", ...props });
    expect(screen.queryByText(/In ritardo/)).not.toBeInTheDocument();
    expect(screen.getByText("Fine 17 dic 2026")).toBeVisible();
  });
  it("senza attività aperte propone «Aggiungi attività» solo a chi può", () => {
    const onAddTask = vi.fn();
    const callbacks = mount({ onAddTask });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi attività" }));
    expect(onAddTask).toHaveBeenCalledOnce();
    expect(callbacks.onOpenTasks).not.toHaveBeenCalled();
    cleanup();
    const casi: Partial<ComponentProps<typeof OrderCommessaSummary>>[] = [{ taskLoading: true }, { taskError: true }, { nextTask: { title: "Sopralluogo", due_date: null } }];
    for (const stato of casi) {
      mount({ onAddTask, ...stato });
      expect(screen.queryByRole("button", { name: "Aggiungi attività" })).not.toBeInTheDocument();
      cleanup();
    }
  });
  it("evidenzia attività scaduta e assegnatario", () => {
    mount({ nextTask: { title: "Verifica misure", due_date: "2020-01-01", assigned: { first_name: "Mario", last_name: "Rossi" } } });
    expect(screen.getByText("Verifica misure")).toBeVisible();
    expect(screen.getByText("Scaduta il 1 gen 2020")).toBeVisible();
    expect(screen.getByText("Mario Rossi")).toBeVisible();
    expect(screen.getByRole("button", { name: "Apri attività della commessa" })).toHaveAttribute("title", "Verifica misure · Scaduta il 1 gen 2020 · Mario Rossi");
  });
  it("accetta un'attività senza scadenza", () => {
    mount({ nextTask: { title: "Sopralluogo", due_date: null } });
    expect(screen.getByText("Senza scadenza")).toBeVisible();
  });
  it.each([
    [{ taskLoading: true, progressLoading: true }, "Caricamento…"],
    [{ taskError: true, progressError: true }, "Dati non disponibili"],
  ])("distingue caricamento ed errore dallo stato vuoto", (state, label) => {
    mount(state);
    expect(screen.getAllByText(label)).toHaveLength(2);
    expect(screen.queryByText("Nessuna attività aperta")).not.toBeInTheDocument();
    expect(screen.queryByText("Senza fasi")).not.toBeInTheDocument();
  });
  it("le scorciatoie invocano solo la navigazione corrispondente", () => {
    const callbacks = mount();
    expect(callbacks.onOpenWork).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apri lavorazioni e squadra" }));
    fireEvent.click(screen.getByRole("button", { name: "Apri date e pianificazione" }));
    fireEvent.click(screen.getByRole("button", { name: "Apri attività della commessa" }));
    Object.values(callbacks).forEach(callback => expect(callback).toHaveBeenCalledTimes(1));
  });
});

describe("Stato nella fascia sottile", () => {
  it("senza stato dice cosa fare a chi può sceglierlo; agli altri solo che manca", () => {
    const mostra = (canEdit: boolean) => render(<MemoryRouter><OrderStatusWorkflow inFascia orderId="o1" statuses={statuses} currentStatusId={null} canEdit={canEdit} onStatusChange={vi.fn()} formatoData={(d) => d} /></MemoryRouter>);
    mostra(true);
    expect(screen.getByText("Scegli lo stato")).toBeVisible();
    cleanup();
    mostra(false);
    expect(screen.getByText("Stato non impostato")).toBeVisible();
    expect(screen.queryByText("Scegli lo stato")).not.toBeInTheDocument();
  });
  it("nome e fase su una riga; pipeline e barra restano fuori, il cambio stato c'è", () => {
    render(<MemoryRouter><OrderStatusWorkflow inFascia orderId="o1" statuses={statuses} currentStatusId="2" pipelineName="Principale" canEdit onStatusChange={vi.fn()} formatoData={(d) => d} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Stato commessa: In corso. Cambia stato" })).toBeVisible();
    expect(screen.getByText("Fase 2 di 2")).toBeVisible();
    expect(screen.queryByText(/Pipeline: Principale/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
