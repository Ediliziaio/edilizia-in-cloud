import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SurveyTemplateEditor } from "@/pages/azienda/impostazioni/SurveyTemplateEditor";
import type { TemplateSchema } from "@/types/surveys";

/** Editor dei modelli: riga del preventivo e limiti dei numeri si salvano (piano sopralluoghi, lotto 6). */
const s = vi.hoisted(() => ({ aggiorna: vi.fn(async () => undefined) }));
vi.mock("@/lib/api/surveys", () => ({ updateTemplate: (...a: unknown[]) => s.aggiorna(...(a as [])) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useSettingsDraftGuard", () => ({ useSettingsDraftGuard: () => () => true }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: ({ mutationFn, onSuccess }: { mutationFn: () => Promise<void>; onSuccess: () => void }) => ({ isPending: false, mutate: () => { void mutationFn().then(onSuccess); } }),
}));
afterEach(cleanup);

const schema = {
  version: 1, header_schema: [], general_required_photos: [], area_definition: { label: "Stanza", label_plural: "Stanze", fields: [] },
  element_types: [{ key: "finestra", label: "Finestra", label_plural: "Finestre", required_photos: [], sections: [{ key: "dati", label: "Dati", fields: [
    { key: "materiale", label: "Materiale", type: "select", options: [{ value: "pvc", label: "PVC" }] },
    { key: "larghezza", label: "Larghezza", type: "dimension", unit: "cm" },
    { key: "altezza", label: "Altezza", type: "dimension", unit: "cm" },
  ] }] }],
} as unknown as TemplateSchema;

it("la riga del preventivo parte da una proposta, si salva e segnala i campi inesistenti", async () => {
  render(<SurveyTemplateEditor templateId="t" initialName="Prova" initialDescription={null} initialCategory="infissi" initialAreaLabel="Stanza"
    initialAreaLabelPlural="Stanze" initialElementLabel="Elemento" initialSchema={schema} puoModificare onClose={vi.fn()} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Elementi/ }));
  fireEvent.click(screen.getByRole("tab", { name: /Elementi/ }));
  fireEvent.click(await screen.findByText("Finestra"));
  fireEvent.click(screen.getByRole("button", { name: "Imposta" }));
  const descrizione = screen.getByLabelText("Descrizione nel preventivo di Finestra") as HTMLInputElement;
  expect(descrizione.value).toBe("Finestra {materiale} {larghezza}x{altezza} cm");
  fireEvent.change(descrizione, { target: { value: "Finestra {materiale} {colore}" } });
  expect(screen.getByText(/Non sono campi di questo elemento: \{colore\}/)).toBeTruthy();
  fireEvent.change(descrizione, { target: { value: "Finestra {materiale} {larghezza}x{altezza} cm" } });
  fireEvent.click(screen.getByRole("button", { name: /Salva/ }));
  await waitFor(() => expect(s.aggiorna).toHaveBeenCalled());
  const salvato = (s.aggiorna.mock.calls[0] as unknown as [string, { schema: TemplateSchema }])[1].schema;
  expect(salvato.output_mapping?.estimate_lines?.finestra).toEqual({ description_template: "Finestra {materiale} {larghezza}x{altezza} cm", unit: "pz", quantity_field: "quantity" });
});

const apriEditor = () => {
  s.aggiorna.mockClear();
  render(<SurveyTemplateEditor templateId="t" initialName="Prova" initialDescription={null} initialCategory="infissi" initialAreaLabel="Stanza"
    initialAreaLabelPlural="Stanze" initialElementLabel="Infisso" initialSchema={schema} puoModificare onClose={vi.fn()} />);
};
const scheda = (nome: RegExp) => { fireEvent.mouseDown(screen.getByRole("tab", { name: nome })); fireEvent.click(screen.getByRole("tab", { name: nome })); };
const salvato = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Salva modello" }));
  await waitFor(() => expect(s.aggiorna).toHaveBeenCalled());
  return (s.aggiorna.mock.calls[0] as unknown as [string, Record<string, unknown> & { schema: TemplateSchema }])[1];
};

it("andare a capo nelle scelte non si perde, e si salvano i nomi con i codici di prima", async () => {
  apriEditor();
  scheda(/Elementi/);
  fireEvent.click(await screen.findByText("Finestra"));
  fireEvent.click(screen.getByRole("button", { name: /^Dati/ }));
  const scelte = screen.getByLabelText("Scelte possibili di Materiale");
  expect(scelte).toHaveValue("PVC");
  fireEvent.change(scelte, { target: { value: "PVC\n" } });
  expect(scelte).toHaveValue("PVC\n");
  fireEvent.change(scelte, { target: { value: "PVC\nLegno chiaro " } });
  expect(scelte).toHaveValue("PVC\nLegno chiaro ");
  const { schema: nuovo } = await salvato();
  expect(nuovo.element_types[0].sections[0].fields[0].options).toEqual([{ value: "pvc", label: "PVC" }, { value: "legno_chiaro", label: "Legno chiaro" }]);
});

it("il nome dell'area si cambia in un posto solo e vale anche fuori dallo schema; l'a capo nei suggerimenti resta", async () => {
  apriEditor();
  scheda(/Aree/);
  fireEvent.change(await screen.findByLabelText("Nome dell'area al singolare"), { target: { value: "Falda" } });
  const suggerimenti = screen.getByLabelText("Suggerimenti nomi (uno per riga)");
  fireEvent.change(suggerimenti, { target: { value: "Nord\n" } });
  expect(suggerimenti).toHaveValue("Nord\n");
  fireEvent.change(suggerimenti, { target: { value: "Nord\nSud est" } });
  const dati = await salvato();
  expect(dati).toMatchObject({ area_label: "Falda", area_label_plural: "Stanze", element_label: "Infisso" });
  expect(dati.schema.area_definition).toMatchObject({ label: "Falda", name_suggestions: ["Nord", "Sud est"] });
});
