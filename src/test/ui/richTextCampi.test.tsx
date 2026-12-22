/** I campi nell'editor vero: si vedono col nome, si salvano come {{…}} (22/12/2026). */
import { createRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RichTextEditor, type RichTextEditorHandle } from "@/components/ui/rich-text-editor";
import { nomeDelSegnaposto } from "@/lib/condizioni/campi";

it("mostra il nome del campo e salva solo il segnaposto", async () => {
  const onChange = vi.fn(); const ref = createRef<RichTextEditorHandle>();
  render(<RichTextEditor ref={ref} value="<p>Per {{cliente.nome_completo}}.</p>" onChange={onChange} campi={nomeDelSegnaposto} />);
  expect(await screen.findByText("Nome del cliente")).toBeInTheDocument();
  act(() => ref.current?.insertContent("{{contratto.importo_penale}}"));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  const html = onChange.mock.calls.at(-1)![0] as string;
  expect(html).toContain("{{contratto.importo_penale}}");
  expect(html).toContain("{{cliente.nome_completo}}");
  expect(html).not.toContain("data-merge-field");
  expect(screen.getByText("Importo penale")).toBeInTheDocument();
});
