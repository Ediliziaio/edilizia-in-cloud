import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ContactWaFiles } from "@/components/marketing/ContactWaFiles";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCompanyWhatsappLocale", () => ({ companyWaInvoke: invoke }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
afterEach(cleanup);

it("opens only the linked contact's private PDF through the authorized media action", async () => {
  invoke.mockResolvedValueOnce({ messages: [
    { id: "pdf", contact_id: "c", media_path: "private/bolletta.pdf", media_type: "application/pdf", direction: "outbound" },
    { id: "text", contact_id: "c", body: "ciao" },
    { id: "other", contact_id: "other", media_path: "other/private.pdf" },
  ] }).mockResolvedValue({ url: "https://files.demo.invalid/document.pdf" });
  render(<QueryClientProvider client={new QueryClient()}>
    <ContactWaFiles companyId="tenant" contactId="c" />
  </QueryClientProvider>);
  expect(await screen.findByText("bolletta.pdf")).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("link").getAttribute("href")).toBe("https://files.demo.invalid/document.pdf"));
  expect(invoke.mock.calls).toEqual([
    ["messages", "tenant", {contact_id:"c"}],
    ["media", "tenant", {message_id:"pdf"}],
  ]);
});
