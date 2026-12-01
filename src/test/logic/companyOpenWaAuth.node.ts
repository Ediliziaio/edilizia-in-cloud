// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../../../supabase/functions/_shared/companyOpenWaAuth";
import { requireAuth } from "../../../supabase/functions/_shared/auth";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
let ctx: Awaited<ReturnType<typeof makeDb>>,
  admin: any,
  permissions: Set<string>;
beforeEach(async () => {
  ctx = await makeDb();
  permissions = new Set();
  vi.stubGlobal("Deno", {
    env: {
      get: (k: string) =>
        k === "SUPER_ADMIN_EMAIL_ALLOWLIST"
          ? "authorized@example.test"
          : undefined,
    },
  });
  admin = {
    ...ctx.admin,
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { email: "authorized@example.test" } },
          error: null as null,
        }),
      },
    },
    rpc: async (name: string, args: any) =>
      name === "has_permission_for_company"
        ? {
          data: permissions.has(`${args._company_id}:${args._permission}`),
          error: null as null,
        }
        : ctx.admin.rpc(name, args),
  };
  await ctx.db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [
    USER,
    A,
  ]);
  await ctx.db.query("INSERT INTO user_roles VALUES($1,'company_staff')", [
    USER,
  ]);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await ctx.db.close();
});
const allow = (company = A) =>
  permissions.add(`${company}:can_view_marketing_contacts`);
const authorize = (company = A) =>
  authorizeCompanyOpenWa(admin, USER, company, ["can_view_marketing_contacts"]);
describe("Actual company authorization helper; permission RPC responses controlled", () => {
  it("rejects missing bearer credentials before constructing an SDK client", async () => {
    await expect(requireAuth(new Request("https://test"), {})).rejects
      .toMatchObject({ status: 401 });
  });
  it("denies a member without the requested permission", async () => {
    await expect(authorize()).rejects.toMatchObject({ status: 403 });
  });
  it("accepts a primary member with the company-specific permission", async () => {
    allow();
    await expect(authorize()).resolves.toBeUndefined();
  });
  it("does not trust permission approval without company membership", async () => {
    allow(B);
    await expect(authorize(B)).rejects.toMatchObject({ status: 403 });
  });
  it("denies a blocked member even if their permission is true", async () => {
    allow();
    await ctx.db.query("UPDATE profiles SET is_blocked=true");
    await expect(authorize()).rejects.toMatchObject({ status: 403 });
  });
  it("denies a missing profile", async () => {
    allow();
    await ctx.db.query("DELETE FROM profiles");
    await expect(authorize()).rejects.toMatchObject({ status: 403 });
  });
  it("accepts an active unexpired secondary-company grant", async () => {
    allow(B);
    await ctx.db.query(
      "INSERT INTO multi_company_access VALUES($1,$2,'active',now()+interval '1 hour')",
      [USER, B],
    );
    await expect(authorize(B)).resolves.toBeUndefined();
  });
  it.each(["suspended", "expired"])(
    "denies a %s secondary-company grant",
    async (status) => {
      allow(B);
      await ctx.db.query(
        "INSERT INTO multi_company_access VALUES($1,$2,$3,now()+interval '1 hour')",
        [USER, B, status === "expired" ? "active" : status],
      );
      if (status === "expired") {
        await ctx.db.query(
          "UPDATE multi_company_access SET expires_at=now()-interval '1 second'",
        );
      }
      await expect(authorize(B)).rejects.toMatchObject({ status: 403 });
    },
  );
  it("denies when permission lookup fails", async () => {
    admin.rpc = async () => ({ data: true, error: { message: "unavailable" } });
    await expect(authorize()).rejects.toMatchObject({ status: 403 });
  });
  it("accepts an active allowlisted Super Admin", async () => {
    await ctx.db.query("UPDATE user_roles SET role='super_admin'");
    await expect(requireCompanyOpenWaSuperAdmin(admin, USER)).resolves
      .toBeUndefined();
  });
  it("denies a blocked Super Admin on admin and tenant endpoints", async () => {
    await ctx.db.query("UPDATE user_roles SET role='super_admin'");
    await ctx.db.query("UPDATE profiles SET is_blocked=true");
    await expect(requireCompanyOpenWaSuperAdmin(admin, USER)).rejects
      .toMatchObject({ status: 403 });
    await expect(authorize(B)).rejects.toMatchObject({ status: 403 });
  });
  it("denies a stale Super Admin role outside the email allowlist", async () => {
    await ctx.db.query("UPDATE user_roles SET role='super_admin'");
    admin.auth.admin.getUserById = async () => ({
      data: { user: { email: "removed@example.test" } },
      error: null as null,
    });
    await expect(requireCompanyOpenWaSuperAdmin(admin, USER)).rejects
      .toMatchObject({ status: 403 });
    await expect(authorize(B)).rejects.toMatchObject({ status: 403 });
  });
  it("does not let a company admin manage global capacity", async () => {
    await ctx.db.query("UPDATE user_roles SET role='company_admin'");
    await expect(requireCompanyOpenWaSuperAdmin(admin, USER)).rejects
      .toMatchObject({ status: 403 });
  });
});

describe("Scoped staff safeguards",()=>{
 it.each(["only_assigned","only_my_warehouse"])("blocks company-wide access for %s but permits record authorization",async(flag)=>{
  allow();
  await ctx.db.query(`INSERT INTO staff_permissions(company_id,user_id,${flag}) VALUES($1,$2,true)`,[A,USER]);
  await expect(authorize()).rejects.toMatchObject({status:403});
  await expect(authorizeCompanyOpenWa(admin,USER,A,["can_view_marketing_contacts"],{allowRowScoped:true})).resolves.toBeUndefined();
 });
 it("blocks editing for read-only staff even when permission RPC permits it",async()=>{
  permissions.add(`${A}:can_edit_customers`);
  await ctx.db.query("INSERT INTO staff_permissions(company_id,user_id,sola_lettura) VALUES($1,$2,true)",[A,USER]);
  await expect(authorizeCompanyOpenWa(admin,USER,A,["can_edit_customers"],{allowRowScoped:true})).rejects.toMatchObject({status:403});
 });
});
