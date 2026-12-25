import { beforeEach, describe, expect, it, vi } from "vitest";
import { componiFlusso, dopoDi, personeCitate, pezziDiTesto, primoNonLetto } from "@/lib/chat/flussoMessaggi";
import { chiaveBozza, leggiBozza, scriviBozza } from "@/lib/chat/bozzeChat";
import { leggiUscita, mettiInUscita, riprendiUscita, riprovaUscita, togliDaUscita } from "@/lib/chat/postaInUscita";
import { svuotaTutteLeMemorie } from "@/lib/memorieDaSvuotare";

const m = (id: string, sender_id: string, created_at: string) => ({ id, sender_id, created_at });
const uscita = (id: string, canale = "c1") => ({ id, canale, companyId: "az", userId: "io", testo: id, rispostaA: null as string | null, file: null as File | null });

beforeEach(() => { sessionStorage.clear(); svuotaTutteLeMemorie(); });

describe("Messaggi della chat tra colleghi", () => {
  it("raggruppa i messaggi vicini della stessa persona e separa giorni e pause", () => {
    const righe = componiFlusso([
      m("a", "luca", "2026-12-24T09:00:00Z"), m("b", "luca", "2026-12-24T09:03:00Z"),
      m("c", "luca", "2026-12-24T09:30:00Z"), m("d", "sara", "2026-12-24T09:31:00Z"), m("e", "sara", "2026-12-25T09:31:00Z"),
    ], null);
    expect(righe.map((r) => r.primoDelGruppo)).toEqual([true, false, true, true, true]);
    expect(righe.map((r) => r.nuovoGiorno)).toEqual([true, false, false, false, true]);
  });

  it("il segno sta sul primo messaggio di un collega dopo l'ultima lettura, anche per pochi microsecondi", () => {
    const righe = [m("a", "luca", "2026-12-24T09:00:00.100200+00:00"), m("b", "io", "2026-12-24T09:01:00Z"), m("c", "luca", "2026-12-24T09:02:00Z")];
    expect(primoNonLetto(righe, "2026-12-24T09:00:00.100200+00:00", "io")).toBe("c");
    expect(primoNonLetto(righe, "2026-12-24T09:00:00.100100+00:00", "io")).toBe("a");
    expect(primoNonLetto(righe, "2026-12-24T10:00:00Z", "io")).toBeNull();
    expect(dopoDi("2026-12-24T09:00:00.100201+00:00", "2026-12-24T09:00:00.1002+00:00")).toBe(true);
  });

  it("«@Giulia puoi venire» cita Giulia, non «Giulia puoi»", () => {
    const persone = [{ id: "g", first_name: "Giulia", last_name: "Fontana" }, { id: "x", first_name: "Giu", last_name: "Rossi" }];
    expect(personeCitate("@Giulia puoi venire?", persone)).toEqual(["g"]);
    expect(personeCitate("scrivi a giulia", persone)).toEqual([]);
    expect(pezziDiTesto("@Giulia Fontana guarda https://a.it/x.", ["Giulia Fontana", "Giulia"]).map((p) => p.tipo)).toEqual(["menzione", "testo", "link", "testo"]);
  });
});

describe("Bozze", () => {
  it("ogni conversazione tiene la sua, per persona e per azienda", () => {
    scriviBozza(chiaveBozza("az", "io", "c1"), { testo: "a metà", rispostaA: "m1", file: [] });
    expect(leggiBozza(chiaveBozza("az", "io", "c1")).testo).toBe("a metà");
    for (const altra of [chiaveBozza("az", "io", "c2"), chiaveBozza("az", "altro", "c1"), chiaveBozza("az2", "io", "c1")]) expect(leggiBozza(altra).testo).toBe("");
    svuotaTutteLeMemorie(); // come ricaricando la pagina
    expect(leggiBozza(chiaveBozza("az", "io", "c1"))).toMatchObject({ testo: "a metà", rispostaA: "m1" });
  });
});

describe("Invio", () => {
  it("un invio fallito resta visibile e si riprova con lo stesso id", async () => {
    const ids: string[] = [];
    const spedisci = vi.fn(async (x: { id: string }) => { ids.push(x.id); if (ids.length === 1) throw new Error("rete"); });
    await mettiInUscita(uscita("m1"), spedisci);
    expect(leggiUscita()).toMatchObject([{ id: "m1", stato: "fallito" }]);
    await riprovaUscita("m1", spedisci);
    expect(ids).toEqual(["m1", "m1"]);
    expect(leggiUscita()).toMatchObject([{ id: "m1", stato: "inviato" }]);
    togliDaUscita(["m1"]);
    expect(leggiUscita()).toEqual([]);
  });

  it("se il messaggio era già arrivato non è un errore e non ne parte un secondo", async () => {
    await mettiInUscita(uscita("m1"), async () => { throw { code: "23505" }; });
    expect(leggiUscita()).toMatchObject([{ stato: "inviato" }]);
  });

  it("più messaggi di fila partono in ordine, ognuno dopo il precedente", async () => {
    const partiti: string[] = [];
    let libera = () => {};
    const primo = mettiInUscita(uscita("m1"), () => new Promise<void>((ok) => { partiti.push("m1"); libera = ok; }));
    const secondo = mettiInUscita(uscita("m2"), async () => { partiti.push("m2"); });
    await vi.waitFor(() => expect(partiti).toEqual(["m1"]));
    libera();
    await Promise.all([primo, secondo]);
    expect(partiti).toEqual(["m1", "m2"]);
  });

  it("dopo un ricaricamento ciò che era a metà torna come non inviato", async () => {
    await mettiInUscita(uscita("m1"), async () => { throw new Error("rete"); });
    svuotaTutteLeMemorie();
    expect(leggiUscita()).toEqual([]);
    riprendiUscita("az", "io");
    expect(leggiUscita()).toMatchObject([{ id: "m1", stato: "fallito" }]);
  });
});
