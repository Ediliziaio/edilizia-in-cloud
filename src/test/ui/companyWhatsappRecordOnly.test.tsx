import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  recordOnly: false,
  invoke: vi.fn(async () => ({
    messages: [{
      id: "local-old",
      body: "Private company-wide message",
      direction: "outbound",
      status: "sent",
      media_path: null,
      created_at: "2026-12-01T10:00:00Z",
    }],
  })),
}));
// This isolated WhatsApp fixture has no email receipt capability.
vi.mock("@/hooks/useNativeEmailAction", () => ({
  useNativeEmailAction: () => false,
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({
    useCompanyWhatsappLocale: () => ({
      data: { enabled: true, record_only: api.recordOnly },
    }),
    companyWaInvoke: api.invoke,
  }),
);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const chain: unknown = new Proxy({}, {
        get: (_target, key) =>
          key === "then"
            ? (yes: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
              Promise.resolve({ data: [], error: null }).then(yes, no)
            : () => chain,
      });
      return chain;
    },
  },
}));
import { UnifiedContactTimeline } from "@/components/marketing/UnifiedContactTimeline";
afterEach(cleanup);
beforeEach(() => {
  api.recordOnly = false;
  api.invoke.mockClear();
  Element.prototype.scrollIntoView = () => {};
});
describe("Record-only company WhatsApp history", () => {
  it("stops generic history requests and hides a previous cached result after scope narrows", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const view = render(
      <QueryClientProvider client={client}>
        <UnifiedContactTimeline contactId="contact" companyId="company" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Private company-wide message"))
      .toBeInTheDocument();
    await waitFor(() => expect(api.invoke).toHaveBeenCalledOnce());
    api.recordOnly = true;
    view.rerender(
      <QueryClientProvider client={client}>
        <UnifiedContactTimeline contactId="contact" companyId="company" />
      </QueryClientProvider>,
    );
    expect(screen.queryByText("Private company-wide message")).toBeNull();
    expect(api.invoke).toHaveBeenCalledOnce();
  });
  it("does not request company-wide local messages for an initially restricted operator", async () => {
    api.recordOnly = true;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <UnifiedContactTimeline contactId="contact" companyId="company" />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByText("Private company-wide message")).toBeNull()
    );
    expect(api.invoke).not.toHaveBeenCalled();
  });
});
