import { describe, expect, it } from "vitest";
import { azzeraDueFattori } from "../../../supabase/functions/_shared/azzeraDueFattori";

type Riga = Record<string, unknown>;

function dbFinto(t: Record<string, Riga[]>, rotta?: string) {
  return {
    from(nome: string) {
      const filtri: ((r: Riga) => boolean)[] = [];
      let cancella = false;
      let uno = false;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtri.push((r) => r[c] === v); return q; },
        maybeSingle: () => { uno = true; return q; },
        delete: () => { cancella = true; return q; },
        insert: async (r: Riga) => {
          if (nome === rotta) return { error: { code: "XX000" } };
          (t[nome] ??= []).push(r);
          return { error: null };
        },
        then: (ok: (x: unknown) => unknown) => {
          const righe = (t[nome] ?? []).filter((r) => filtri.every((f) => f(r)));
          if (cancella) t[nome] = t[nome].filter((r) => !righe.includes(r));
          return Promise.resolve(ok({ data: uno ? righe[0] ?? null : righe, error: null }));
        },
      };
      return q;
    },
  };
}

function scena() {
  return {
    profiles: [
      { id: "capo", company_id: "A", email: "capo@a.it" },
      { id: "operaio", company_id: "A", email: "op@a.it" },
      { id: "collega", company_id: "A", email: "col@a.it" },
      { id: "capoB", company_id: "B", email: "capo@b.it" },
      { id: "doppio", company_id: "A", email: "d@a.it" },
      { id: "root", company_id: "A", email: "root@x.it" },
    ],
    user_roles: [
      { user_id: "capo", role: "company_admin" }, { user_id: "operaio", role: "worker" },
      { user_id: "collega", role: "company_staff" }, { user_id: "capoB", role: "company_admin" },
      { user_id: "doppio", role: "company_staff" }, { user_id: "root", role: "super_admin" },
    ],
    multi_company_access: [{ user_id: "doppio", company_id: "B", access_role: "company_staff", status: "active", expires_at: null }],
    totp_secrets: ["operaio", "doppio", "root"].map((user_id) => ({ user_id, is_verified: true })),
    totp_backup_codes: [{ user_id: "operaio" }],
    user_audit_log: [] as Riga[],
  } as Record<string, Riga[]>;
}

const azzera = (t: Record<string, Riga[]>, callerId: string, targetId: string, companyId = "A", rotta?: string) =>
  azzeraDueFattori(dbFinto(t, rotta), {
    callerId, targetId, companyId,
    callerEmail: callerId === "root" ? "root@x.it" : "x@y.it",
    emailSuperAdmin: (e) => e === "root@x.it",
  });

describe("D: l'amministratore azzera l'app dei codici di un collaboratore", () => {
  it("azzera, lascia traccia nel registro", async () => {
    const t = scena();
    expect(await azzera(t, "capo", "operaio")).toMatchObject({ status: 200, email: "op@a.it" });
    expect(t.totp_secrets.map((r) => r.user_id)).toEqual(["doppio", "root"]);
    expect(t.totp_backup_codes).toEqual([]);
    expect(t.user_audit_log).toEqual([expect.objectContaining({ action: "two_factor_reset", actor_id: "capo", target_user_id: "operaio", company_id: "A" })]);
  });

  it.each([
    ["un non amministratore", "collega", "operaio", "A", 403],
    ["l'amministratore di un'altra azienda", "capoB", "operaio", "A", 403],
    ["passando l'id della propria azienda", "capoB", "operaio", "B", 404],
    ["chi appartiene anche ad altre aziende", "capo", "doppio", "A", 403],
    ["un super admin", "capo", "root", "A", 403],
    ["se stesso", "capo", "capo", "A", 400],
  ])("rifiuta: %s", async (_nome, chi, aChi, azienda, stato) => {
    const t = scena();
    expect((await azzera(t, chi, aChi, azienda)).status).toBe(stato);
    expect(t.totp_secrets).toHaveLength(3);
    expect(t.user_audit_log).toEqual([]);
  });

  it("il super admin può anche su chi lavora per più aziende", async () => {
    expect((await azzera(scena(), "root", "doppio")).status).toBe(200);
  });

  it("senza registro non si azzera", async () => {
    const t = scena();
    expect((await azzera(t, "capo", "operaio", "A", "user_audit_log")).status).toBe(500);
    expect(t.totp_secrets).toHaveLength(3);
  });
});
