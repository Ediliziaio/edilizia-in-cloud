import { expect, it, vi } from "vitest";
import { leggiFontiRendiconto } from "@/lib/rendiconti/fontiRendiconto";
import { datoDichiarato } from "@/lib/rendiconti/datoDichiarato";

const mock = vi.hoisted(() => ({ interrompi: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from(tabella: string) {
    let ids: string[] = [];
    let da = 0, a = 999;
    const filtri = new Map<string, unknown>();
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => { filtri.set(k, v); return q; },
      in: (_: string, v: string[]) => { ids = v; return q; },
      order: () => q,
      range: (inizio: number, fine: number) => { da = inizio; a = fine; return q; },
      abortSignal: async () => {
        expect(filtri.get("company_id")).toBe("azienda");
        expect(filtri.get("order_id")).toBe("ordine");
        expect(ids.length).toBeLessThanOrEqual(100);
        if (tabella === "campo_rapportini") return { data: ids.map(id => ({ id })) };
        expect(filtri.get("usato")).toBe(true);
        if (mock.interrompi && da > 0) return { error: new Error("offline") };
        return { data: ids.flatMap(id => Array.from({length: 11}, (_, i) => ({
          mezzo_id: String(i), rapportino_id: id, mezzi: {nome: "Gru"}, ore_lavorate: 2,
        }))).slice(da, a + 1) };
      },
    };
    return q;
  },
}}));

const leggi = () => leggiFontiRendiconto("azienda", "ordine", Array.from({length: 101}, (_, i) => String(i)), new AbortController().signal);
it("conserva tutti gli impieghi anche oltre 100 fonti e 1000 mezzi", async () => {
  mock.interrompi = false;
  const dati = await leggi();
  expect(dati.size).toBe(101);
  for (const r of dati.values()) expect(r.mezzi_usati).toHaveLength(11);
});
it("non mostra dati parziali se la seconda pagina non arriva", async () => {
  mock.interrompi = true;
  await expect(leggi()).rejects.toThrow("offline");
});
const riga: Parameters<typeof datoDichiarato>[0] = { categoria: "mezzo" as const, employee_id: null, subappaltatore_id: null, mezzo_id: "1", fase_id: null, descrizione: "Gru", unita: "ora" };
const fonte: Parameters<typeof datoDichiarato>[1] = { presenze: [], materiali_usati: [], mezzi_usati: [], ore_lavorate: 8, ore_straordinario: 2 };
it("legge gli identificativi storici e distingue ore sconosciute, zero e doppioni", () => {
  const ore = (...valori: unknown[]) => datoDichiarato(riga, {...fonte, mezzi_usati: valori.map(ore => ({id:"1", ore}))});
  expect(ore(0)).toBe("0 h");
  expect(ore("")).toBeNull();
  expect(ore(3, 5)).toBeNull();
  expect(ore(3.5)).toBe("3,5 h");
});
it("mostra separatamente le ore ordinarie e lo straordinario del rapportino", () => {
  expect(datoDichiarato({...riga, categoria:"manodopera"}, fonte)).toBe("8 h + 2 h");
});

it("riconosce una presenza manuale univoca senza attribuire ore di omonimi o ditte", () => {
  const lavoro: Parameters<typeof datoDichiarato>[0] = { ...riga, categoria: "manodopera", descrizione: "Operaio prova", mezzo_id: null };
  const manuale = { nome: "Operaio prova", ore: 7 };
  const dipendente = { ...manuale, employee_id: "e", ore: 5 };
  const leggi = (...presenze: unknown[]) => datoDichiarato(lavoro, { ...fonte, presenze });
  expect(leggi(manuale)).toBe("7 h");
  expect(leggi(manuale, { ...manuale, nome: "Altro" })).toBe("7 h");
  expect(leggi(manuale, manuale)).toBeNull();
  expect(leggi(dipendente)).toBeNull();
  expect(leggi(manuale, dipendente)).toBeNull();
  expect(leggi({ ...manuale, subappaltatore_id: "d" })).toBeNull();
  expect(datoDichiarato({ ...lavoro, employee_id: "e" }, { ...fonte, presenze: [manuale, dipendente] })).toBe("5 h");
});
