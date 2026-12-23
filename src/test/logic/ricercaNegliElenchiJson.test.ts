/** `.contains()` con un elenco di oggetti: il client lo trasforma in «{[object Object]}» e il database risponde 400. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";

const file = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
  f.isDirectory() ? (f.name === "test" || f.name === "node_modules" ? [] : file(join(dir, f.name))) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []);

it("nessuna ricerca passa un elenco di oggetti senza scriverlo come testo JSON", () => {
  const sbagliati = [...file("src"), ...file("supabase/functions")]
    .filter((f) => /\.contains\(\s*["'`][\w.]+["'`]\s*,\s*\[\s*\{/.test(readFileSync(f, "utf8")));
  expect(sbagliati).toEqual([]);
});

it("scritto come testo arriva al database come JSON valido", async () => {
  const richiesta = vi.fn(async (_url: RequestInfo | URL) => new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
  const client = createClient("https://prova.test", "chiave", { global: { fetch: richiesta as typeof fetch } });
  await client.from("tasks").select("id").contains("linked_documents", JSON.stringify([{ kind: "tickets", id: "1" }]));
  const filtro = new URL(String(richiesta.mock.calls[0][0])).searchParams.get("linked_documents");
  expect(JSON.parse(filtro!.replace(/^cs\./, ""))).toEqual([{ kind: "tickets", id: "1" }]);
});
