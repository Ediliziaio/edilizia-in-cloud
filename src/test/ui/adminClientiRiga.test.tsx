import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CanoneCliente, DataCliente } from "@/components/admin/company/ClientCells";
import { colonnePredefinite, larghezzaMinima, useColonneClienti } from "@/components/admin/company/clientColumns";

beforeEach(() => localStorage.clear());
afterEach(cleanup);
const tra = (giorni: number) => new Date(Date.now() + giorni * 86_400_000).toISOString();

describe("Elenco clienti: una riga per azienda", () => {
  it("le colonne predefinite entrano sempre accanto al menu, senza scorrere di lato", () => {
    for (const finestra of [768, 1024, 1280, 1360, 1440, 1600, 1680, 1900]) {
      expect(larghezzaMinima(colonnePredefinite(finestra)), `${finestra}px`).toBeLessThanOrEqual(finestra - (finestra < 1024 ? 266 : 290));
    }
    expect(colonnePredefinite(1440)).toEqual(["todo", "plan", "mrr", "users", "orders", "lastAccess"]);
  });
  it("salva le colonne scelte e torna a quelle automatiche", () => {
    const { result } = renderHook(() => useColonneClienti());
    expect(result.current.personalizzate).toBe(false);
    act(() => result.current.cambia("email"));
    expect(result.current.visibili).toContain("email");
    expect(JSON.parse(localStorage.getItem("companies_visible_cols")!)).toContain("email");
    act(() => result.current.ripristina());
    expect(result.current.personalizzate).toBe(false);
    expect(localStorage.getItem("companies_visible_cols")).toBeNull();
  });
  it("non mostra come incasso il prezzo di chi non paga", () => {
    const piano = { price_monthly: 247 };
    const { rerender } = render(<CanoneCliente azienda={{ status: "active", payment_method: "comped", subscription_plans: piano }} importo={247} conta={false} />);
    expect(screen.getByText("Regalato")).toBeInTheDocument();
    rerender(<CanoneCliente azienda={{ status: "trial", payment_method: "none", subscription_plans: piano }} importo={247} conta={false} />);
    expect(screen.getByText("Non paga")).toBeInTheDocument();
    rerender(<CanoneCliente azienda={{ status: "active", payment_method: "bonifico", subscription_plans: piano }} importo={247} conta />);
    expect(screen.getByText(/247/)).toBeInTheDocument();
  });
  it("dice quanto resta della prova e non chiama «oggi» una prova finita", () => {
    const { rerender } = render(<DataCliente azienda={{ status: "trial", trial_ends_at: tra(5.5), created_at: tra(-9) }} />);
    expect(screen.getByText("Prova 5gg")).toBeInTheDocument();
    rerender(<DataCliente azienda={{ status: "trial", trial_ends_at: tra(-0.1), created_at: tra(-9) }} />);
    expect(screen.getByText("Prova finita")).toBeInTheDocument();
  });
});
