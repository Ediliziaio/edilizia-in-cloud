import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FilePreview } from "@/components/attivita/AudioNote";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({
    download: async (): Promise<{ data: Blob; error: null }> => ({ data: new Blob(["preview"]), error: null }),
  }) } },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["image/png", "audio/webm"])("releases the %s preview on close", async mime => {
  const revoke = vi.fn();
  class PreviewURL extends URL {
    static createObjectURL = () => "blob:preview";
    static revokeObjectURL = revoke;
  }
  vi.stubGlobal("URL", PreviewURL);
  const { container } = render(<FilePreview path="sample" mime={mime} />);
  fireEvent.click(screen.getByText("Anteprima"));
  const close = await screen.findByText("Chiudi");
  const tag = mime.startsWith("image/") ? "img" : "audio";
  expect(container.querySelector(tag)?.getAttribute("src")).toBe("blob:preview");
  fireEvent.click(close);
  expect(revoke).toHaveBeenCalledWith("blob:preview");
  expect(container.querySelector(tag)).toBeNull();
});
