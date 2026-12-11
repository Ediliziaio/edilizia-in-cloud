import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExpensePaymentSummary } from "@/components/orders/ExpensePaymentSummary";

afterEach(cleanup);

describe("barra pagato/dovuto (11/12/2026)", () => {
  it("mostra la quota pagata, limitata a 0–100", () => {
    render(<ExpensePaymentSummary totale={200} pagato={50} residuo={150} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    cleanup();
    render(<ExpensePaymentSummary totale={100} pagato={150} residuo={0} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
  it("senza dovuto niente barra", () => {
    render(<ExpensePaymentSummary totale={0} pagato={0} residuo={0} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
