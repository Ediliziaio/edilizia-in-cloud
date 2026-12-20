import { describe, expect, it } from "vitest";
import {
  descriviFinestra, motivoNonEliminabile, riassuntoFirma, validaBrand, valoriDaBrand,
  FRASE_USCITA_DEFAULT,
} from "@/components/admin/outreach/brandOutreach";
import { FRASE_USCITA_DEFAULT as FRASE_MOTORE } from "../../../supabase/functions/_shared/outreach-uscita";

const base = () => ({ ...valoriDaBrand(), name: "Marketing Edile" });

describe("brand dell'outreach", () => {
  it("la frase predefinita è la stessa del motore", () => {
    expect(FRASE_USCITA_DEFAULT).toBe(FRASE_MOTORE);
  });

  it("descriviFinestra comprime i giorni consecutivi e dice il sabato corto", () => {
    expect(descriviFinestra(null)).toBe("Lun–Ven · 8-19 · standard");
    expect(descriviFinestra({ days: [1, 2, 3, 4, 5, 6], startHour: 7, endHour: 20, timeZone: "Europe/Rome", endHourByDay: { "6": 13 } }))
      .toBe("Lun–Sab · 7-20, sab 7-13");
    expect(descriviFinestra({ days: [1, 3, 5], startHour: 9, endHour: 18, timeZone: "Europe/Rome" })).toBe("Lun Mer Ven · 9-18");
  });

  it("validaBrand rifiuta nome vuoto, reply-to e link sbagliati, tetto non intero, orari al contrario", () => {
    expect(validaBrand({ ...base(), name: "  " }).ok).toBe(false);
    expect(validaBrand({ ...base(), replyTo: "risposte" }).ok).toBe(false);
    expect(validaBrand({ ...base(), trackingBase: "http://link.it/l" }).ok).toBe(false);
    expect(validaBrand({ ...base(), nuoviAlGiorno: "3,5" }).ok).toBe(false);
    expect(validaBrand({ ...base(), finestra: { days: [], startHour: 8, endHour: 19, timeZone: "Europe/Rome" } }).ok).toBe(false);
    expect(validaBrand({ ...base(), finestra: { days: [1], startHour: 19, endHour: 8, timeZone: "Europe/Rome" } }).ok).toBe(false);
  });

  it("validaBrand pulisce i valori: vuoti a null, barra finale tolta, frase uguale alla predefinita non salvata", () => {
    const r = validaBrand({ ...base(), fromName: " ", trackingBase: "https://link.dominio.it/l/", nuoviAlGiorno: "5", frase: FRASE_USCITA_DEFAULT });
    expect(r.ok).toBe(true);
    if (!("patch" in r)) return;
    expect(r.patch.from_name).toBeNull();
    expect(r.patch.tracking_base_url).toBe("https://link.dominio.it/l");
    expect(r.patch.new_per_day).toBe(5);
    expect(r.patch.frase_uscita).toBeNull();
  });

  it("valoriDaBrand → validaBrand restituisce lo stesso brand", () => {
    const brand = {
      name: "ThermoDMR", from_name: "Filippo", reply_to: "a@b.it", signature: "Ciao", footer_address: "Via Roma 1",
      tracking_base_url: null as string | null, new_per_day: 5, stile_umano: true, frase_uscita_automatica: false, frase_uscita: "Rispondi no.",
      send_window: { days: [1, 2, 3, 4, 5, 6], startHour: 7, endHour: 20, timeZone: "Europe/Rome", endHourByDay: { "6": 13 } },
    };
    const r = validaBrand(valoriDaBrand(brand));
    expect(r.ok && r.patch).toEqual(brand);
  });

  it("riassuntoFirma: vince la firma della casella, si segnala solo chi resta senza", () => {
    expect(riassuntoFirma(null, 48, 48)).toEqual({ testo: "di ogni casella", tono: "ok" });
    expect(riassuntoFirma(null, 12, 10)).toEqual({ testo: "2 caselle senza firma", tono: "attenzione" });
    expect(riassuntoFirma("Saluti", 12, 0).tono).toBe("ok");
    expect(riassuntoFirma(null, 0, 0).testo).toBe("nessuna");
  });

  it("un brand con sequenze attive non si elimina", () => {
    expect(motivoNonEliminabile(0)).toBeNull();
    expect(motivoNonEliminabile(4)).toContain("4 sequenze attive");
  });
});
