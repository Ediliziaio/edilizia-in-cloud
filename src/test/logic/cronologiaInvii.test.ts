import { expect, it } from "vitest";
import {
  cronologia,
  type Log,
} from "../../../supabase/functions/quote-send-history/history";

const r: Log = {
  id: "1",
  recipient: "test@example.org",
  sent_at: "2026-12-14T08:03:00Z",
  status: "sent",
  template_type: "quote_signature",
  metadata: null,
};
const firma = { id: "f", signer_email: " TEST@example.org ", created_by: "u" };
const evento = { request_id: "f", created_at: r.sent_at };
const profilo = { id: "u", first_name: "Ada", last_name: "Rossi" };
function invio(patch: Partial<Log> = {}, eventi = [evento], righe: Log[] = []) {
  return cronologia([{ ...r, ...patch }, ...righe], [firma], eventi, [
    profilo,
  ])[0];
}
it("distingue il mittente registrato dal creatore della firma e limita i campi esposti", () => {
  expect(
    invio({
      metadata: {
        quote_sender_name: " Mario Verdi ",
        quote_revision: 2,
        cointestatario: true,
      },
    }),
  ).toEqual({
    id: "1",
    destinatario: r.recipient,
    quando: r.sent_at,
    tipo: "Firma · cointestatario",
    esito: "sent",
    mittente: "Mario Verdi",
    versione: 2,
  });
});
it("risale alla firma storica univoca", () =>
  expect(invio().mittente).toBe("Ada Rossi"));
it.each([
  { status: "failed" },
  { recipient: "altro@example.org" },
  { template_type: "quote_pdf_semplice" },
  { sent_at: "2025-01-01T00:00:00Z" },
  { metadata: { signature_request_id: "altra" } },
])(
  "evita attribuzioni improprie %j",
  (patch) => expect(invio(patch).mittente).toBeNull(),
);
it("due firme possibili", () =>
  expect(invio({}, [evento, evento]).mittente).toBeNull());
it("due tentativi possibili", () =>
  expect(invio({}, [evento], [{ ...r, id: "2" }]).mittente).toBeNull());
it("nessun riscontro", () => expect(invio({}, []).mittente).toBeNull());
it("stato non riconosciuto", () =>
  expect(invio({ status: "altro" }).esito).toBe("unknown"));
it("PDF fallito con operatore", () =>
  expect(
    invio({
      template_type: "quote_pdf_semplice",
      status: "failed",
      metadata: { quote_sender_name: "Ada" },
    }),
  ).toMatchObject({ tipo: "PDF", esito: "failed", mittente: "Ada" }));
