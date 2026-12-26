/**
 * Il client di `DbFinto` che rifiuta quello che rifiuta PostgREST: una colonna che la tabella non ha (42703) e un
 * `onConflict` senza un indice unico intero su quelle colonne (42P10). Le colonne vengono da types.ts, generato dal
 * database. `DbFinto` da solo le accetta tutte, e una prova resterebbe verde su una lettura che in produzione fallisce.
 */
import { readFileSync } from "node:fs";
import type { DbFinto } from "./dbFinto";

const TIPI = readFileSync("src/integrations/supabase/types.ts", "utf8");

export function colonneDi(tabella: string): Set<string> | null {
  const corpo = TIPI.match(new RegExp(`\\n {6}${tabella}: \\{\\n {8}Row: \\{\\n([\\s\\S]*?)\\n {8}\\}`))?.[1];
  return corpo ? new Set([...corpo.matchAll(/^ {10}(\w+)\??:/gm)].map((m) => m[1])) : null;
}

/** Le colonne della tabella nominate in un select, senza quelle delle tabelle collegate. */
export function colonneDelSelect(select: string): string[] {
  let testo = select.replace(/\s/g, "");
  while (/\w[\w!:]*\([^()]*\)/.test(testo)) testo = testo.replace(/[\w!:]+\([^()]*\)/g, "");
  return testo.split(",").map((c) => c.replace(/^\w+:(?!:)/, "").split(/->|::/)[0]).filter((c) => c && c !== "*");
}

const FILTRI = new Set(["eq", "neq", "in", "is", "gt", "gte", "lt", "lte", "like", "ilike", "order", "not"]);

export function clienteSevero(db: DbFinto, indiciUnici: Record<string, string[]> = {}) {
  const from = (tabella: string) => {
    const colonne = colonneDi(tabella);
    let errore: { code: string; message: string } | null = colonne ? null : { code: "42P01", message: `la tabella ${tabella} non esiste` };
    const controlla = (nomi: string[]) => {
      const ignota = colonne && nomi.map((n) => n.split("->")[0]).find((n) => !n.includes(".") && !colonne.has(n));
      if (ignota) errore ??= { code: "42703", message: `column ${tabella}.${ignota} does not exist` };
    };
    const vera = db.client.from(tabella) as unknown as Record<string, (...a: unknown[]) => unknown>;
    const finta: unknown = new Proxy(vera, {
      get(_, nome: string) {
        if (nome === "then" || nome === "single" || nome === "maybeSingle") {
          const rifiuto = Promise.resolve({ data: null as unknown, error: errore, count: null as number | null });
          if (nome === "then") return errore ? rifiuto.then.bind(rifiuto) : (...a: unknown[]) => vera.then(...a);
          return () => (errore ? rifiuto : vera[nome]());
        }
        return (...a: unknown[]) => {
          if (nome === "select" && typeof a[0] === "string") controlla(colonneDelSelect(a[0]));
          if (["insert", "update", "upsert"].includes(nome)) for (const r of [a[0]].flat()) controlla(Object.keys(r as object));
          if (FILTRI.has(nome)) controlla([a[0] as string]);
          if (nome === "upsert") {
            const chiave = (a[1] as { onConflict?: string } | undefined)?.onConflict?.replace(/\s/g, "") ?? "id";
            if (chiave !== "id" && !(indiciUnici[tabella] ?? []).includes(chiave)) {
              errore ??= { code: "42P10", message: "there is no unique or exclusion constraint matching the ON CONFLICT specification" };
            }
          }
          vera[nome](...a);
          return finta;
        };
      },
    });
    return finta;
  };
  return { ...db.client, from };
}
