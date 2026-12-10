import { describe, expect, it } from "vitest";
import { mapDbRowToPermissions, senzaScritture } from "@/hooks/usePermissions";

const capabilities = (row: Record<string, unknown> = {}) => {
  const p = mapDbRowToPermissions(row);
  return [p.canViewCompanyWhatsappInbox, p.canSendCompanyWhatsapp, p.canManageCompanyWhatsappQueue];
};

describe("Company WhatsApp raw permission capabilities", () => {
  it("fails closed without explicit raw rights", () => {
    expect(capabilities()).toEqual([false, false, false]);
  });
  it.each(["can_view_marketing_whatsapp", "can_view_marketing_opportunities", "can_edit_marketing_opportunities"])(
    "does not turn navigation aggregate %s into global WhatsApp authority", (permission) => {
      const p = mapDbRowToPermissions({ [permission]: true });
      expect(p.canViewMarketing || p.canEditMarketing).toBe(true);
      expect(capabilities({ [permission]: true })).toEqual([false, false, false]);
    },
  );
  it.each(["can_view_marketing_contacts", "can_view_marketing"])(
    "%s permits inbox reading without sending or queue management", (permission) => {
      expect(capabilities({ [permission]: true })).toEqual([true, false, false]);
    },
  );
  it("contact editing alone permits sending but does not permit queue or inbox reading", () => {
    expect(capabilities({ can_edit_marketing_contacts: true })).toEqual([false, true, false]);
  });
  it("integration editing permits sending without granting inbox or queue", () => {
    expect(capabilities({ can_edit_settings_integrations: true })).toEqual([false, true, false]);
  });
  it("raw marketing editing permits all three operations", () => {
    expect(capabilities({ can_edit_marketing: true })).toEqual([true, true, true]);
  });
  it.each(["can_edit_marketing_automations", "can_edit_automazioni"])(
    "raw %s permits queue management without unrelated CRM rights", (permission) => {
      expect(capabilities({ [permission]: true })).toEqual([false, false, true]);
    },
  );
  it("read-only keeps explicit read rights but blocks mutation and edit-derived reads", () => {
    expect(capabilities({ sola_lettura: true, can_edit_marketing: true, can_edit_settings_integrations: true })).toEqual([false, false, false]);
    expect(capabilities({ sola_lettura: true, can_view_marketing_contacts: true, can_edit_marketing: true })).toEqual([true, false, false]);
  });
  it.each(["only_assigned", "only_my_warehouse"])(
    "%s confines all global WhatsApp operations to native records", (scope) => {
      expect(capabilities({ [scope]: true, can_view_marketing_contacts: true, can_edit_marketing: true })).toEqual([false, false, false]);
    },
  );
  it("office read-only role conversion also disables the specially named send capability", () => {
    const p = senzaScritture(mapDbRowToPermissions({ can_edit_marketing: true }));
    expect(p.canSendCompanyWhatsapp).toBe(false);
    expect(p.canManageCompanyWhatsappQueue).toBe(false);
  });
});
