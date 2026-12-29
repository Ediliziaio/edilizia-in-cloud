import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkflowNodeSearch } from "@/components/flow-builder/panels/WorkflowNodeSearch";

const lingua = vi.hoisted(() => ({ tradotta: false }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (testo: string) => lingua.tradotta && testo === "Aspetta" ? "Wait" : testo,
}));

function apri(tradotta = false) {
  lingua.tradotta = tradotta;
  const onFocusNode = vi.fn();
  const posizione = { position: { x: 0, y: 0 } };
  const data = { itemId: "attendi", label: "Attendi" };
  render(<WorkflowNodeSearch onFocusNode={onFocusNode} nodes={[
    { ...posizione, id: "n-123", type: "delay", data },
    { ...posizione, id: "n-456", type: "delay", data: { ...data, label: "Caffè" } },
    { ...posizione, id: "fine", type: "end", data },
    { ...posizione, id: "vuoto", type: "delay", data: { ...data, isEmpty: true } },
  ]} />);
  return {
    onFocusNode,
    cerca: (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } }),
  };
}

describe("Ricerca dei passi nel flusso", () => {
  it("trova Aspetta anche come sottotitolo e apre il passo scelto", () => {
    const { cerca, onFocusNode } = apri();
    cerca(" ASPETTA ");
    expect(screen.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Aspetta" }));
    expect(onFocusNode).toHaveBeenCalledWith("n-123");
  });

  it("cerca il tipo mostrato nella lingua attiva", () => {
    apri(true).cerca("wait");
    expect(screen.getAllByRole("button", { name: /Wait/ })).toHaveLength(2);
  });

  it("conserva nome, etichetta originale, descrizione, ID ed esclusioni", () => {
    const { cerca } = apri();
    cerca("caffe");
    expect(screen.getByRole("button")).toHaveTextContent("Caffè");
    cerca("n-123");
    expect(screen.getByRole("button")).toHaveTextContent("Aspetta");
    for (const termine of ["Attendi", "mette in pausa", ""]) {
      cerca(termine);
      expect(screen.getAllByRole("button")).toHaveLength(2);
    }
    cerca("inesistente");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
