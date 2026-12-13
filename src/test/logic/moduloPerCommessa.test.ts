/**
 * La catena che decide quale modulo di cantiere vale su una commessa (08/12/2026, lotto 1 M1+M9).
 *
 *   1. il modulo scelto a mano sulla commessa  →  2. l'assegnazione che corrisponde (committente, poi lavorazione,
 *   poi tipo di commessa)  →  3. il predefinito dell'azienda  →  4. nessuno, e si lavora come oggi.
 *
 * La catena vive nel database (private.modulo_cantiere_risolvi): qui si tiene ferma la forma della migrazione — una
 * `create or replace` successiva che rimettesse l'ordine sbagliato, o riaprisse le funzioni interne, passerebbe
 * inosservata — e si provano i lettori del client. La prova dal vivo è stata fatta con insert veri in una transazione
 * annullata, impersonando un utente dell'azienda (CLAUDE.md).
 */
import { createElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SQL = readFileSync(join(__dirname, "../../../supabase/migrations/20290825100000_moduli_cantiere_multipli.sql"), "utf8");

describe("la migrazione", () => {
  it("toglie l'unicità per azienda e mette un solo predefinito per azienda e tipo", () => {
    expect(SQL).toMatch(/drop index if exists public\.moduli_cantiere_un_rapportino;/);
    expect(SQL).toMatch(/create unique index if not exists moduli_cantiere_un_predefinito\s+on public\.moduli_cantiere \(company_id, tipo\) where predefinito and deleted_at is null;/);
  });

  it("i passi della catena stanno in quest'ordine, e scartano i moduli spenti o cestinati", () => {
    const corpo = SQL.slice(SQL.indexOf("function private.modulo_cantiere_risolvi"), SQL.indexOf("revoke all on function private.modulo_cantiere_risolvi"));
    expect(corpo).toContain("m.attivo and m.deleted_at is null");
    const passi = ["o.scelto", "moduli_cantiere_assegnazioni", "u.predefinito"].map(p => corpo.indexOf(p));
    expect(passi.every(i => i > -1)).toBe(true);
    expect([...passi].sort((a, b) => a - b)).toEqual(passi);
    // Fra le assegnazioni vince la più precisa.
    expect(corpo).toMatch(/order by case a\.criterio when 'committente' then 1 when 'lavorazione' then 2 else 3 end/);
  });

  it("un'assegnazione o una commessa non possono puntare al modulo di un'altra azienda", () => {
    expect(SQL).toMatch(/foreign key \(modulo_id, company_id, tipo\) references public\.moduli_cantiere \(id, company_id, tipo\)/);
    for (const c of ["modulo_rapportino_id", "modulo_verbale_id"]) {
      expect(SQL).toContain(`foreign key (${c}, company_id) references public.moduli_cantiere (id, company_id)`);
      // Una colonna sola torna a null quando il modulo sparisce: senza l'elenco, anche company_id.
      expect(SQL).toContain(`on delete set null (${c})`);
    }
    // E un modello di verbale non entra nel posto del rapportino.
    expect(SQL).toContain("create trigger trg_orders_modulo_cantiere before insert or update on public.orders");
  });

  it("le funzioni interne non le esegue nessun utente, le pubbliche solo chi è autenticato", () => {
    for (const f of ["private.modulo_cantiere_risolvi(uuid, text)", "private.modulo_cantiere_leggibile(uuid, uuid)", "private.moduli_cantiere_assert_config(uuid)"]) {
      expect(SQL).toContain(`revoke all on function ${f} from public, anon, authenticated;`);
    }
    for (const f of ["public.modulo_rapportino_per_ordine(uuid)", "public.modulo_verbale_per_ordine(uuid)",
      "public.moduli_cantiere_predefinito(uuid, uuid)", "public.moduli_cantiere_assegna(uuid, uuid, text, text)",
      "public.moduli_cantiere_assegnazione_togli(uuid, uuid)"]) {
      expect(SQL).toContain(`revoke all on function ${f} from public, anon;`);
      expect(SQL).toContain(`grant execute on function ${f} to authenticated;`);
    }
  });

  it("le assegnazioni si leggono con i permessi di sempre e si scrivono solo dalle funzioni", () => {
    expect(SQL).toContain("alter table public.moduli_cantiere_assegnazioni enable row level security;");
    expect(SQL).toContain("grant select on public.moduli_cantiere_assegnazioni to authenticated;");
    expect(SQL).toContain("revoke insert, update, delete on public.moduli_cantiere_assegnazioni from authenticated, anon;");
    expect(SQL).toMatch(/has_permission_for_company\(\(select auth\.uid\(\)\), 'can_view_settings_orders', company_id\)/);
  });

  it("chi configura passa dagli stessi controlli di prima", () => {
    const g = SQL.slice(SQL.indexOf("function private.moduli_cantiere_assert_config"));
    for (const passo of ["public.utente_bloccato()", "public.assert_company_access(p_company_id)",
      "public.utente_sola_lettura(p_company_id)", "'can_edit_settings_orders'"]) {
      expect(g).toContain(passo);
    }
  });

  it("chi ha già un modulo non cambia comportamento: il backfill lo marca predefinito", () => {
    expect(SQL).toMatch(/update public\.moduli_cantiere m\s+set predefinito = true/);
    expect(SQL).toContain("set local lock_timeout = '3s';");
  });

  it("salvare non riusa più il modulo di rapportino che c'è già: così se ne può fare un secondo", () => {
    const salva = SQL.slice(SQL.indexOf("function public.moduli_cantiere_salva"));
    expect(salva).not.toMatch(/select id into v_id from public\.moduli_cantiere where company_id = p_company_id and tipo = 'rapportino'/);
    // Il primo modulo di un tipo nasce predefinito, gli altri no.
    expect(salva).toMatch(/v_predefinito := not exists \(select 1 from public\.moduli_cantiere/);
  });
});

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, profile: { company_id: "c1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) },
}));
const { useModuloScelto, useModuloVerbale, useScegliModulo } = await import("@/hooks/useModuliCantiere");

