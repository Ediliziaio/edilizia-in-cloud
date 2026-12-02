import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { useState } from "react";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useQuoteInputHydration } from "@/hooks/useQuoteInputHydration";

afterEach(cleanup);
type Draft = { name: string; price: number | null };
function Form({ source }: { source: Draft | undefined }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  useQuoteInputHydration(source, draft => {
    if (!draft) return;
    setName(draft.name);
    setPrice(draft.price);
  });
  return <><input aria-label="Nome" value={name} onChange={event => setName(event.target.value)} /><output aria-label="Prezzo">{price === null ? "Da definire" : price}</output></>;
}

describe("quote input hydration", () => {
  it("adopts a cached quote on mount and preserves confirmed zero", () => {
    render(<Form source={{ name: "Voce esistente", price: 0 }} />);
    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("Voce esistente");
    expect(screen.getByLabelText("Prezzo")).toHaveTextContent("0");
  });
  it("adopts asynchronously loaded data without reapplying it over manual edits", () => {
    const source: Draft = { name: "Da archivio", price: null };
    const view = render(<Form source={undefined} />);
    view.rerender(<Form source={source} />);
    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("Da archivio");
    expect(screen.getByLabelText("Prezzo")).toHaveTextContent("Da definire");
    fireEvent.change(screen.getByRole("textbox", { name: "Nome" }), { target: { value: "Modifica locale" } });
    view.rerender(<Form source={source} />);
    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("Modifica locale");
    view.rerender(<Form source={{ name: "Altro preventivo", price: 42 }} />);
    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("Altro preventivo");
    expect(screen.getByLabelText("Prezzo")).toHaveTextContent("42");
  });
});


it("a late URL contact response cannot overwrite a manually selected customer", () => {
  const file = "src/pages/azienda/marketing/QuoteBuilder.tsx";
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "useQuoteInputHydration"
      && node.arguments[0]?.getText(source) === "prefillContact") callback = node.arguments[1];
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!callback) throw new Error("Missing URL contact adoption callback");
  const code = ts.transpileModule(`(${callback.getText(source)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const applyContact = vi.fn();
  const contact = { id: "url-contact" };
  const contexts: Array<{ customerIdScelto: string | undefined; contactId: string | null }> = [
    { customerIdScelto: "manually-selected-customer", contactId: null },
    { customerIdScelto: undefined, contactId: "manually-selected-contact" },
  ];
  for (const context of contexts) {
    const adopt = vm.runInNewContext(code, { ...context, isEdit: false, applyContact }) as (value: typeof contact) => void;
    adopt(contact);
  }
  expect(applyContact).not.toHaveBeenCalled();
  const initialAdopt = vm.runInNewContext(code, { customerIdScelto: undefined, contactId: null, isEdit: false, applyContact }) as (value: typeof contact) => void;
  initialAdopt(contact);
  expect(applyContact).toHaveBeenCalledExactlyOnceWith(contact);
});
