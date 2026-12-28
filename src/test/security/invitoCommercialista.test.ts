// 28/12/2026: i titolari ricevevano 403 invitando il commercialista, perché il ruolo si
// cercava in una tabella che non esiste. La regola sta in _shared/amministraAzienda.ts.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it.each(["invite-accountant-to-company", "update-accountant-company-access"])("%s chiede il ruolo nell'azienda giusta", (f) => {
  const s = readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
  expect(s).toMatch(/ruoliNellAzienda\(admin, callerId, (companyId|accessRow\.company_id)\)/);
  expect(s).not.toContain("user_company_memberships");
});
