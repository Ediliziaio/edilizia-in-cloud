/** «Aggiorna attività»: lo stato si sceglie fra quelli veri dell'azienda, e ciò che non si tocca si legge «Non cambiare». */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TASK_STATUS_DEFINITIONS, normalizeTaskStatusDefinition } from "@/lib/taskStatuses";
import { ACTION_MAP } from "@/lib/flow-node-catalog";
import { riassuntoPasso } from "@/lib/automations/fraseAutomazione";

vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: [...DEFAULT_TASK_STATUS_DEFINITIONS, normalizeTaskStatusDefinition({ value: "custom_dal_cliente", label: "Dal cliente" })] }) }));
vi.mock("@/components/flow-builder/config-panels/VariablePicker", () => ({ VariablePicker: (): null => null }));
import { TaskConfigPanel } from "@/components/flow-builder/config-panels/TaskConfigPanel";
afterEach(cleanup);

const pannello = (config: Record<string, unknown>) => {
  const onChange = vi.fn();
  render(<TaskConfigPanel config={{ item_id: "aggiorna_task", ...config }} onChange={onChange} companyId="az" />);
  return onChange;
};
const apri = (nome: string) => fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "ArrowDown" });
const voci = () => screen.getAllByRole("option").map((o) => o.textContent);

describe("pannello «aggiorna attività»", () => {
  it("propone gli stati dell'azienda e scrive quello scelto", () => {
    const onChange = pannello({});
    apri("Nuovo stato");
    expect(voci()).toEqual(["Non cambiare", "Da fare", "In corso", "In revisione", "Fatta", "Dal cliente"]);
    fireEvent.click(screen.getByRole("option", { name: "Fatta" }));
    expect(onChange).toHaveBeenCalledWith("stato", "completata");
  });
  it("«Non cambiare» svuota il campo, e un passo mai toccato non mostra valori che non ha", () => {
    const onChange = pannello({ stato: "completata" });
    expect(screen.getByRole("combobox", { name: "Assegna a" }).textContent).toBe("Non cambiare");
    expect(screen.getByRole("combobox", { name: "Priorità" }).textContent).toBe("Non cambiare");
    expect(screen.getByRole("spinbutton", { name: "Scadenza (giorni)" })).toHaveValue(null);
    expect(onChange).not.toHaveBeenCalled();
    apri("Nuovo stato");
    fireEvent.click(screen.getByRole("option", { name: "Non cambiare" }));
    expect(onChange).toHaveBeenCalledWith("stato", "");
  });
  it("uno stato salvato che non esiste si vede com'è", () => {
    pannello({ stato: "completato" });
    expect(screen.getByRole("combobox", { name: "Nuovo stato" }).textContent).toBe("Completato (non più disponibile)");
  });
  it("il catalogo usa solo stati che le attività conoscono, e il disegno ne scrive il nome", () => {
    const veri = DEFAULT_TASK_STATUS_DEFINITIONS.map((s) => s.value);
    for (const o of ACTION_MAP.aggiorna_task.configSchema.find((c) => c.id === "stato")!.options!) expect(veri).toContain(o.value);
    const t = (s: string) => s;
    const passo = (stato: string) => riassuntoPasso({ id: "x", node_type: "action", label: null, config_json: { item_id: "aggiorna_task", stato } } as never, t as never);
    expect(passo("completata")).toBe("Fatta");
    expect(passo("custom_dal_cliente")).toBe("Dal Cliente");
  });
});
