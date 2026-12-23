import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinestraLavoro } from "@/components/attivita/FinestraLavoro";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { TaskStatusSettingsDialog } from "@/components/tasks/TaskStatusSettingsDialog";
import { DEFAULT_TASK_STATUS_DEFINITIONS, type TaskStatusDefinition } from "@/lib/taskStatuses";

const avvisi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: avvisi }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, a?: Record<string, unknown>) => s.replace(/\{([^}]+)\}/g, (_, k) => String(a?.[k] ?? k)),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Stati delle attività", () => {
  const validare: TaskStatusDefinition = { value: "custom_da_validare", label: "Da validare", stage: "active", tone: "violet", order: 90 };
  const stati = [...DEFAULT_TASK_STATUS_DEFINITIONS, validare];
  function monta(extra: Partial<Parameters<typeof TaskStatusSettingsDialog>[0]> = {}) {
    const props = { open: true, onOpenChange: vi.fn(), statuses: stati, onSave: vi.fn(async () => {}), onReset: vi.fn(async () => {}), ...extra };
    const nodo = (p = props) => <ConfirmProvider><TaskStatusSettingsDialog {...p} /></ConfirmProvider>;
    const vista = render(nodo());
    return { ...props, aggiorna: () => vista.rerender(nodo({ ...props, statuses: stati.map(s => ({ ...s })) })) };
  }
  const nomi = () => screen.getAllByRole("textbox", { name: "Nome" }).map(campo => (campo as HTMLInputElement).value);

  it("segue l’ordine del lavoro e si eliminano solo gli stati aggiunti", () => {
    monta();
    expect(nomi()).toEqual(["In attesa", "Da fare", "In corso", "Da validare", "In revisione", "Fatta"]);
    expect(screen.getAllByRole("button", { name: /^Elimina / })).toHaveLength(1);
  });
  it("quello che si sta scrivendo resta quando gli stati si rileggono da soli", () => {
    const { aggiorna } = monta();
    fireEvent.change(screen.getByDisplayValue("Da validare"), { target: { value: "Da controllare" } });
    aggiorna();
    expect(screen.getByDisplayValue("Da controllare")).toBeInTheDocument();
  });
  it("salva anche il nome scritto e non ancora aggiunto, poi chiude", async () => {
    const { onSave, onOpenChange } = monta();
    fireEvent.change(screen.getByRole("textbox", { name: "Nuovo stato" }), { target: { value: "Attesa cliente" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const salvati = (vi.mocked(onSave).mock.calls as unknown as [TaskStatusDefinition[]][])[0][0];
    expect(salvati.map(s => [s.label, s.stage, s.order])).toContainEqual(["Attesa cliente", "active", 50]);
    expect(avvisi.success).toHaveBeenCalledOnce();
  });
  it("se il salvataggio non riesce la finestra resta aperta con i nomi scritti", async () => {
    const { onOpenChange } = monta({ onSave: vi.fn(async () => { throw new Error("rete"); }) });
    fireEvent.change(screen.getByDisplayValue("Da validare"), { target: { value: "Da controllare" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(avvisi.error).toHaveBeenCalledOnce());
    expect(avvisi.success).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("Da controllare")).toBeEnabled();
  });
  it("non lascia salvare uno stato senza nome", () => {
    monta();
    fireEvent.change(screen.getByDisplayValue("Da validare"), { target: { value: " " } });
    expect(screen.getByRole("status")).toHaveTextContent("Scrivi il nome di ogni stato.");
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  });
  it("chiede conferma prima di ripristinare e prima di uscire senza salvare", async () => {
    const { onReset, onOpenChange } = monta();
    fireEvent.click(screen.getByRole("button", { name: "Ripristina" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onReset).not.toHaveBeenCalled();
    fireEvent.change(screen.getByDisplayValue("Da validare"), { target: { value: "Altro" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const domanda = await screen.findByRole("alertdialog");
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(within(domanda).getByRole("button", { name: "Esci senza salvare" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe("Il fuoco torna a chi ha aperto", () => {
  function Prova() {
    const [aperta, setAperta] = useState<"no" | "giorno" | "scheda">("no");
    return <>
      <button onClick={() => setAperta("giorno")}>Riga</button>
      {aperta === "giorno" && <FinestraLavoro key="giorno" titolo="Giorno" chiudi={() => setAperta("no")}><button onClick={() => setAperta("scheda")}>Attività</button></FinestraLavoro>}
      {aperta === "scheda" && <FinestraLavoro key="scheda" titolo="Scheda" chiudi={() => setAperta("no")}><p>Dettaglio</p></FinestraLavoro>}
    </>;
  }
  const apri = async (nome: string) => {
    const pulsante = screen.getByRole("button", { name: nome });
    act(() => pulsante.focus());
    fireEvent.click(pulsante);
  };
  it("anche quando la finestra di mezzo non c’è più", async () => {
    render(<Prova />);
    await apri("Riga");
    await screen.findByRole("dialog", { name: "Giorno" });
    await apri("Attività");
    await screen.findByRole("dialog", { name: "Scheda" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: "Riga" })).toHaveFocus());
  });
});
