import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CronologiaInvii } from "@/components/marketing/preventivi/CronologiaInvii";
const invoke = vi.hoisted(() => vi.fn());
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { functions: { invoke } } }),
);
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ user: { id: "u" } }) }),
);
vi.mock(
  "@/hooks/useCompanyWhatsappContextPermission",
  () => ({ useCompanyWhatsappContextPermission: () => false }),
);
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappContextHistory",
  () => ({ CompanyWhatsappContextHistory: (): null => null }),
);
const q = {
  id: "p",
  revision_number: 3,
  sent_at: "2026-01-02T09:00:00Z",
  created_at: "2026-01-01T09:00:00Z",
  viewed_at: null as null,
  signed_at: null as null,
};
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CronologiaInvii company="a" q={q} commerciale="Anna" />
    </QueryClientProvider>,
  );
}
it("mantiene visibile il mittente precedente se il reinvio fallisce", async () => {
  const sent = {
    id: "s",
    esito: "sent",
    mittente: "Luca",
    quando: q.sent_at,
    tipo: "PDF",
    versione: 2,
    destinatario: "a@example.org",
  };
  invoke.mockResolvedValueOnce({
    data: {
      invii: [{
        ...sent,
        id: "f",
        mittente: "Lisa",
        esito: "failed",
        quando: "2026-01-03T08:00:00Z",
      }, sent],
      autore: "Paolo",
    },
  });
  mount();
  expect(await screen.findByText("Inviato da Luca")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Invio fallito");
  expect(screen.getByText(/Commerciale · Anna/)).toBeTruthy();
  expect(screen.getByText("Paolo")).toBeTruthy();
  expect(screen.queryByText("Storico WhatsApp")).toBeNull();
  expect(invoke).toHaveBeenCalledWith("quote-send-history", {
    body: { quote_id: "p", company_id: "a" },
  });
});
it("senza registro non presume il mittente", async () => {
  invoke.mockResolvedValueOnce({ error: new Error() });
  mount();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Storico non disponibile",
  );
  expect(screen.queryByText("Inviato da Anna")).toBeNull();
});
