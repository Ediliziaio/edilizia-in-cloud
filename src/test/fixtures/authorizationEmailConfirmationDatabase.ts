import { readFileSync } from "node:fs";
import { authorizationEmailDatabase } from "./authorizationEmailDatabase";

/** Captured native commands, real whitelist and source RLS. Only module tables
 * and permission helpers outside this boundary are controlled dependencies. */
export async function authorizationEmailConfirmationDatabase() {
  const db = await authorizationEmailDatabase();
  await db.exec("ALTER TYPE public.app_role ADD VALUE 'worker'");
  const whitelist = readFileSync(
    "supabase/migrations/20270529140000_email_ai_acl_staff_cliente.sql",
    "utf8",
  ).match(
    /CREATE OR REPLACE FUNCTION public\.is_email_staff_interno\(\)[\s\S]*?\$\$;/,
  )![0];
  await db.exec(whitelist);
  const files = [
    "20270530100000_email_ai_estrazione_allegati",
    "20270531100000_email_ai_ddt_carico",
    "20270602100000_email_ai_scadenza_bozza",
    "20270601100000_email_ai_opportunita_bozza",
    "20270604100000_email_ai_evento_bozza",
  ];
  for (const file of files) {
    const sql = readFileSync(`supabase/migrations/${file}.sql`, "utf8");
    const table = sql.match(
      /CREATE TABLE IF NOT EXISTS public\.(email_[a-z_]+) \(([\s\S]*?)\n\);/,
    )![1];
    const block = sql.match(
      /CREATE TABLE IF NOT EXISTS public\.[a-z_]+ \(([\s\S]*?)\n\);/,
    )![1];
    for (
      const column of block.matchAll(
        /^\s+([a-z_]+)\s+(uuid|text\[\]|text|jsonb|numeric|timestamptz|int|date|boolean)\b/gm,
      )
    ) {
      await db.exec(
        `ALTER TABLE public.${table} ADD COLUMN IF NOT EXISTS ${column[1]} ${
          column[2]
        }`,
      );
    }
    await db.exec(
      `ALTER POLICY native_company ON public.${table} USING(company_id=public.get_effective_company_id() AND public.is_email_staff_interno()) WITH CHECK(company_id=public.get_effective_company_id() AND public.is_email_staff_interno())`,
    );
  }
  await db.exec(
    `ALTER TABLE public.email_ddt_carico ADD COLUMN IF NOT EXISTS da_abbinare jsonb;
 CREATE TABLE public.scadenze(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,tipo text,description text,amount numeric,due_date date,status text,paid_amount numeric,is_recurring boolean,is_auto_generated boolean,auto_source text,is_previsionale boolean,email_id uuid,email_documento_estratto_id uuid,created_by uuid,invoice_id uuid);
 CREATE FUNCTION public.puo_incassare_fatture(uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.puo_gestire_scadenze(c uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(auth.uid(),'can_manage_payments',c)$$;
 ALTER TABLE public.scadenze ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.scadenze TO authenticated;
 CREATE POLICY native_deadline_source ON public.scadenze FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND public.puo_gestire_scadenze(company_id));`,
  );
  for (
    const name of [
      "183000_action_permissions_email_private_resources",
      "184000_action_permissions_email_personal_grants",
      "185000_action_permissions_email_document_receipts",
      "187000_action_permissions_email_confirmations",
    ]
  ) {
    await db.exec(
      readFileSync(`supabase/migrations/20290810${name}.sql`, "utf8"),
    );
  }
  return db;
}
