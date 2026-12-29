import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ContactDialog } from "@/components/marketing/ContactDialog";

const db = vi.hoisted(() => ({ result: { data: null, error: null } as { data: unknown; error: unknown } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ neq: () => ({ limit: async () => db.result }) }) }) }) }) } }));
vi.mock("@/components/marketing/TagSelector", () => ({ TagSelector: (): null => null }));
vi.mock("@/components/sedi/SedeSelect", () => ({ SedeSelect: (): null => null }));
vi.mock("@/components/shared/ComuneAutocomplete", () => ({ ComuneAutocomplete: ({ id, value }: { id: string; value: string }) => <input id={id} value={value} readOnly /> }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
afterEach(() => { cleanup(); db.result = { data: null, error: null }; });
function setup(onSave = vi.fn().mockResolvedValue(undefined), companyId?: string) {
  const close = vi.fn();
  render(<ContactDialog open onOpenChange={close} onSave={onSave} companyId={companyId} initialData={{ first_name: "Demo", email: "demo@example.test" }} />);
  return { close, onSave };
}
it("associa i campi e blocca chiusura e doppio salvataggio durante la richiesta", async () => {
  let finish!: () => void;
  const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const { close } = setup(save);
  expect(screen.getByLabelText("Nome *")).toHaveValue("Demo");
  expect(screen.getByLabelText("Città")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Nome *")).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Salvataggio..." }));
  expect(close).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
  finish();
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
});
it("se il controllo duplicati fallisce conserva la bozza e non salva senza controllo", async () => {
  db.result = { data: null, error: new Error("offline") };
  const { onSave, close } = setup(undefined, "azienda-demo");
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile salvare");
  expect(onSave).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Nome *")).toHaveValue("Demo");
  expect(screen.getByRole("button", { name: "Aggiungi" })).toBeEnabled();
});
it("il campo obbligatorio prevale sulla visibilità rapida e conserva zero", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(<ContactDialog open onOpenChange={vi.fn()} onSave={save} initialData={{first_name:"Mario",email:"a@b.test"}}
    campi={[{id:"zona",name:"Zona",field_type:"number",is_required:true,anagrafica:{rapido:false},help_text:"Zona operativa"}]} />);
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi"}));
  expect(await screen.findByText("Compila il campo Zona")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"0"}});
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi"}));
  await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.objectContaining({valoriExtra:{zona:"0"}})));
});
it("dal telefono un contatto nuovo chiede solo nome e recapito, il resto a un tocco", async () => {
  const prima = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  try {
    setup();
    await waitFor(() => expect(screen.queryByLabelText("Città")).toBeNull());
    expect(screen.getByLabelText(/Telefono/)).toHaveAttribute("type", "tel");
    fireEvent.click(screen.getByRole("button", { name: "Altri dati" }));
    expect(screen.getByLabelText("Città")).toBeInTheDocument();
  } finally { Object.defineProperty(window, "innerWidth", { configurable: true, value: prima }); }
});
it("un recapito già usato si legge sotto il suo campo, che resta collegato all'errore, e non si salva", async () => {
  db.result = { data: [{ id: "altro", first_name: "Elena", last_name: "Pratoluce" }], error: null };
  const { onSave, close } = setup(undefined, "azienda-demo");
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Email già presente per Elena Pratoluce");
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Email già presente per Elena Pratoluce");
  expect(onSave).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "altra@example.test" } });
  expect(screen.queryByRole("alert")).toBeNull();
});
it("Invio salva, ma non senza un recapito", async () => {
  const { onSave } = setup();
  const modulo = screen.getByLabelText("Nome *").closest("form")!;
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "" } });
  fireEvent.submit(modulo);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Telefono"), { target: { value: "333 1234567" } });
  fireEvent.submit(modulo);
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ first_name: "Demo", phone: "3331234567" })));
});
