/**
 * Le immagini del marchio (22/12/2026). Nella loro cartella l'azienda può aggiungere file ma non sovrascriverli: col nome
 * fisso la prima immagine si caricava e ogni «Cambia» veniva rifiutato, anche dopo averla rimossa.
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const stato = vi.hoisted(() => ({ caricati: [] as Array<{ percorso: string; opzioni: { upsert?: boolean } | undefined }> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: {}, error: null as unknown }) }) }) }),
    storage: {
      from: () => ({
        upload: async (percorso: string, _file: File, opzioni?: { upsert?: boolean }) => {
          const doppione = stato.caricati.some((c) => c.percorso === percorso);
          stato.caricati.push({ percorso, opzioni });
          return { error: doppione ? new Error("new row violates row-level security policy") : null };
        },
        getPublicUrl: (percorso: string) => ({ data: { publicUrl: `https://file.test/${percorso}` } }),
      }),
    },
  },
}));
import { useBrandSettings } from "@/hooks/useBrandSettings";

describe("useBrandSettings.uploadBrandFile", () => {
  it("cambiare un'immagine già caricata usa un file nuovo, nella cartella dell'azienda", async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useBrandSettings(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    const file = new File(["x"], "logo.png", { type: "image/png" });
    const ora = vi.spyOn(Date, "now").mockReturnValueOnce(1000).mockReturnValueOnce(2000);
    const prima = await result.current.uploadBrandFile(file, "logo-dark");
    const seconda = await result.current.uploadBrandFile(file, "logo-dark");
    ora.mockRestore();
    expect(prima).not.toBe(seconda);
    for (const c of stato.caricati) {
      expect(c.percorso).toMatch(/^azienda-1\/logo-dark-\d+$/);
      expect(c.opzioni?.upsert).toBeFalsy();
    }
  });
});
