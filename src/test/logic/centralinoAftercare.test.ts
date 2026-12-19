import { describe, it, expect, vi } from "vitest";
import {
  aftercareConfirmed,
  fishAftercare,
} from "../../../supabase/functions/_shared/fishAftercare";
import { centralinoWhatsApp } from "../../../supabase/functions/_shared/centralinoWa";
import { enabledFishTools } from "../../../supabase/functions/_shared/fishAgentConfig";
import type { FishAssistanceCase } from "../../../shared/fish/assistance";
const dialog = (q: string, a = "Sì, confermo") => [
  { role: "assistant", content: q },
  { role: "user", content: a },
];
const p = {
  azione: "sposta",
  data_originale: "2027-05-07",
  ora_originale: "11:00",
  data: "2027-05-09",
  ora: "12:30",
  verifica: "token",
};
const q =
  "Conferma di spostare l’appuntamento dal 07/05/2027 alle 11:00 al 09/05/2027 alle 12:30?";
const wa = "Desidera conferma e promemoria WhatsApp su questo numero?";
const cancel =
  "Conferma di annullare l’appuntamento del 07/05/2027 alle 11:00?";
const current = {
  id: "case",
  company_id: "company",
  identity_verified_at: "today",
  customer_id: "customer",
} as FishAssistanceCase;
describe("Modifiche della prenotazione", () => {
  it("abilita i nuovi strumenti solo nel flusso completo con agenda", () => {
    const list = (flow_id: string, enabled = true) =>
      enabledFishTools({
        tools_config: {
          fish: { flow_id },
          edilizia_tools: { create_appointment: { enabled } },
        },
      });
    expect(list("support_appointment")).toContain("gestisci_prenotazione");
    expect(list("support_appointment")).toContain("avvisi_whatsapp");
    expect(list("support_appointment", false)).not.toContain("avvisi_whatsapp");
    expect(list("appointment")).not.toContain("gestisci_prenotazione");
  });
  it("verifica azione, orario vecchio e nuovo e conferma", () => {
    expect(aftercareConfirmed(dialog(q), p)).toBe(true);
    expect(aftercareConfirmed(dialog(q), { ...p, ora: "13:00" })).toBe(false);
    expect(aftercareConfirmed(dialog(q), { ...p, azione: "annulla" })).toBe(
      false,
    );
    expect(
      aftercareConfirmed(dialog(cancel), { ...p, azione: "annulla" }),
    ).toBe(true);
    expect(aftercareConfirmed(dialog(cancel), p)).toBe(false);
    expect(aftercareConfirmed(dialog(q, "Sì, ma alle 15"), p)).toBe(false);
  });
  it("non tocca il calendario prima della conferma", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { ok: true, appointment: "id", staff: "tech" },
    });
    const sync = vi.fn();
    const run = (answer: string) =>
      fishAftercare(
        { rpc } as never,
        current,
        "+390212345678",
        "gestisci_prenotazione",
        p,
        dialog(q, answer),
        sync,
      );
    expect(await run("No")).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
    expect(await run("Sì")).toMatchObject({ ok: true });
    expect(sync).toHaveBeenCalledWith(
      expect.objectContaining({ azione: "update-event", appointmentId: "id" }),
      expect.anything(),
    );
  });
  it("non ripete la modifica se la sincronizzazione esterna fallisce", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { ok: true, appointment: "id", staff: "tech" },
    });
    const result = await fishAftercare(
      { rpc } as never,
      current,
      "+390212345678",
      "gestisci_prenotazione",
      { ...p, azione: "annulla" },
      dialog(cancel),
      vi.fn().mockRejectedValue(new Error()),
    );
    expect(result).toMatchObject({ ok: true });
    expect(result.risposta).toContain("sincronizzazione");
    expect(rpc).toHaveBeenCalledOnce();
  });
});
describe("WhatsApp", () => {
  it("il consenso al ticket o all’appuntamento non vale per i messaggi", () => {
    expect(aftercareConfirmed(dialog(wa), { azione: "consenso" })).toBe(true);
    expect(aftercareConfirmed(dialog(q), { azione: "consenso" })).toBe(false);
    expect(
      aftercareConfirmed(dialog(wa, "Sì, anzi no"), { azione: "consenso" }),
    ).toBe(false);
    expect(
      aftercareConfirmed(
        dialog("Conferma di disattivare i promemoria WhatsApp di assistenza?"),
        { azione: "revoca" },
      ),
    ).toBe(true);
  });
  it.each([true, false])(
    "invia solo il modello con data e ora, esito %s",
    async (success) => {
      const rpc = vi
        .fn()
        .mockResolvedValueOnce({ data: {} })
        .mockResolvedValueOnce({
          data: {
            id: "request",
            company: "company",
            number: "sender",
            contact: "contact",
            phone: "+390212345678",
            date: "12/05/2027",
            time: "12:30",
            template: "visita",
            language: "it",
          },
        })
        .mockResolvedValue({ data: null });
      const invoke = vi.fn().mockResolvedValue({ data: { success } });
      const filter = { eq: () => filter };
      const update = vi.fn(() => filter);
      const result = await centralinoWhatsApp({
        rpc,
        functions: { invoke },
        from: () => ({ update }),
      } as never);
      expect(invoke).toHaveBeenCalledOnce();
      expect(invoke).toHaveBeenCalledWith("whatsapp-send", {
        body: expect.objectContaining({
          idempotency_key: "centralino:request",
          template: {
            name: "visita",
            language: "it",
            variables: { "1": "12/05/2027", "2": "12:30" },
          },
        }),
      });
      expect(result.sent).toBe(success ? 1 : 0);
      expect(update).toHaveBeenCalledWith({
        state: success ? "sent" : "review",
      });
    },
  );
});
it("nella verifica usa la data richiesta e gli orari del tecnico, senza salvare", async () => {
  const rpc = vi
    .fn()
    .mockResolvedValue({
      data: { verifica: "token", slot: ["12:30", "15:00"] },
    });
  const result = await fishAftercare(
    { rpc } as never,
    current,
    "+390212345678",
    "gestisci_prenotazione",
    { ...p, azione: "verifica" },
    [],
  );
  expect(result).toMatchObject({ verifica: "token", slot: ["12:30", "15:00"] });
  expect(rpc).toHaveBeenCalledWith(
    "centralino_manage_booking",
    expect.objectContaining({
      p_action: "verifica",
      p_date: p.data,
      p_nonce: null,
      p_start: null,
    }),
  );
});
it("non confonde dieci con dieci e mezza", () => {
  const question =
    "Conferma di annullare l’appuntamento del 07/05/2027 alle dieci e mezza?";
  const params = { ...p, azione: "annulla", ora_originale: "10:00" };
  expect(aftercareConfirmed(dialog(question), params)).toBe(false);
  expect(
    aftercareConfirmed(dialog(question), { ...params, ora_originale: "10:30" }),
  ).toBe(true);
});
