import { afterEach, describe, expect, it } from "vitest";
import { nuovoMomento, percheNonUscito, riepilogoSocial, siAnnullaSpostamento, siSposta } from "@/lib/social/riepilogo";
import { leggiBozza, salvaBozzaLocale, togliBozza, type BozzaLocale } from "@/lib/social/bozzaLocale";
import type { SocialScheduledPost } from "@/lib/social/types";

const ORA = new Date(2026, 8, 25, 12).getTime();
const il = (giorno: number, ore = 9, min = 0) => new Date(2026, 8, giorno, ore, min).toISOString();
const post = (id: string, x: Partial<SocialScheduledPost> = {}): SocialScheduledPost => ({
  id, platforms: ["facebook"], content_type: "post", text: id, hashtags: [], status: "scheduled", scheduled_at: il(28), created_at: il(20), ...x,
} as SocialScheduledPost);

describe("cosa esce, cosa aspetta, cosa non è uscito", () => {
  it("oggi e i prossimi sette giorni non si contano due volte; le bozze non contano", () => {
    const r = riepilogoSocial([post("oggi", { scheduled_at: il(25, 18) }), post("lun"), post("lontano", { scheduled_at: new Date(2026, 9, 20).toISOString() }), post("bozza", { status: "draft" })], ORA);
    expect(r.oggi.map((p) => p.id)).toEqual(["oggi"]);
    expect(r.prossimi.map((p) => p.id)).toEqual(["lun"]);
  });

  it("non usciti: falliti e in ritardo degli ultimi 30 giorni", () => {
    const r = riepilogoSocial([post("f", { status: "failed", scheduled_at: il(24) }), post("tardi", { scheduled_at: il(25, 7) }), post("vecchio", { status: "failed", scheduled_at: new Date(2026, 6, 1).toISOString() })], ORA);
    expect(r.nonUsciti.map((p) => p.id)).toEqual(["tardi", "f"]);
  });

  it("il motivo è in parole semplici e dice cosa fare; quello sconosciuto resta com'è arrivato", () => {
    const con = (error: string) => percheNonUscito(post("x", { status: "failed", publishResult: { facebook: { ok: false, error } } as SocialScheduledPost["publishResult"] }), null, ORA);
    expect(con("Error validating access token: Session has expired").rimedio).toBe("ricollega");
    expect(con("The aspect ratio is not supported")).toMatchObject({ rimedio: "modifica", frase: expect.stringContaining("un'altra foto") });
    expect(con("Rate limit reached").rimedio).toBe("riprova");
    expect(con("Errore mai visto").frase).toBe("Errore mai visto");
  });
});

describe("spostare un post trascinandolo", () => {
  it("sul mese tiene l'ora, sulla settimana i minuti", () => {
    const p = post("x", { scheduled_at: il(28, 9, 30) });
    expect(nuovoMomento(p, new Date(2026, 8, 30), null, ORA)).toEqual({ quando: il(30, 9, 30) });
    expect(nuovoMomento(p, new Date(2026, 8, 30), 17, ORA)).toEqual({ quando: il(30, 17, 30) });
    expect(nuovoMomento(p, new Date(2026, 8, 28), null, ORA)).toBeNull();
    expect(nuovoMomento(p, new Date(2026, 8, 25), null, ORA)).toBe("passato");
  });

  it("quello già uscito non si muove", () => {
    expect(siSposta(post("x", { status: "published", publishResult: { facebook: { ok: true } } as SocialScheduledPost["publishResult"] }), ORA)).toBe(false);
    expect(siSposta(post("x"), ORA)).toBe(true);
  });

  it("«Annulla» non c'è se rimettere l'ora di prima farebbe uscire subito il post", () => {
    expect(siAnnullaSpostamento(post("x"), ORA)).toBe(true);
    expect(siAnnullaSpostamento(post("x", { scheduled_at: il(25, 7) }), ORA)).toBe(false);
    expect(siAnnullaSpostamento(post("x", { scheduled_at: il(25, 7), status: "failed" }), ORA)).toBe(true);
  });
});

describe("la bozza che non si perde", () => {
  afterEach(() => window.localStorage.clear());
  const b: BozzaLocale = { tipo: "post", piattaforme: ["facebook"], argomento: null, testo: "Tetto finito", perPiattaforma: null, hashtags: ["tetto"], primoCommento: "", mediaUrl: null, extraMedia: [], destinazioni: {}, subito: false, data: "2026-10-01", ora: "09:00" };

  it("torna intera, separata per azienda e per post, e scade dopo sette giorni", () => {
    salvaBozzaLocale("az", b, undefined, ORA);
    expect(leggiBozza("az", undefined, ORA)).toEqual(b);
    expect(leggiBozza("altra", undefined, ORA)).toBeNull();
    expect(leggiBozza("az", "modifica-1", ORA)).toBeNull();
    expect(leggiBozza("az", undefined, ORA + 8 * 86_400_000)).toBeNull();
    togliBozza("az");
    expect(leggiBozza("az", undefined, ORA)).toBeNull();
  });

  it("vuota non si tiene, e un contenuto rovinato non rompe la pagina", () => {
    salvaBozzaLocale("az", { ...b, testo: " ", hashtags: [] }, undefined, ORA);
    expect(leggiBozza("az", undefined, ORA)).toBeNull();
    window.localStorage.setItem("social-bozza-v2:az", "{rotto");
    expect(leggiBozza("az")).toBeNull();
  });
});
