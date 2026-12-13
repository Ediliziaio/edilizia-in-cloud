// Esc col fuoco dentro il documento chiude l'anteprima di stampa (08/12/2026): il tasto restava
// nell'iframe e la finestra si chiudeva solo con la X.
import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";

describe("anteprima di stampa", () => {
  it("Esc premuto dentro il documento la chiude", async () => {
    const onOpenChange = vi.fn();
    render(<PrintPreviewModal open htmlContent="<p>Lettera</p>" onOpenChange={onOpenChange} title="Anteprima" />);
    const iframe = await waitFor(() => {
      const el = document.querySelector("iframe");
      if (!el?.contentDocument?.body?.textContent?.includes("Lettera")) throw new Error("documento non ancora scritto");
      return el;
    });
    iframe.contentDocument!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("gli altri tasti non la chiudono", async () => {
    const onOpenChange = vi.fn();
    render(<PrintPreviewModal open htmlContent="<p>Lettera</p>" onOpenChange={onOpenChange} title="Anteprima" />);
    const iframe = await waitFor(() => {
      const el = document.querySelector("iframe");
      if (!el?.contentDocument?.body?.textContent?.includes("Lettera")) throw new Error("documento non ancora scritto");
      return el;
    });
    iframe.contentDocument!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
