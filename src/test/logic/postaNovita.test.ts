import { expect, it } from "vitest";
import { scegliNovita } from "@/lib/attivita/postaNovita";

const msg = (task_id: string, user_id: string, content: string, created_at: string, mention_user_id: string | null = null) =>
  ({ task_id, user_id, content, created_at, mention_user_id, notify_ids: null as string[] | null });
const ask = (id: string, kind: string, actor: string, recipient: string, subject: string | null, created_at: string, reference_id: string | null = null) =>
  ({ id, task_id: "t", kind, actor, recipient, subject, created_at, reference_id });

it("nella posta da leggere ignora i miei messaggi e tiene il più recente degli altri", () => {
  const out = scegliNovita("unread", "io", [
    msg("t", "io", "Rispondo io", "2026-12-22T10:00:00Z"),
    msg("t", "luca", "Foto\ncaricate", "2026-12-22T09:00:00Z"),
    msg("t", "luca", "Prima", "2026-12-22T08:00:00Z"),
  ], []);
  expect(out.get("t")).toMatchObject({ actor: "luca", text: "Foto caricate" });
});

it("mostra solo le richieste ancora aperte e rivolte a me", () => {
  const asks = [
    ask("chiusa", "review", "luca", "io", "Vecchio preventivo", "2026-12-22T12:00:00Z"),
    ask("ok", "approve", "io", "luca", null, "2026-12-22T12:30:00Z", "chiusa"),
    ask("aperta", "review", "luca", "io", "Nuovo preventivo", "2026-12-22T11:00:00Z"),
    ask("altrui", "review", "io", "luca", "Verbale", "2026-12-22T13:00:00Z"),
  ];
  expect(scegliNovita("review", "io", [], asks).get("t")?.text).toBe("Nuovo preventivo");
  expect(scegliNovita("waiting", "io", [], asks).get("t")?.text).toBe("Verbale");
  expect(scegliNovita("request", "io", [], asks).size).toBe(0);
});

it("nelle menzioni sceglie il messaggio che mi cita, non l'ultimo", () => {
  const out = scegliNovita("mentions", "io", [
    msg("t", "luca", "Altro", "2026-12-22T10:00:00Z"),
    msg("t", "luca", "@io guarda", "2026-12-21T10:00:00Z", "io"),
  ], []);
  expect(out.get("t")?.text).toBe("@io guarda");
});
