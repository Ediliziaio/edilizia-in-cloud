import { readFileSync } from "node:fs";
import { authorizationEmailConfirmationDatabase } from "./authorizationEmailConfirmationDatabase";
export async function authorizationEmailRulesDatabase() {
  const db = await authorizationEmailConfirmationDatabase();
  for (
    const [file, tables] of [["20270609100000_email_ai_sequenze", [
      "sequenze",
      "sequenze_esecuzioni",
      "sequenze_invii",
    ]], ["20270529110000_email_ai_routing_rules", ["email_regole"]]] as const
  ) {
    const sql = readFileSync(`supabase/migrations/${file}.sql`, "utf8");
    for (const table of tables) {
      const block = sql.match(
        new RegExp(
          `CREATE TABLE IF NOT EXISTS public\\.${table} \\(([\\s\\S]*?)\\n\\);`,
        ),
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
      if (table !== "email_regole") {
        await db.exec(
          `ALTER POLICY native_company ON public.${table} USING(company_id=public.get_effective_company_id() AND public.is_email_staff_interno()) WITH CHECK(company_id=public.get_effective_company_id() AND public.is_email_staff_interno())`,
        );
      }
    }
  }
  await db.exec(
    `ALTER TABLE public.mittenti_noti ADD COLUMN IF NOT EXISTS is_blacklist boolean DEFAULT false;
 CREATE TABLE public.email_metriche_giorno(company_id uuid,giorno date,totale bigint,da_regola bigint,da_haiku bigint,da_manuale bigint,da_rivedere bigint);
 ALTER TABLE public.sequenze ALTER COLUMN created_at SET DEFAULT now(),ALTER COLUMN updated_at SET DEFAULT now();
 ALTER TABLE public.sequenze_esecuzioni ALTER COLUMN created_at SET DEFAULT now(),ALTER COLUMN updated_at SET DEFAULT now();
 ALTER TABLE public.sequenze_invii ALTER COLUMN creato_at SET DEFAULT now(),ALTER COLUMN stato SET DEFAULT 'in_attesa_conferma';
 UPDATE public.email_oauth_connections SET status='active',created_at=now();`,
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810188000_action_permissions_email_rules_commands.sql",
      "utf8",
    ),
  );
  return db;
}
