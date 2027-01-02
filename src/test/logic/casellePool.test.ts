import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  letturaFerma, normalizzaDominio, passaFiltro, problemiCasella, tettoDominioAbituale, tonoCasella, type CasellaPool,
} from "@/components/admin/outreach/casellePool";

const adesso = new Date("2026-12-17T12:00:00Z");
const casella = (x: Partial<CasellaPool> = {}): CasellaPool & { email: string } => ({
  email: "marco@dominio.it", status: "warming", provider: "smtp", connection_status: "ok", secret_ref: "ref",
  imap_host: "imap.x", last_imap_check_at: "2026-12-17T11:45:00Z", bounce_count: 0, complaint_count: 0,
  daily_cap_target: 50, warmup_day: 94, warmup_base: 5, warmup_step: 5, ...x,
});

describe("caselle mittenti: stato", () => {
  it("warming al tetto pieno è Attiva; in salita resta warm-up (87 su 89 al 17/12/2026)", () => {
    expect(tonoCasella(casella())).toBe("active");
    expect(tonoCasella(casella({ warmup_day: 3 }))).toBe("warming");
    expect(tonoCasella(casella({ status: "paused" }))).toBe("paused");
    expect(tonoCasella(casella({ connection_status: "error" }))).toBe("error");
  });

  it("i filtri contano per tono vero", () => {
    expect(passaFiltro(casella(), "", "attive", adesso)).toBe(true);
    expect(passaFiltro(casella(), "", "salita", adesso)).toBe(false);
    expect(passaFiltro(casella({ connection_status: "error" }), "", "pausa", adesso)).toBe(false);
    expect(passaFiltro(casella({ connection_status: "error" }), "", "sistemare", adesso)).toBe(true);
    expect(passaFiltro(casella(), "luca", "tutte", adesso)).toBe(false);
  });
});

describe("caselle mittenti: cosa va sistemato", () => {
  it("casella a posto: niente", () => {
    expect(problemiCasella(casella(), adesso)).toEqual([]);
  });

  it("posta non letta da più di un giorno, anche se in pausa", () => {
    const c = casella({ status: "paused", last_imap_check_at: "2026-10-04T08:00:00Z" });
    expect(letturaFerma(c, adesso)).toBe("2026-10-04T08:00:00Z");
    expect(problemiCasella(c, adesso)).toEqual(["posta in arrivo non letta dal 04/10"]);
    expect(problemiCasella(c, new Date("2027-01-02T12:00:00Z"))).toEqual(["posta in arrivo non letta dal 04/10/26"]);
  });

  it("senza IMAP non si segnala la lettura; disattivata nemmeno", () => {
    expect(letturaFerma(casella({ imap_host: null, last_imap_check_at: null }), adesso)).toBeNull();
    expect(letturaFerma(casella({ status: "disabled", last_imap_check_at: null }), adesso)).toBeNull();
    expect(letturaFerma(casella({ last_imap_check_at: null }), adesso)).toBe("mai");
  });

  it("password mancante prima dell'errore di connessione, poi reputazione", () => {
    expect(problemiCasella(casella({ secret_ref: null, connection_status: "error", connection_error: "x" }), adesso)[0]).toBe("manca la password");
    expect(problemiCasella(casella({ connection_status: "error", connection_error: "smtp_timeout" }), adesso)[0]).toBe("connessione: smtp_timeout");
    expect(problemiCasella(casella({ bounce_count: 3, complaint_count: 34 }), adesso)).toEqual(["3 rimbalzi, 34 rifiuti per spam"]);
  });
});

describe("caselle mittenti: nuovo dominio", () => {
  it("pulisce link, indirizzi e www", () => {
    expect(normalizzaDominio("https://www.Mail-Edilizia.com/contatti", [])).toEqual({ dominio: "mail-edilizia.com" });
    expect(normalizzaDominio("marco@mkt.ediliziaincloud.com", [])).toEqual({ dominio: "mkt.ediliziaincloud.com" });
  });

  it("rifiuta doppioni e testo che non è un dominio", () => {
    expect(normalizzaDominio("dominio.it", ["Dominio.it"])).toEqual({ errore: "dominio.it c'è già" });
    expect("errore" in normalizzaDominio("ciao", [])).toBe(true);
    expect("errore" in normalizzaDominio("dominio .it", [])).toBe(true);
  });

  it("propone il tetto più usato", () => {
    expect(tettoDominioAbituale([120, 120, 200])).toBe(120);
    expect(tettoDominioAbituale([])).toBe(120);
  });
});

