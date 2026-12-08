import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import native from "../fixtures/authorization-order-read-native.json";

/** Reproduce only the native installer's unordered string_agg. The accepted
 * set must be the exact same four OR clauses and one restrictive clause. */
const split = (source: string, separator: string) => {
  const result: string[] = [];
  let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "'") {
      if (quoted && source[i + 1] === "'") { i++; continue; }
      quoted = !quoted;
    } else if (!quoted) {
      if (source[i] === "(") depth++;
      if (source[i] === ")") depth--;
      if (!depth && source.startsWith(separator, i)) {
        result.push(source.slice(start, i));
        start = i + separator.length; i = start - 1;
      }
    }
  }
  return [...result, source.slice(start)];
};
const permutations = (items: string[]): string[][] => items.length ? items.flatMap((item, i) => permutations(items.filter((_, n) => n !== i)).map(rest => [item, ...rest])) : [[]];
const hash = (value: string) => createHash("md5").update(value).digest("hex");

it("accepts exactly native policy-order permutations and refuses a changed or removed condition", () => {
  const body = native.legacy_visible.split("AS $function$")[1].split("$function$")[0];
  const prefix = " select exists(select 1 from public.orders as orders where orders.id=p_id and (coalesce(auth.role(),'')='service_role' or (auth.uid() is not null and (";
  const suffix = ")))) ";
  expect(body.startsWith(prefix) && body.endsWith(suffix)).toBe(true);
  const [permissive, restrictive] = split(body.slice(prefix.length, -suffix.length), " AND ");
  const clauses = split(permissive.slice(1, -1), " OR ");
  expect(clauses).toHaveLength(4);
  const expected = permutations(clauses).map(parts => hash(prefix + "(" + parts.join(" OR ") + ") AND " + restrictive + suffix)).sort();
  const migration = readFileSync("supabase/migrations/20290902125000_action_permissions_order_reads.sql", "utf8");
  const section = migration.split("md5(original.prosrc)<>ALL(ARRAY[")[1].split("]) THEN")[0];
  expect([...section.matchAll(/'([a-f0-9]{32})'/g)].map(match => match[1]).sort()).toEqual(expected);
  expect(expected).toContain("4c7616380df0dcbce0323ce9d1ef006a");
  expect(expected).not.toContain(hash(body.replace("public.utente_bloccato()", "false")));
  expect(expected).not.toContain(hash(prefix + "(" + clauses.slice(1).join(" OR ") + ") AND " + restrictive + suffix));
});
