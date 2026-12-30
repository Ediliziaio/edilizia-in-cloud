import { expect, it } from "vitest";
import {
  linkEmail,
  personalizeBody,
  applyAudience,
  readAudience,
  sentIds,
} from "../../../supabase/functions/send-email-campaign/policy";

it("distingue la lista esplicita dai segmenti vuoti o non supportati", () => {
  expect(readAudience(null)).toEqual({});
  expect(readAudience({}, true)).toEqual({});
  for (
    const raw of [{}, [], "bad", { tags: [] }, { tags: [" "] }, { source: 3 }, {
      unknown: "x",
    }]
  ) {
    expect(() => readAudience(raw)).toThrow();
  }
  expect(readAudience('{"tags":["posa"]}')).toEqual({ tags: ["posa"] });
});
it("rispetta il tracking disattivato e lascia diretto il link di disiscrizione", () => {
  const html =
    '<a href="https://example.test">A</a><a href="{{ unsubscribe_url }}">B</a>';
  expect(linkEmail(html, "unsub", null)).toBe(
    html.replace("{{ unsubscribe_url }}", "unsub"),
  );
  expect(linkEmail(html, "unsub", () => "track")).toBe(
    '<a href="track">A</a><a href="unsub">B</a>',
  );
  expect(linkEmail("<body>{{unsubscribe_url}}</body>", "unsub", null))
    .toContain('href="unsub"');
});
it("interrompe il recupero su errore anche dopo una pagina valida", async () => {
  await expect(
    sentIds(async (from) =>
      from
        ? { data: null, error: true }
        : { data: [{ contact_id: "x" }], error: null }
    ),
  ).rejects.toThrow();
});
it.each([0, 1, 1000, 1001, 10000, 50000, 100000])(
  "recupera %i log senza duplicare i contatti",
  async (n) => {
    const rows = Array.from(
      { length: n },
      (_, i) => ({ contact_id: String(i) }),
    );
    if (n) rows.push(rows[0]);
    const start = performance.now();
    const ids = await sentIds(async (from, to) => ({
      data: rows.slice(from, Math.min(to + 1, from + 700)),
      error: null,
    }));
    console.info("log simulati", n, "ms", performance.now() - start);
    expect(ids.size).toBe(n);
  },
);

it("mantiene letterali i caratteri dei dati CRM e non interpreta altri segnaposto", () => {
  expect(
    personalizeBody("{{ contact.first_name }} {{city}}", {
      first_name: "A&B <C> $&",
      city: "{{email}}",
    }),
  )
    .toBe("A&amp;B &lt;C&gt; $&amp; &#123;&#123;email&#125;&#125;");
});

import { campaignCost } from "../../../supabase/functions/_shared/campaignCost";
const quota = {
  company_id: "a",
  is_free: false,
  remaining: 50,
  effective_price_eur: 0.0015,
  wallet_balance_eur: 100,
  wallet_sends_blocked: false,
};
it.each([[0, 0], [50, 0], [51, 0.0015], [1050, 1.5], [100050, 150], [
  1000050,
  1500,
]])("quota su %i destinatari", (n, expected) => {
  const bill = campaignCost(quota, "a", n)!;
  expect(bill.total).toBe(expected);
  expect(bill.refund(n)).toBe(expected);
});
it("rimborsa solo le email addebitate se la campagna attraversa la quota", () => {
  const bill = campaignCost(quota, "a", 52)!;
  expect(bill.refund(1)).toBe(0.0015);
  expect(bill.refund(30)).toBe(0.003);
  expect(() => bill.refund(53)).toThrow();
});
it("non usa una tariffa implicita, né la quota di un altro tenant", () => {
  expect(campaignCost(quota, "b", 500)).toBeNull();
  expect(campaignCost({ ...quota, effective_price_eur: null }, "a", 500))
    .toBeNull();
  for (
    const custom of [{ remaining: -1 }, { is_free: true }, {
      effective_price_eur: 0,
    }]
  ) {
    expect(campaignCost({ ...quota, ...custom }, "a", 500)?.total).toBe(0);
  }
  expect(
    campaignCost({ ...quota, wallet_sends_blocked: true }, "a", 1)?.blocked,
  ).toBe(true);
});
it("separa la ragione sociale del mittente e quella del cliente", () => {
  const value = "{{company.name}} / {{contact_company}}";
  expect(personalizeBody(value, { company_name: "Beta" }, "A&B")).toBe(
    "A&amp;B / Beta",
  );
  expect(personalizeBody(value, { company_name: "Beta" }, "A&B", false)).toBe(
    "A&B / Beta",
  );
});

it("combina tutti o almeno uno dei tag senza perdere i filtri storici", () => {
  const calls: unknown[] = [];
  const query = {
    contains(key: string, value: string[]) { calls.push(["all", key, value]); return this; },
    overlaps(key: string, value: string[]) { calls.push(["any", key, value]); return this; },
    eq(key: string, value: string) { calls.push([key, value]); return this; },
    in(key: string, value: string[]) { calls.push(["in", key, value]); return this; },
  };
  const tags = ["posa", "finestre"];
  applyAudience(query, readAudience({ tags, tag_match: "all", source: "web" }), readAudience({ tags: ["nord"] }, true));
  expect(calls).toEqual([["all", "tags", tags], ["source", "web"], ["any", "tags", ["nord"]]]);
  calls.length = 0;
  applyAudience(query, readAudience({ tags }), {});
  expect(calls).toEqual([["any", "tags", tags]]);
  expect(() => readAudience({ tags, tag_match: "other" })).toThrow();
  expect(() => readAudience({ source: "web", tag_match: "all" })).toThrow();
  expect(() => readAudience({ tags, tag_match: "all" }, true)).toThrow();
});

it("richiede almeno un tag di ogni gruppo e blocca gruppi vuoti", () => {
  const calls: string[][] = [];
  const query = {
    contains() { return this; },
    overlaps(_: string, tags: string[]) { calls.push(tags); return this; },
    eq() { return this; },
    in() { return this; },
  };
  const groups = [["nord", "centro"], ["cliente", "lead"]];
  applyAudience(query, readAudience({ groups }), {});
  expect(calls).toEqual(groups);
  for (const invalid of [[], [[]], [[""]], [1], Array(5).fill(["a"])]) {
    expect(() => readAudience({ groups: invalid })).toThrow();
  }
});

it("il filtro «Cliente» trova sia «cliente» sia «customer»", () => {
  for (const contact_type of ["customer", "cliente"]) {
    const calls: unknown[] = [];
    const query = {
      contains() { return this; },
      overlaps() { return this; },
      eq(key: string, value: string) { calls.push([key, value]); return this; },
      in(key: string, value: string[]) { calls.push([key, value]); return this; },
    };
    applyAudience(query, readAudience({ contact_type }), {});
    expect(calls).toEqual([["contact_type", ["cliente", "customer"]]]);
  }
});
