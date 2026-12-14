import { afterEach, expect, it, vi } from "vitest";
import { selezionaAllegati } from "@/lib/email/uploadAllegati";
import { verificaInvioEmail, verificaInvioPiattaforma } from "@/lib/email/esitoInvio";
import { inviaDaCasella } from "@/lib/email/inviaDaCasella";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
afterEach(() => {
  invoke.mockReset();
  vi.useRealTimers();
});
it("il reset del selettore non perde i file successivi", () => {
  const files = [{ name: "a", size: 5 }, { name: "b", size: 1024 * 1024 }, {
    name: "c",
    size: 1024 * 1024 + 1,
  }];
  const selezione = selezionaAllegati(files as unknown as FileList, 1);
  files.length = 0;
  expect(selezione.accettati.map((f) => f.name)).toEqual(["a", "b"]);
  expect(selezione.esclusi).toEqual(["c"]);
});
const recipient = "test@example.invalid";
it.each(["failed", "suppressed", "queued", "unknown"])(
  "non registra l'esito %s come inviato",
  (status) => {
    expect(() =>
      verificaInvioPiattaforma({ success: true, results: [{ recipient, status }] }, recipient)
    ).toThrow();
  },
);
it("verifica il destinatario effettivo", () => {
  const data = { success: true, results: [{ recipient, status: "sent" }] };
  expect(() => verificaInvioPiattaforma(data, recipient.toUpperCase())).not.toThrow();
  expect(() => verificaInvioPiattaforma(data, "altro@example.invalid")).toThrow();
});
it.each([
  "attachment_size_mismatch",
  "attachment_download_failed",
  "smtp_starttls_required",
  "smtp_invalid_address",
  "gmail_send_429",
  "outlook_send_413",
])("segnala %s senza mostrare dati tecnici", async (error) => {
  await expect(verificaInvioEmail({ ok: false, error }, null)).rejects.toThrow(
    /Allegato|sicura|indirizzi|Limite|troppo grande/,
  );
});
it("non ritenta da solo se manca la risposta", async () => {
  vi.useFakeTimers();
  invoke.mockImplementationOnce((_, { signal }) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("abort"))))
  );
  const esito = expect(inviaDaCasella("id")).rejects.toThrow("Invio da verificare");
  await vi.advanceTimersByTimeAsync(90001);
  await esito;
  expect(invoke).toHaveBeenCalledOnce();
});
