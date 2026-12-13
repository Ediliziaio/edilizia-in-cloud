import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FilePreview } from "@/components/attivita/AudioNote";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({
    download: async () => ({ data: new Blob(["test"]), error: null as Error | null }),
  }) } },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([["image/png", "img"], ["audio/webm", "audio"]])(
  "anteprima %s senza sorgente vuota e con rilascio alla chiusura e allo smontaggio",
  async (mime, tag) => {
    const revoke = vi.fn();
    const iniziali: (string | null)[] = [];
    class PreviewURL extends URL {
      static createObjectURL() {
        iniziali.push(document.querySelector(tag)!.getAttribute("src"));
        return "blob:prova-" + iniziali.length;
      }
      static revokeObjectURL = revoke;
    }
    vi.stubGlobal("URL", PreviewURL);
    const { container, unmount } = render(<FilePreview path="prova" mime={mime} />);
    for (const n of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
      await waitFor(() => expect(container.querySelector(tag)).toHaveAttribute("src", "blob:prova-" + n));
      if (n === 1) fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
      else unmount();
      expect(revoke).toHaveBeenNthCalledWith(n, "blob:prova-" + n);
    }
    expect(iniziali).toEqual([null, null]);
  },
);
