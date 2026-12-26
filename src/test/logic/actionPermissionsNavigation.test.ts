import { expect, it } from "vitest";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import {
  actionDestinationAccess,
  actionDestinationUrl,
  emailHomeUrl,
  actionDestinationTitle,
  sidebarDestinationAccess,
  standaloneWorkDiary,
  canEnterBomLibrary,
} from "@/lib/authorization/navigationAccess";
import current from "../fixtures/authorization-current-snapshots.json";
import today from "../fixtures/authorization-current-snapshots-20261205.json";

const base = (): Permissions => ({
  ...mapDbRowToPermissions({}),
  isAdmin: false,
  isLoading: false,
  canViewOrders: false,
  canManagePurchasing: false,
  canViewPrimaNota: false,
  canViewMarketingEmail: false,
  canViewGiornaleLavori: false,
  canViewBilling: false,
  canViewSmsMarketing: false,
});
const grant = (id: string): Permissions => ({
  ...base(),
  actionPolicy: {
    version: 1,
    actions: { [id]: { decision: "allow", scope: "company" } },
  },
});
it("keeps inherited navigation decisions and URLs for both independent current cohorts", () => {
  for (const cohort of [current, today])
    for (const sample of cohort.cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isAdmin: false,
        isLoading: false,
      };
      expect(actionDestinationAccess("/azienda/ordini", p)).toBe(
        p.canViewOrders || p.canManagePurchasing,
      );
      expect(actionDestinationAccess("/azienda/prima-nota", p)).toBe(
        p.canViewPrimaNota,
      );
      expect(actionDestinationAccess("/azienda/giornale-lavori", p)).toBe(
        p.canViewGiornaleLavori,
      );
      expect(actionDestinationAccess("/azienda/documenti", p)).toBe(
        p.canViewBilling,
      );
      expect(standaloneWorkDiary(p)).toBe(false);
      expect(actionDestinationAccess("/azienda/sms", p)).toBe(
        p.canViewSmsMarketing,
      );
      expect(actionDestinationUrl("/azienda/sms", p)).toBe("/azienda/sms");
      expect(actionDestinationAccess("/azienda/email", p)).toBe(
        p.canViewMarketingEmail,
      );
      expect(actionDestinationAccess("/azienda/marketing/email", p)).toBe(
        p.canViewMarketingEmail,
      );
      for (const url of [
        "/azienda/ordini?vista=tabella",
        "/azienda/email?cartella=sent",
        "/azienda/prima-nota#movimenti",
        "/azienda/marketing/email?tab=modelli",
        "/azienda/giornale-lavori?data=2026-12-05",
      ])
        expect(actionDestinationUrl(url, p)).toBe(url);
    }
});
it("keeps marketing results separate from the personal inbox and aggregate marketing flags", () => {
  const p = { ...grant("can_view_marketing_email.4"), canViewMarketing: true };
  expect(actionDestinationAccess("/azienda/marketing/email", p)).toBe(true);
  expect(actionDestinationUrl("/azienda/marketing/email", p)).toBe(
    "/azienda/marketing/email?tab=statistiche",
  );
  expect(emailHomeUrl(p)).toBeUndefined();
  expect(
    actionDestinationAccess("/azienda/marketing/email", {
      ...base(),
      canViewMarketing: true,
    }),
  ).toBe(false);
});
it.each([
  "can_view_orders.1",
  "can_view_prima_nota.1",
  "email_operativa.1",
  "can_view_giornale_lavori.1",
  "can_view_billing.1",
])(
  "reaches the specific new read grant %s without promoting coarse permissions",
  (id) => {
    const p = grant(id);
    const urls = {
      "can_view_orders.1": "/azienda/ordini",
      "can_view_prima_nota.1": "/azienda/prima-nota",
      "email_operativa.1": "/azienda/email",
      "can_view_giornale_lavori.1": "/azienda/giornale-lavori",
      "can_view_billing.1": "/azienda/documenti",
    };
    expect(actionDestinationAccess(urls[id as keyof typeof urls], p)).toBe(
      true,
    );
    expect(
      p.canViewOrders ||
        p.canViewPrimaNota ||
        p.canViewMarketingEmail ||
        p.canViewGiornaleLavori,
    ).toBe(false);
  },
);
it("keeps own reporting and office cancellation separate from journal entry", () => {
  for (const n of [2, 3, 4, 8, 9])
    expect(
      actionDestinationAccess(
        "/azienda/giornale-lavori",
        grant(`can_view_giornale_lavori.${n}`),
      ),
    ).toBe(false);
  const p = {
    ...base(),
    canViewGiornaleLavori: true,
    actionPolicy: {
      version: 1 as const,
      actions: {
        "can_view_giornale_lavori.1": {
          decision: "deny" as const,
          scope: "company" as const,
        },
      },
    },
  };
  expect(actionDestinationAccess("/azienda/giornale-lavori", p)).toBe(false);
});
it("reaches journal-only grants and preserves narrower sidebar tab permissions", () => {
  const p = grant("can_view_giornale_lavori.1");
  expect(standaloneWorkDiary(p)).toBe(true);
  expect(standaloneWorkDiary({ ...p, canManagePurchasing: true })).toBe(true);
  expect(standaloneWorkDiary({ ...p, canViewOrders: true })).toBe(false);
  expect(standaloneWorkDiary({ ...p, actionPolicyInvalid: true })).toBe(false);
  for (const id of [
    "can_view_billing.1",
    "can_view_marketing_email.4",
    "can_view_giornale_lavori.1",
  ])
    expect(
      sidebarDestinationAccess(
        {
          "can_view_billing.1": "/azienda/documenti",
          "can_view_marketing_email.4": "/azienda/marketing/email",
          "can_view_giornale_lavori.1": "/azienda/giornale-lavori",
        }[id]!,
        grant(id),
      ),
    ).toBe(true);
  expect(
    sidebarDestinationAccess(
      "/azienda/ordini?tab=programmazione",
      grant("can_view_orders.2"),
    ),
  ).toBeUndefined();
  expect(
    sidebarDestinationAccess(
      "/azienda/ordini?tab=acquisto",
      grant("can_view_orders.1"),
    ),
  ).toBeUndefined();
});
it("routes confirmation/rules-only access to the actual authorized page and never the inbox", () => {
  expect(emailHomeUrl(grant("email_operativa.10"))).toBe(
    "/azienda/email/documenti",
  );
  expect(
    actionDestinationUrl("/azienda/email", grant("email_operativa.11")),
  ).toBe("/azienda/email/ai");
  expect(
    actionDestinationTitle(
      "/azienda/email",
      "Email",
      grant("email_operativa.10"),
    ),
  ).toBe("Documenti da confermare");
  expect(emailHomeUrl(base())).toBeUndefined();
  expect(emailHomeUrl(grant("email_operativa.8"))).toBe(
    "/azienda/email/bonifica",
  );
  expect(
    actionDestinationTitle(
      "/azienda/email",
      "Email",
      grant("email_operativa.8"),
    ),
  ).toBe("Bonifica");
  expect(
    emailHomeUrl({ ...grant("email_operativa.10"), actionPolicyInvalid: true }),
  ).toBeUndefined();
});
it("keeps creation-only order access and applies a confirmed ledger read denial", () => {
  const p = grant("can_view_orders.2");
  p.actionPolicy!.actions["can_view_orders.1"] = {
    decision: "deny",
    scope: "company",
  };
  expect(actionDestinationAccess("/azienda/ordini", p)).toBe(true);
  expect(
    actionDestinationAccess("/azienda/prima-nota", {
      ...base(),
      canViewPrimaNota: true,
      actionPolicy: {
        version: 1,
        actions: {
          "can_view_prima_nota.1": { decision: "deny", scope: "company" },
        },
      },
    }),
  ).toBe(false);
});
it("leaves unrelated destinations and their native permission gates untouched", () => {
  expect(
    actionDestinationAccess("/azienda/clienti", grant("email_operativa.10")),
  ).toBeUndefined();
  expect(
    actionDestinationUrl(
      "/azienda/clienti?ricerca=abc",
      grant("email_operativa.10"),
    ),
  ).toBe("/azienda/clienti?ricerca=abc");
});

