import { describe, expect, it } from "vitest";
import { cosaFareAzienda } from "@/lib/admin/cosaFareAzienda";
import { effettoStato, metodoValido } from "@/lib/admin/effettiAzienda";
import { DEMO_COMPANY_IDS } from "@/lib/constants/demoCompany";
import { scadutaDa } from "@/lib/admin/followUpDate";
import { statoAttivazione } from "@/hooks/useBillingActivationGate";

const DEMO = [...DEMO_COMPANY_IDS][0];
const OGGI = new Date("2026-12-25T10:00:00");
const cose = (dati: Partial<Parameters<typeof cosaFareAzienda>[0]>) =>
  cosaFareAzienda({ status: "active", trialEndsAt: null, paymentMethod: "stripe", ...dati }, OGGI).map((c) => c.breve);

describe("Cosa fare con un'azienda", () => {
  it("chi paga ed entra non ha niente da fare", () => {
    expect(cose({ lastAccess: "2026-12-24T09:00:00", stripeStatus: "active" })).toEqual([]);
  });
  it("mai entrata si dice solo quando lo si sa", () => {
    expect(cose({ lastAccess: null })).toEqual(["Mai entrata"]);
    expect(cose({ lastAccess: undefined })).toEqual([]);
    expect(cose({ lastAccess: "2026-11-25T09:00:00" })).toEqual(["Assente da 30 giorni"]);
  });
  it("mette prima la cosa più urgente", () => {
    expect(cose({ status: "trial", paymentMethod: "none", trialEndsAt: "2026-12-20T00:00:00", lastAccess: null })).toEqual(["Prova finita", "Mai entrata", "Manca il pagamento"]);
  });
  it("una prova che finisce oggi non è ancora finita", () => {
    expect(cose({ status: "trial", trialEndsAt: "2026-12-25T18:00:00" })).toEqual(["Prova finisce oggi"]);
  });
  it("la demo non è mai un problema", () => {
    expect(cose({ id: DEMO, paymentMethod: "none", lastAccess: null })).toEqual([]);
    expect(effettoStato("suspended", "none", DEMO)).toMatch(/demo/);
  });
  it("una regalata non deve pagare", () => {
    expect(cose({ paymentMethod: "comped" })).toEqual([]);
  });
});

describe("Cosa succede davvero, detto nelle conferme", () => {
  it.each(["none", "", "stripe", "sepa_debit", "bank_transfer", "other", "comped", "omaggio"])("«%s»: il metodo vale come nel blocco dell'app", (metodo) => {
    const blocco = statoAttivazione({ id: "azienda", status: "active", payment_method: metodo }, "company_admin");
    expect(metodoValido(metodo)).toBe(!blocco.isBlocked);
  });
  it("la sospensione non chiude fuori, la scadenza sì", () => {
    const stato = (status: string) => statoAttivazione({ id: "azienda", status, payment_method: "stripe" }, "company_admin").isBlocked;
    expect(stato("suspended")).toBe(false);
    expect(effettoStato("suspended", "stripe")).toMatch(/Continua a entrare/);
    expect(stato("expired")).toBe(true);
    expect(effettoStato("expired", "stripe")).toMatch(/Nessuno può più lavorare/);
  });
});

it("un'attività è scaduta dal giorno dopo", () => {
  expect(scadutaDa("2026-12-25", OGGI)).toBeNull();
  expect(scadutaDa("2026-12-24", OGGI)).toBe("Scaduta da 1 giorno");
  expect(scadutaDa("2026-12-10", OGGI)).toBe("Scaduta da 15 giorni");
  expect(scadutaDa(null, OGGI)).toBeNull();
});
