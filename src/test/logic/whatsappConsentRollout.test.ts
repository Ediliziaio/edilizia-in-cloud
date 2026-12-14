import { expect, it } from "vitest";
import { checkSendConsent } from "../../../supabase/functions/whatsapp-send/consent";

async function check(
  opts: {
    code?: string;
    care?: boolean;
    line?: boolean;
    table?: boolean;
    revoked?: boolean;
    live?: boolean;
  } = {},
) {
  const db = {
    rpc: async (name: string) =>
      name === "wa_care_consent"
        ? {
            data: opts.live,
            error:
              opts.live === undefined
                ? { code: opts.code ?? "PGRST202" }
                : null,
          }
        : { data: "contact", error: null as null },
    from(table: string) {
      return {
        eq() {
          return this;
        },
        select() {
          return this;
        },
        limit: async () =>
          table === "wa_care_block"
            ? { error: opts.table ? null : { code: "PGRST205" } }
            : { data: opts.line ? ["line"] : [], error: null as null },
        maybeSingle: async () => ({
          data: { optout_whatsapp: opts.revoked },
          error: null as null,
        }),
      };
    },
  };
  return checkSendConsent(
    db as unknown as Parameters<typeof checkSendConsent>[0],
    "tenant",
    "393400000000",
    !!opts.care,
  );
}
it("mantiene gli invii ordinari solo sullo schema precedente senza assistenza", async () => {
  expect(await check()).toBe("allowed");
  expect(await check({ revoked: true })).toBe("blocked");
  expect(await check({ care: true })).toBe("unavailable");
  expect(await check({ line: true })).toBe("unavailable");
});
it("non aggira una revoca, un problema di rete o una migrazione parziale", async () => {
  expect(await check({ live: false })).toBe("blocked");
  expect(await check({ live: true, care: true })).toBe("allowed");
  expect(await check({ table: true })).toBe("unavailable");
  expect(await check({ code: "timeout" })).toBe("unavailable");
});
