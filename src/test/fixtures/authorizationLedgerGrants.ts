import { readFileSync } from "node:fs";
import { authorizationLedgerLinksFixture } from "./authorizationLedgerLinks";
/** Real permission save and delegation APIs/adapters, without replacing them. */
export const authorizationLedgerGrantsFixture = () => authorizationLedgerLinksFixture()
  + readFileSync("supabase/migrations/20290810176000_action_permissions_ledger_consultation_dependency.sql", "utf8")
  + readFileSync("supabase/migrations/20290810177000_action_permissions_ledger_grant_capacity.sql", "utf8");