describe("lettura della posta: anche le caselle in pausa", () => {
  it("outreach-imap-poll legge active, warming e paused", () => {
    const src = readFileSync(resolve(__dirname, "../../../supabase/functions/outreach-imap-poll/index.ts"), "utf8");
    expect(src).toMatch(/const STATI_DA_LEGGERE = \["active", "warming", "paused"\]/);
    expect(src).not.toMatch(/\.in\("status", \["active", "warming"\]\)/);
  });
});

import { dnsDaRiverificare, ultimaVerificaDns, problemiCasella as problemi2 } from "@/components/admin/outreach/casellePool";

describe("verifica DNS dei domini", () => {
  const adesso = new Date("2026-12-17T12:00:00Z");
  const nota = "Verifica 2026-09-16 10:42 (dns+elastic_email): SPF: v=spf1 … · DKIM: selettore \"key-x\" · DMARC: v=DMARC1";
  it("legge la data dalle note di outreach-verify-dns", () => {
    expect(ultimaVerificaDns(nota)).toBe("2026-09-16T10:42:00Z");
    expect(ultimaVerificaDns(null)).toBeNull();
    expect(ultimaVerificaDns("Verifica 2026-09-11 (test reale su Gmail): dkim=pass")).toBe("2026-09-11T12:00:00Z");
    expect(ultimaVerificaDns("appunto a mano")).toBeNull();
  });
  it("attivo ma verificato a settembre: da riverificare", () => {
    expect(dnsDaRiverificare({ status: "active", notes: nota }, adesso)).toBe(true);
  });
  it("attivo e verificato da poco: a posto", () => {
    expect(dnsDaRiverificare({ status: "active", notes: "Verifica 2026-12-10 08:00 (dns): ok" }, adesso)).toBe(false);
  });
  it("mai verificato o non attivo: da verificare", () => {
    expect(dnsDaRiverificare({ status: "active", notes: null }, adesso)).toBe(true);
    expect(dnsDaRiverificare({ status: "verifying", notes: "Verifica 2026-12-16 08:00 (dns): x" }, adesso)).toBe(true);
  });
});

describe("i rifiuti per spam non si chiamano lamentele", () => {
  it("una casella con 41 rifiuti lo dice così", () => {
    const p = problemi2({ status: "warming", provider: "smtp", secret_ref: "x", connection_status: "ok", bounce_count: 1, complaint_count: 41, daily_cap_target: 50, warmup_day: 90 });
    expect(p.join()).toContain("41 rifiuti per spam");
    expect(p.join()).not.toContain("lamentele");
  });
});

import { motivoSalute, saluteCasella } from "@/components/admin/outreach/casellePool";

describe("salute delle caselle: tasso quando si conoscono le spedite", () => {
  it("5 rimbalzi su 404 email (1,2%) sono ok; col solo numero erano «attenzione»", () => {
    expect(saluteCasella({ bounce_count: 5, complaint_count: 0 }, 404)).toBe("ok");
    expect(saluteCasella({ bounce_count: 5, complaint_count: 0 })).toBe("attenzione");
  });
  it("8% di rimbalzi = a rischio, come la pausa automatica", () => {
    expect(saluteCasella({ bounce_count: 8, complaint_count: 0 }, 100)).toBe("a rischio");
    expect(saluteCasella({ bounce_count: 6, complaint_count: 0 }, 162)).toBe("ok");
    expect(saluteCasella({ bounce_count: 5, complaint_count: 0 }, 100)).toBe("attenzione");
  });
  it("i rifiuti per spam contano: 41 su 143 è a rischio", () => {
    expect(saluteCasella({ bounce_count: 1, complaint_count: 41 }, 143)).toBe("a rischio");
  });
  it("con troppe poche spedite resta il conto assoluto", () => {
    expect(saluteCasella({ bounce_count: 10, complaint_count: 0 }, 12)).toBe("a rischio");
    expect(saluteCasella({ bounce_count: 1, complaint_count: 0 }, 12)).toBe("ok");
  });
  it("il motivo dice tasso e soglia", () => {
    expect(motivoSalute({ bounce_count: 5, complaint_count: 0 }, 404)).toContain("1,2%");
    expect(motivoSalute({ bounce_count: 5, complaint_count: 0 }, 404)).toContain("8%");
  });
});
