// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendViaNativeSender } from "../../../supabase/functions/_shared/outreachMailboxSend";
const m = vi.hoisted(() => ({ smtp: vi.fn(), log: vi.fn(), esclusi: vi.fn(), post: vi.fn() }));
vi.mock(
  "../../../supabase/functions/_shared/gmailOAuthCredentials.ts",
  () => ({ credenzialiGmail: vi.fn() }),
);
vi.mock("../../../supabase/functions/_shared/msOAuth.ts", () => ({ getMsOAuthCredentials: vi.fn() }));
vi.mock(
  "../../../supabase/functions/_shared/emailSuppression.ts",
  () => ({ normalizeEmailAddress: (s: string) => s, getSuppressedEmailMap: m.esclusi }),
);
vi.mock(
  "../../../supabase/functions/_shared/imapSmtpClient.ts",
  () => ({ smtpSend: m.smtp, buildRFC822: () => "mime" }),
);
vi.mock("../../../supabase/functions/_shared/email-log.ts", () => ({ logEmailDelivery: m.log }));
const from = {
  id: "sender",
  provider: "smtp",
  email: "sender@example.invalid",
  smtp_host: "smtp.invalid",
  smtp_port: 465,
  secret_ref: "test",
  oauth_connection_id: "fixture",
};
const msg = { companyId: "test", to: "rcpt@example.invalid", subject: "test", text: "test" };
const admin = { rpc: async () => ({ data: [{ access_token: "test", expires_at: "2099-01-01" }] }) };
beforeEach(() => {
  vi.resetAllMocks();
  m.esclusi.mockResolvedValue(new Map());
  vi.stubGlobal("fetch", m.post);
});
afterEach(() => vi.unstubAllGlobals());
it.each(["smtp", "gmail", "outlook"])(
  "non classifica una conferma persa come guasto della casella %s",
  async (provider) => {
    m.smtp.mockRejectedValue(Error("smtp_acceptance_unknown"));
    m.post.mockRejectedValue(Error("network"));
    const result = await sendViaNativeSender(admin, { ...from, provider }, msg);
    expect(result).toMatchObject({ ok: false, deliveryUnknown: true });
    expect(result.accountFailure).not.toBe(true);
    expect(m.log).toHaveBeenCalledOnce();
  },
);
it("non invia se non è disponibile il controllo esclusioni", async () => {
  m.esclusi.mockRejectedValue(Error("db"));
  await expect(sendViaNativeSender(admin, from, msg)).rejects.toThrow("suppression_check_unavailable");
  expect(m.smtp).not.toHaveBeenCalled();
});