const avvolgi = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children) };
};

describe("useModuloVerbale", () => {
  beforeEach(() => { rpc.mockReset(); from.mockReset(); });

  it("legge il modello scelto per la commessa", async () => {
    rpc.mockResolvedValue({ data: { id: "v1", nome: "Collaudo infissi", schema: { blocchi: { foto: false }, campi: [], voci: ["Vetri"] } }, error: null });
    const { result } = renderHook(() => useModuloVerbale("o1"), avvolgi());
    await waitFor(() => expect(result.current.data?.id).toBe("v1"));
    expect(result.current.data?.nome).toBe("Collaudo infissi");
    expect(result.current.data?.schema.blocchi.foto).toBe(false);
    expect(rpc).toHaveBeenCalledWith("modulo_verbale_per_ordine", { p_order_id: "o1" });
  });

  it("senza scelta dell'azienda torna null: in cantiere restano tutti i modelli pronti", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { result } = renderHook(() => useModuloVerbale("o1"), avvolgi());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it.each(["PGRST202", "42883"])("con un database senza la funzione (%s) non è un errore", async (code) => {
    rpc.mockResolvedValue({ data: null, error: { code } });
    const { result } = renderHook(() => useModuloVerbale("o1"), avvolgi());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.isError).toBe(false);
  });
});

describe("la forzatura sulla commessa", () => {
  beforeEach(() => { rpc.mockReset(); from.mockReset(); });

  it("legge la colonna del tipo giusto", async () => {
    const select = vi.fn().mockReturnValue({ eq: () => ({ maybeSingle: async () => ({ data: { modulo_verbale_id: "v9" }, error: null as null }) }) });
    from.mockReturnValue({ select });
    const { result } = renderHook(() => useModuloScelto("o1", "verbale"), avvolgi());
    await waitFor(() => expect(result.current.data).toBe("v9"));
    expect(select).toHaveBeenCalledWith("modulo_verbale_id");
  });

  it("niente scelto vuol dire null, non un errore", async () => {
    from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { modulo_rapportino_id: null as string | null }, error: null as null }) }) }) });
    const { result } = renderHook(() => useModuloScelto("o1", "rapportino"), avvolgi());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it("scegliere «quello che decide l'azienda» azzera la colonna", async () => {
    const update = vi.fn().mockReturnValue({ eq: () => ({ select: async () => ({ error: null as null }) }) });
    from.mockReturnValue({ update });
    const { result } = renderHook(() => useScegliModulo("o1", "rapportino"), avvolgi());
    await result.current.mutateAsync(null);
    expect(update).toHaveBeenCalledWith({ modulo_rapportino_id: null });
    await result.current.mutateAsync("m2");
    expect(update).toHaveBeenLastCalledWith({ modulo_rapportino_id: "m2" });
  });
});
