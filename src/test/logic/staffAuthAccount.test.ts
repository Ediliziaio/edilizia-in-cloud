import { describe, expect, it, vi } from "vitest";
import { createStaffAuthAccount, StaffAccountError } from "../../../supabase/functions/_shared/staffAuthAccount";

const duplicate: { data: null; error: { code: string; message: string } } = {
  data: null, error: { code: "email_exists", message: "User already registered" },
};
const success: { data: { user: { id: string } }; error: null } = {
  data: { user: { id: "new-id" } }, error: null,
};
function client(overrides: Record<string, { data: unknown; error: unknown }> = {}) {
  const admin = {
    createUser: vi.fn().mockResolvedValueOnce(duplicate).mockResolvedValue(success),
    listUsers: vi.fn().mockResolvedValue({ data: { users: [{ id: "old-id", email: "worker@example.test", created_at: "2020-01-01T00:00:00Z" }] }, error: null }),
    deleteUser: vi.fn().mockResolvedValue({ error: null }),
  };
  const from = vi.fn((table: string) => {
    const q = { select: () => q, eq: () => q, limit: () => q,
      maybeSingle: async () => overrides[table] ?? { data: null, error: null } };
    return q;
  });
  return { auth: { admin }, from };
}
const create = (db: ReturnType<typeof client>) => createStaffAuthAccount(db, " WORKER@EXAMPLE.TEST ", "safe-test-password", "company-a");

describe("creazione utenti: identità occupata e recupero incompleto", () => {
  it("crea normalmente e normalizza l'email", async () => {
    const db = client(); db.auth.admin.createUser.mockReset().mockResolvedValue(success);
    expect(await create(db)).toBe("new-id");
    expect(db.auth.admin.createUser).toHaveBeenCalledWith({ email: "worker@example.test", password: "safe-test-password", email_confirm: true });
    expect(db.auth.admin.listUsers).not.toHaveBeenCalled();
  });
  it("recupera un residuo senza profilo né altri accessi e ritenta la stessa email", async () => {
    const db = client();
    expect(await create(db)).toBe("new-id");
    expect(db.auth.admin.deleteUser).toHaveBeenCalledExactlyOnceWith("old-id");
    expect(db.auth.admin.createUser).toHaveBeenCalledTimes(2);
  });
  it.each([["company-a", "questa azienda"], ["company-b", "Da altre aziende"]])("distingue un profilo esistente in %s", async (companyId, message) => {
    const db = client({ profiles: { data: { id: "old-id", company_id: companyId }, error: null } });
    await expect(create(db)).rejects.toMatchObject({ status: 409, message: expect.stringContaining(message) });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("un errore di lettura profilo non autorizza la cancellazione", async () => {
    const db = client({ profiles: { data: null, error: { message: "Synthetic timeout" } } });
    await expect(create(db)).rejects.toMatchObject({ status: 503 });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("due richieste contemporanee non cancellano l'account che sta nascendo", async () => {
    const db = client();
    db.auth.admin.listUsers.mockResolvedValue({ data: { users: [{ id: "in-flight", email: "worker@example.test", created_at: new Date().toISOString() }] }, error: null });
    await expect(create(db)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("già in corso") });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it.each(["multi_company_access", "staff_permissions", "user_roles"])("conserva l'identità se ha ancora %s", async table => {
    const db = client({ [table]: { data: { user_id: "old-id" }, error: null } });
    await expect(create(db)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("accessi già configurati") });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it.each(["multi_company_access", "staff_permissions", "user_roles"])("con un errore su %s non elimina nulla", async table => {
    const db = client({ [table]: { data: null, error: { message: "Synthetic query error" } } });
    await expect(create(db)).rejects.toMatchObject({ status: 503 });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("un guasto di cancellazione non viene presentato come appartenenza a un'altra azienda", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const db = client(); db.auth.admin.deleteUser.mockResolvedValue({ error: { message: "Synthetic Auth failure" } });
      await expect(create(db)).rejects.toMatchObject({ status: 500, message: expect.stringContaining("account incompleto") });
      expect(db.auth.admin.createUser).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });
  it("la ricerca Auth fallita non diventa un falso conflitto tra aziende", async () => {
    const db = client(); db.auth.admin.listUsers.mockResolvedValue({ data: null, error: { message: "Synthetic network error" } });
    await expect(create(db)).rejects.toMatchObject({ status: 503 });
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("distingue il fallimento della creazione dopo il recupero", async () => {
    const db = client(); db.auth.admin.createUser.mockReset().mockResolvedValueOnce(duplicate).mockResolvedValueOnce({ data: null, error: { message: "Synthetic create error" } });
    await expect(create(db)).rejects.toMatchObject({ status: 503, message: expect.stringContaining("completare la creazione") });
  });
  it("gli errori diversi da email occupata non attivano il recupero", async () => {
    const db = client(); db.auth.admin.createUser.mockReset().mockResolvedValue({ data: null, error: { message: "Synthetic database failure" } });
    await expect(create(db)).rejects.toBeInstanceOf(StaffAccountError);
    expect(db.auth.admin.listUsers).not.toHaveBeenCalled();
    expect(db.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
});