it.each([
  [1, "campagne"],
  [2, "invia"],
  [3, "panoramica"],
] as const)(
  "reaches SMS leaf %i without granting native setup or other channels",
  (n, tab) => {
    for (const solaLettura of [false, true]) {
      const p = { ...grant(`can_view_sms_marketing.${n}`), solaLettura };
      expect(sidebarDestinationAccess("/azienda/sms", p)).toBe(true);
      expect(actionDestinationAccess("/azienda/sms-marketing", p)).toBe(true);
      expect(actionDestinationUrl("/azienda/sms", p)).toBe(
        `/azienda/sms?tab=${tab}`,
      );
      expect(p.canViewSmsMarketing).toBe(false);
      expect(actionDestinationAccess("/azienda/marketing/email", p)).toBe(
        false,
      );
      expect(
        actionDestinationAccess("/azienda/sms", {
          ...p,
          actionPolicyInvalid: true,
        }),
      ).toBe(false);
    }
  },
);
it("retains native SMS settings entry when all leaf operations are denied", () => {
  const p = {
    ...base(),
    canViewSmsMarketing: true,
    actionPolicy: {
      version: 1 as const,
      actions: Object.fromEntries(
        [1, 2, 3].map((n) => [
          `can_view_sms_marketing.${n}`,
          { decision: "deny" as const, scope: "company" as const },
        ]),
      ),
    },
  };
  expect(actionDestinationAccess("/azienda/sms", p)).toBe(true);
  expect(actionDestinationUrl("/azienda/sms", p)).toBe("/azienda/sms");
  expect(
    actionDestinationAccess("/azienda/sms", {
      ...base(),
      canViewMarketing: true,
    }),
  ).toBe(false);
});

it("opens the independent BOM library frame without a mutating snapshot gate", () => {
  const p = grant("can_validate_bom.5");
  expect(canEnterBomLibrary(p)).toBe(true);
  expect(sidebarDestinationAccess("/azienda/scomposizioni", p)).toBe(true);
  expect(actionDestinationAccess("/azienda/ordini", p)).toBe(false);
  expect(canEnterBomLibrary({ ...p, actionPermissionsRevision: 42 })).toBe(
    true,
  );
  expect(canEnterBomLibrary({ ...p, solaLettura: true })).toBe(false);
  expect(canEnterBomLibrary({ ...p, actionPolicyInvalid: true })).toBe(false);
  expect(canEnterBomLibrary({ ...base(), canViewOrders: true })).toBe(true);
  expect(canEnterBomLibrary(grant("can_validate_bom.3"))).toBe(false);
});
