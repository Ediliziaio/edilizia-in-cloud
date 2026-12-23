import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderViewTransition } from "@/components/orders/OrderViewTransition";

const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
afterEach(() => {
  cleanup();
  if (originalAnimate) Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});

describe("Cambio di vista della commessa", () => {
  it("la vista nuova compare subito: niente dissolvenza né spostamenti (23/12/2026)", () => {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
    const { container, rerender } = render(<OrderViewTransition viewKey="lavorazioni">Lavorazioni</OrderViewTransition>);
    rerender(<OrderViewTransition viewKey="ufficio">Ufficio</OrderViewTransition>);
    expect(animate).not.toHaveBeenCalled();
    expect(container.firstElementChild).toHaveAttribute("data-order-view", "ufficio");
    expect(container.firstElementChild).not.toHaveAttribute("style");
    expect(screen.getByText("Ufficio")).toBeVisible();
  });

  it("non rimonta i componenti e non cancella i valori al cambio di vista", () => {
    const { rerender } = render(
      <OrderViewTransition viewKey="uno">
        <input aria-label="Note" defaultValue="" />
      </OrderViewTransition>,
    );
    const input = screen.getByRole("textbox", { name: "Note" });
    fireEvent.change(input, { target: { value: "Da conservare" } });
    rerender(
      <OrderViewTransition viewKey="due">
        <input aria-label="Note" defaultValue="" />
      </OrderViewTransition>,
    );
    expect(screen.getByRole("textbox", { name: "Note" })).toBe(input);
    expect(input).toHaveValue("Da conservare");
  });

  it("sovrascrive l’effetto standard solo in questa commessa e uniforma i due livelli di navigazione", () => {
    const css = readFileSync(
      "src/components/orders/order-view-transition.css",
      "utf8",
    );
    expect(css).toContain(
      '#order-detail-overview .order-detail-tab-panel[data-state="active"]',
    );
    expect(css).toContain("animation: none");
    expect(css).toContain("transition-duration: 180ms");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
