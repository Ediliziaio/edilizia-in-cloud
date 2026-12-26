import { beforeEach, expect, it, vi } from "vitest";
import {
  listEmailConfirmations,
  setEmailConfirmationStatus,
  commitEmailConfirmation,
  discardEmailConfirmations,
  countEmailConfirmations,
} from "@/lib/email-ai/confirmationAuthorization";

const traffic = vi.hoisted(() => ({
  requests: [] as { name: string; args: Record<string, unknown> }[],
  denied: false,
}));
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient(
      "https://confirmation-client.invalid",
      "synthetic-key",
      {
        accessToken: async () => "synthetic-token",
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: {
          fetch: async (input, init) => {
            const request = new Request(input, init);
            const url = new URL(request.url);
            expect(url.origin).toBe("https://confirmation-client.invalid");
            const name = url.pathname.split("/").at(-1)!;
            const args = (await request.json()) as Record<string, unknown>;
            traffic.requests.push({ name, args });
            if (traffic.denied)
              return Response.json(
                { code: "42501", message: "Denied" },
                { status: 403 },
              );
            const result: Record<string, unknown> = {
              authorization_email_confirmation_list: [{ id: "owned-draft" }],
              authorization_email_confirmation_status: null,
              authorization_email_confirmation_commit: { created: true },
              authorization_email_confirmation_discard: 3,
              authorization_email_confirmation_count: 2,
            };
            return Response.json(result[name]);
          },
        },
      },
    ),
  };
});
beforeEach(() => {
  traffic.requests.length = 0;
  traffic.denied = false;
});

it("executes all confirmation operations through the real SDK with its receiver and source-bound arguments", async () => {
  expect(
    await listEmailConfirmations("company", "document", {
      email: "owned-email",
    }),
  ).toEqual([{ id: "owned-draft" }]);
  await setEmailConfirmationStatus("document", "owned-draft", "ignored");
  expect(await commitEmailConfirmation("deadline", "owned-draft")).toEqual({
    created: true,
  });
  expect(await discardEmailConfirmations(["owned-draft"])).toBe(3);
  expect(await countEmailConfirmations("company")).toBe(2);
  expect(traffic.requests).toEqual([
    {
      name: "authorization_email_confirmation_list",
      args: {
        _company: "company",
        _kind: "document",
        _email: "owned-email",
        _document: null,
        _state: null,
        _limit: 200,
      },
    },
    {
      name: "authorization_email_confirmation_status",
      args: { _kind: "document", _id: "owned-draft", _state: "ignored" },
    },
    {
      name: "authorization_email_confirmation_commit",
      args: { _kind: "deadline", _id: "owned-draft" },
    },
    {
      name: "authorization_email_confirmation_discard",
      args: { _ids: ["owned-draft"] },
    },
    {
      name: "authorization_email_confirmation_count",
      args: { _company: "company" },
    },
  ]);
});
it("propagates the authoritative SDK denial instead of reporting an empty successful list", async () => {
  traffic.denied = true;
  await expect(
    listEmailConfirmations("company", "document"),
  ).rejects.toMatchObject({ code: "42501" });
});
