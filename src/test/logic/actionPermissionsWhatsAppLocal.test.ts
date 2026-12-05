import { expect, it, vi } from "vitest";
import { localWhatsAppRpc } from "../../../dev/company-openwa-local/whatsappAuthorization";
function fixture() {
  const state = {
    allowed: true,
    actor: "verified",
    revoked: false,
    source: true,
  };
  const reader = {
    rpc: vi.fn(async () => ({
      data: { allowed: state.allowed, granted: true },
      error: null as unknown,
    })),
  };
  const local = {
    rpc: vi.fn(async () => ({ data: state.source, error: null as unknown })),
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: table === "company_openwa_sessions"
            ? { revoked_at: null as string | null, revocation_pending: state.revoked }
            : {
              commercial_actor_id: state.actor,
              actor_id: state.actor,
              session_id: "session",
              direction: "outbound",
              status: table === "company_openwa_jobs"
                ? "processing"
                : "sending",
            },
          error: null as null,
        }),
      };
      return query;
    },
  };
  return {
    state,
    reader,
    local,
    rpc: localWhatsAppRpc(local, reader, "verified", "company"),
  };
}
it("local transport cannot substitute actor or company into the hosted self-check", async () => {
  const f = fixture();
  expect(
    await f.rpc("authorization_whatsapp_action_check", {
      _company: "foreign",
      _actor: "verified",
      _action: 2,
    }),
  ).toMatchObject({ data: { allowed: false } });
  expect(
    await f.rpc("authorization_whatsapp_action_check", {
      _company: "company",
      _actor: "body-actor",
      _action: 2,
    }),
  ).toMatchObject({ data: { allowed: false } });
  expect(f.reader.rpc).not.toHaveBeenCalled();
});
it("local attempt requires current hosted policy and persisted local actor/session/source", async () => {
  const f = fixture(),
    args = { _company: "company", _actor: "verified", _message: "persisted" };
  expect(await f.rpc("authorization_whatsapp_openwa_attempt", args))
    .toMatchObject({ data: true });
  f.state.actor = "foreign";
  expect(await f.rpc("authorization_whatsapp_openwa_attempt", args))
    .toMatchObject({ data: false });
  f.state.actor = "verified";
  f.state.revoked = true;
  expect(await f.rpc("authorization_whatsapp_openwa_attempt", args))
    .toMatchObject({ data: false });
  f.state.revoked = false;
  f.state.source = false;
  expect(await f.rpc("authorization_whatsapp_openwa_attempt", args))
    .toMatchObject({ data: false });
});
it("local queue fresh decision denies before local provider source when permission revoked", async () => {
  const f = fixture();
  f.state.allowed = false;
  expect(
    await f.rpc("authorization_whatsapp_job_check", {
      _company: "company",
      _actor: "verified",
      _job: "persisted",
    }),
  ).toMatchObject({ data: false });
  expect(f.local.rpc).not.toHaveBeenCalled();
});
it("local hosted snapshot failure cannot become an inherited allowance", async () => {
  const f = fixture();
  f.reader.rpc.mockResolvedValue({
    data: { allowed: true, granted: true },
    error: Error("unavailable"),
  });
  expect(
    await f.rpc("authorization_whatsapp_action_check", {
      _company: "company",
      _actor: "verified",
      _action: 4,
    }),
  ).toMatchObject({ data: null, error: { code: "503" } });
});
