/**
 * Il finto PostgREST delle prove della Programmazione si comporta come quello vero (24/12/2026).
 * Se sbagliasse lui, le prove sui lavori aperti passerebbero per il motivo sbagliato.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { postgrestFinto as db } from "@/test/helpers/postgrestFinto";

const { client } = db;
const id = async (q: PromiseLike<{ data: unknown; error: { code?: string } | null }>) => {
  const { data, error } = await q;
  return error ? error.code : (data as { id: string }[]).map((r) => r.id);
};
const orders = () => client.from("orders").select("id");

beforeEach(() => {
  db.azzera();
  db.tabelle = {
    orders: [
      { id: "a", company_id: "x", status: "confermato", work_start_date: "2027-01-04", work_end_date: null, customer_id: "p1", client_name: "Rossi, Mario" },
      { id: "b", company_id: "x", status: null, work_start_date: null, work_end_date: "2027-01-31", customer_id: null, client_name: null },
      { id: "c", company_id: "y", status: "completato", work_start_date: "2027-01-02", work_end_date: "2027-01-10", customer_id: "p2", client_name: "Bianchi" },
    ],
    profiles: [{ id: "p1", first_name: "Mario", last_name: "Rossi" }, { id: "p2", first_name: "Anna", last_name: "Bianchi" }],
  };
});

describe("filtri e NULL", () => {
  it("un NULL non è né uguale né diverso: `neq` e `not.in` lo lasciano fuori, `or` con `is.null` lo riprende", async () => {
    expect(await id(orders().neq("status", "completato"))).toEqual(["a"]);
    expect(await id(orders().not("status", "in", "(completato,chiuso)"))).toEqual(["a"]);
    expect(await id(orders().or("status.is.null,status.not.in.(completato,chiuso)"))).toEqual(["a", "b"]);
    expect(await id(orders().gte("work_end_date", "2027-01-12"))).toEqual(["b"]);
  });
  it("gruppi annidati e più `or` insieme: valgono tutti", async () => {
    expect(await id(orders().or("and(status.is.null,work_end_date.gte.2027-01-12),and(company_id.eq.y,or(status.eq.completato,status.eq.chiuso))"))).toEqual(["b", "c"]);
    expect(await id(orders().or("status.is.null,status.eq.confermato").or("company_id.eq.y,work_end_date.is.null"))).toEqual(["a"]);
  });
  it("virgole fra virgolette, `ilike` ed elenco vuoto", async () => {
    expect(await id(orders().or("client_name.eq.\"Rossi, Mario\",client_name.ilike.%BIANCH%"))).toEqual(["a", "c"]);
    expect(await id(orders().in("id", []))).toEqual([]);
  });
});

describe("ordine, tetto e conteggio", () => {
  it("i NULL stanno in fondo salendo e in testa scendendo, a meno di dirlo", async () => {
    expect(await id(orders().order("work_start_date"))).toEqual(["c", "a", "b"]);
    expect(await id(orders().order("work_start_date", { ascending: false }))).toEqual(["b", "a", "c"]);
    expect(await id(orders().order("work_start_date", { ascending: false, nullsFirst: false }).limit(2))).toEqual(["a", "c"]);
  });
  it("il conteggio esatto ignora il tetto e non manda righe", async () => {
    const r = await client.from("orders").select("id", { count: "exact", head: true }).limit(1);
    expect([r.count, r.data]).toEqual([3, null]);
  });
});

describe("collegamenti", () => {
  it("segue la chiave esterna, tiene chi non ha niente e con `!inner` lo toglie", async () => {
    const { data } = await client.from("orders").select("id, cliente:profiles!orders_customer_id_fkey(first_name)").eq("company_id", "x");
    expect(data).toEqual([{ id: "a", cliente: { first_name: "Mario" } }, { id: "b", cliente: null }]);
    expect(await id(client.from("orders").select("id, cliente:profiles!orders_customer_id_fkey!inner(first_name)").eq("cliente.first_name", "Anna"))).toEqual(["c"]);
    expect(await id(client.from("orders").select("id, cerca:profiles!orders_customer_id_fkey()").or("last_name.ilike.%ross%", { referencedTable: "cerca" }).or("cerca.not.is.null,status.is.null"))).toEqual(["a", "b"]);
  });
  it("una riga sola si chiede per nome della colonna, anche se la tabella collegata è vuota", async () => {
    db.tabelle = { mezzi: [{ id: "gru", nome: "Gru", su_mezzo_id: null }] };
    expect((await client.from("mezzi").select("id, sopra:su_mezzo_id(nome)").single()).data).toEqual({ id: "gru", sopra: null });
  });
});

describe("quello che in produzione è un errore lo è anche qui", () => {
  it.each<[string, () => PromiseLike<{ data: unknown; error: { code?: string } | null }>, string]>([
    ["colonna che non esiste", () => client.from("orders").select("id, colonna_inventata"), "42703"],
    ["filtro su una colonna che non esiste", () => orders().eq("colonna_inventata", "x"), "42703"],
    ["valore fuori dall'elenco degli stati", () => client.from("tickets").select("id").eq("status", "eseguito"), "22P02"],
    ["collegamento ambiguo", () => client.from("orders").select("id, profiles(first_name)"), "PGRST201"],
    ["collegamento che non c'è", () => client.from("orders").select("id, tickets_inventati(id)"), "PGRST200"],
  ])("%s", async (_nome, chiedi, codice) => { expect(await id(chiedi())).toBe(codice); });
  it("il guasto si può dare a una sola richiesta, e la rete che cade è un errore di rete", async () => {
    db.rotte.orders = (r) => (r.metodo === "HEAD" ? "rete" : null);
    expect(await id(orders().eq("id", "a"))).toEqual(["a"]);
    const { error } = await client.from("orders").select("id", { count: "exact", head: true });
    expect(error?.message).toMatch(/Failed to fetch/);
  });
});
