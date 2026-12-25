import { describe, expect, it } from "vitest";
import { azioneLeggibile, senzaSegreti } from "@/lib/admin/registroLeggibile";

describe("registro delle azioni", () => {
  it("dice le azioni in italiano e non perde quelle che non conosce", () => {
    expect(azioneLeggibile("plan.change")).toBe("Cambiato il piano");
    expect(azioneLeggibile("UPDATE companies")).toBe("Modifica: azienda");
    expect(azioneLeggibile("INSERT tabella_mai_vista")).toBe("Nuovo dato: tabella mai vista");
    expect(azioneLeggibile("cosa.nuova_qui")).toBe("Cosa nuova qui");
  });

  it("nasconde i segreti, anche quando il nome sta in key e il valore in value", () => {
    expect(senzaSegreti({ key: "resend_api_key", value: "abc", updated_at: "x" })).toEqual({ key: "resend_api_key", value: "•••• nascosto", updated_at: "x" });
    expect(senzaSegreti({ key: "maintenance_mode", value: "true" })).toEqual({ key: "maintenance_mode", value: "true" });
    expect(senzaSegreti({ nome: "a", interno: [{ access_token: "abc" }] })).toEqual({ nome: "a", interno: [{ access_token: "•••• nascosto" }] });
    expect(senzaSegreti({ stripe_publishable_key: "pk", openrouter_api_key_set: "true", password: "" })).toEqual({ stripe_publishable_key: "pk", openrouter_api_key_set: "true", password: "" });
  });
});
