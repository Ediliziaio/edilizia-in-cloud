import { beforeEach, expect, it, vi } from "vitest";
import {
  assertEmailAction,
  assertEmailDelivery,
  EmailActionDenied,
  EmailAuthorizationUnavailable,
} from "../../../supabase/functions/_shared/authorizationEmail";
const rpc = vi.fn();
beforeEach(() => rpc.mockReset());
it("requires a fresh affirmative delivery decision tied to the persisted outbox", async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await assertEmailDelivery({ rpc }, "company", "outbox");
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "authorization_email_delivery_check",
    { _company: "company", _outbox: "outbox" },
  );
});
it.each([false, null, {}, { allowed: true }, "true"])(
  "does not authorize delivery from a malformed or denied response: %j",
  async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    await expect(
      assertEmailDelivery({ rpc }, "company", "outbox"),
    ).rejects.toBeInstanceOf(
      data === false ? EmailActionDenied : EmailAuthorizationUnavailable,
    );
  },
);
it("does not fall back or send after a check fails", async () => {
  rpc.mockResolvedValue({ data: true, error: { code: "PGRST202" } });
  const provider = vi.fn();
  await expect(
    (async () => {
      await assertEmailDelivery({ rpc }, "company", "outbox");
      provider();
    })(),
  ).rejects.toBeInstanceOf(EmailAuthorizationUnavailable);
  expect(provider).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledOnce();
});
it("keeps the verified actor and exact action on manual synchronization", async () => {
  rpc.mockResolvedValue({ data: true, error: null });
  await assertEmailAction(
    { rpc },
    "company",
    "verified-user",
    "email_operativa.9",
  );
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "authorization_email_service_check",
    {
      _company: "company",
      _actor: "verified-user",
      _action: "email_operativa.9",
    },
  );
});
