import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import CoefficientiTfr from "@/pages/admin/CoefficientiTfr";

const db = vi.hoisted(() => ({ righe: [] as Record<string, unknown>[], errore: null as { message: string } | null, lettura: null as { message: string } | null, upsert: vi.fn(), permesso: true, attesa: null as Promise<void> | null }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_manage_companies: db.permesso } }) }));
vi.mock("@/components/admin/AccessDenied", () => ({ AccessDenied: () => <p>Accesso negato</p> }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const lettura = { select: () => lettura, order: () => lettura, limit: () => Promise.resolve({ data: db.lettura ? null : db.righe, error: db.lettura }) };
  return { supabase: { from: () => ({ ...lettura, upsert: (riga: Record<string, unknown>, opzioni: unknown) => {
    db.upsert(riga, opzioni);
    return { abortSignal: async () => {
      await db.attesa;
      if (!db.errore) db.righe = [...db.righe.filter((r) => r.anno !== riga.anno || r.mese !== riga.mese), riga];
      return { error: db.errore };
    } };
  } }) } };
});

const riga = (anno: number, mese: number, coefficiente_pct: number, fonte: string | null = "ISTAT") => ({ anno, mese, coefficiente_pct, fonte, updated_at: "2026-12-04T00:00:00Z" });
const mostra = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CoefficientiTfr /></QueryClientProvider>);
  await waitFor(() => expect(screen.queryByLabelText("Caricamento coefficienti")).not.toBeInTheDocument());
};
const campo = () => screen.getByRole("textbox", { name: "Coefficiente (%)" });
const anno = (n: number) => within(screen.getByRole("listitem", { name: `Anno ${n}` }));

beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 10) });
  db.errore = null; db.lettura = null; db.permesso = true; db.attesa = null; db.upsert.mockReset(); vi.mocked(toast.error).mockReset();
  db.righe = [riga(2026, 9, 4.285617), riga(2026, 8, 3.710988), riga(2025, 12, 2.311148)];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Coefficienti TFR", () => {
  it("dice quale mese manca e lo apre dal pulsante in alto", async () => {
    await mostra();
    expect(anno(2026).getByText("4,660617%")).toBeInTheDocument();
    expect(anno(2026).getByRole("button", { name: /novembre 2026: da inserire/ })).toBeInTheDocument();
    expect(anno(2026).getByRole("button", { name: /ottobre 2026: vuoto, non serve/ })).toBeInTheDocument();
    expect(anno(2026).queryByRole("button", { name: /dicembre 2026/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci novembre" }));
    expect(screen.getByRole("dialog", { name: "Coefficiente di novembre 2026" })).toBeInTheDocument();
  });
  it("mostra l'effetto prima di salvare, salva e aggiorna l'anno", async () => {
    await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci novembre" }));
    fireEvent.change(campo(), { target: { value: "5,135123" } });
    expect(screen.getByText("Il 2026 passa da 4,660617% a 5,260123% (stima).")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.getByText("Aggiornati")).toBeInTheDocument());
    expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({ anno: 2026, mese: 11, coefficiente_pct: 5.135123, fonte: "ISTAT, indice FOI novembre 2026" }), { onConflict: "anno,mese" });
    expect(anno(2026).getByText("5,260123%")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("un numero impossibile non parte e resta scritto", async () => {
    await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci novembre" }));
    fireEvent.change(campo(), { target: { value: "5135123" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(screen.getByText(/controlla la virgola/)).toBeInTheDocument();
    expect(campo()).toHaveValue("5135123");
    expect(db.upsert).not.toHaveBeenCalled();
  });
  it("se il salvataggio fallisce lo dice nel riquadro e si può riprovare", async () => {
    db.errore = { message: "Failed to fetch" }; await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci novembre" }));
    fireEvent.change(campo(), { target: { value: "5,135123" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/^Non salvato\./)).toBeInTheDocument();
    expect(campo()).toHaveValue("5,135123");
    db.errore = null;
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.getByText("Aggiornati")).toBeInTheDocument());
  });
  it("correggere un mese parte dal valore e dalla fonte che ha già", async () => {
    db.righe = [riga(2025, 12, 2.311148, "Comunicato del 16/01/2026")]; await mostra();
    fireEvent.click(anno(2025).getByRole("button", { name: /dicembre 2025: 2,311148%, usato per l’anno/ }));
    expect(campo()).toHaveValue("2,311148");
    fireEvent.change(campo(), { target: { value: "2,311149" } });
    expect(screen.getByText(/a 2,311149%, definitivo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Correggi" }));
    await waitFor(() => expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({ mese: 12, fonte: "Comunicato del 16/01/2026" }), expect.anything()));
  });
  it("si può aggiungere un anno precedente", async () => {
    await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Mostra il 2024" }));
    expect(anno(2024).getByText("solo la parte fissa")).toBeInTheDocument();
    expect(anno(2024).getByRole("button", { name: /dicembre 2024: da inserire/ })).toBeInTheDocument();
    expect(screen.getByText("Mesi da inserire").closest("li, a, button, div")?.parentElement).toHaveTextContent(/Mesi da inserire\s*1(?!\d)/);
  });
  it("se manca un mese di un altro anno, il pulsante dice anche l'anno", async () => {
    db.righe = [riga(2026, 11, 5.1), riga(2024, 12, 2.3)]; await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci dicembre 2025" }));
    expect(screen.getByRole("dialog", { name: "Coefficiente di dicembre 2025" })).toBeInTheDocument();
  });
  it("se la lettura fallisce non dice «Aggiornati» e offre di riprovare", async () => {
    db.lettura = { message: "rete" }; await mostra();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare i coefficienti");
    expect(screen.queryByText("Aggiornati")).not.toBeInTheDocument();
    db.lettura = null; fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("listitem", { name: "Anno 2026" })).toBeInTheDocument();
  });
  it("prima del 16 non lo chiede, ma lascia inserirlo", async () => {
    vi.setSystemTime(new Date(2026, 11, 15, 10));
    db.righe = [riga(2026, 10, 5.234938)]; await mostra();
    expect(screen.getByText("Aggiornati")).toBeInTheDocument();
    fireEvent.click(anno(2026).getByRole("button", { name: /novembre 2026: in uscita/ }));
    expect(campo()).toBeInTheDocument();
  });
  it("a gennaio chiede ancora novembre e poi, dal 16, dicembre", async () => {
    vi.setSystemTime(new Date(2027, 0, 10)); await mostra();
    expect(anno(2027).getByText("solo la parte fissa")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inserisci novembre 2026" })).toBeInTheDocument();
    cleanup(); vi.setSystemTime(new Date(2027, 0, 16)); await mostra();
    expect(screen.getByRole("button", { name: "Inserisci dicembre 2026" })).toBeInTheDocument();
  });
  it("due clic mandano una richiesta sola; chiuso il riquadro, l'errore arriva lo stesso", async () => {
    let libera = () => {}; db.attesa = new Promise<void>((ok) => { libera = ok; }); db.errore = { message: "Failed to fetch" };
    await mostra();
    fireEvent.click(screen.getByRole("button", { name: "Inserisci novembre" }));
    fireEvent.change(campo(), { target: { value: "5,135123" } });
    const modulo = campo().closest("form")!;
    fireEvent.submit(modulo); fireEvent.submit(modulo);
    await waitFor(() => expect(db.upsert).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(campo(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    cleanup(); libera();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("novembre 2026 non salvato", expect.anything()));
    expect(db.upsert).toHaveBeenCalledTimes(1);
  });
  it("senza permesso non mostra niente", async () => {
    db.permesso = false; await mostra();
    expect(screen.getByText("Accesso negato")).toBeInTheDocument();
  });
});
