import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyMediaRow } from "@/types/surveys";

const m = vi.hoisted(() => ({ carica: vi.fn(), utente: "tecnico-1" as string | null }));
vi.mock("@/lib/api/surveys", () => ({
  uploadMedia: m.carica,
  validateSurveyPhoto: (f: File) => (f.type.startsWith("image/") ? null : "Non è una foto."),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: m.utente ? { user: { id: m.utente } } : null } }) } },
}));

const foto = (nome = "finestra.jpg") => new File(["contenuto"], nome, { type: "image/jpeg" });
const riga = (id: string) => ({ id, survey_id: "s1", area_id: null, element_id: null }) as SurveyMediaRow;
const linea = (c: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, value: c });
/** Come chiudere e riaprire l'app: la memoria della pagina riparte da zero, l'archivio del telefono no. */
const riapri = async () => { vi.resetModules(); return import("@/lib/surveys/fotoInAttesa"); };

beforeEach(async () => {
  m.carica.mockReset();
  m.utente = "tecnico-1";
  localStorage.clear();
  await new Promise((ok) => { const r = indexedDB.deleteDatabase("sopralluoghi-foto"); r.onsuccess = r.onerror = r.onblocked = ok; });
  linea(true);
});

describe("foto del sopralluogo in attesa", () => {
  it("senza linea resta sul telefono, sopravvive alla chiusura dell'app e parte quando torna", async () => {
    linea(false);
    const prima = await riapri();
    expect(await prima.aggiungiFoto({ surveyId: "s1", checklistKey: "fronte" }, [foto()])).toEqual([]);
    expect(prima.statoFoto().foto).toHaveLength(1);
    expect(m.carica).not.toHaveBeenCalled();
    expect(localStorage.getItem(prima.SEGNO_FOTO)).toBe("1");
    const id = prima.statoFoto().foto[0].id;
    await prima.inviaFoto(); // il giro partito allo scatto finisce a vuoto, prima di chiudere

    const dopo = await riapri();
    const arrivate: string[] = [];
    dopo.ascoltaArrivi((r) => arrivate.push(r.id));
    m.carica.mockImplementation(async (_s: string, _f: File, o: { id: string }) => riga(o.id));
    linea(true);
    await dopo.inviaFoto();
    expect(m.carica).toHaveBeenCalledTimes(1);
    expect(m.carica.mock.calls[0][0]).toBe("s1");
    expect(m.carica.mock.calls[0][1].name).toBe("finestra.jpg");
    expect(m.carica.mock.calls[0][2]).toMatchObject({ id, type: "photo", checklistKey: "fronte" });
    expect(arrivate).toEqual([id]);
    expect(dopo.statoFoto().foto).toEqual([]);
    expect(localStorage.getItem(dopo.SEGNO_FOTO)).toBeNull();
  });

  it("se il gestionale rifiuta la foto non si perde, e il tentativo dopo usa lo stesso id", async () => {
    m.carica.mockRejectedValueOnce(new Error("Failed to fetch"));
    const f = await riapri();
    await f.aggiungiFoto({ surveyId: "s1" }, [foto()]);
    await f.inviaFoto();
    expect(f.statoFoto().foto).toHaveLength(1);
    expect(f.statoFoto().foto[0].tentativi).toBe(1);
    m.carica.mockImplementation(async (_s: string, _f: File, o: { id: string }) => riga(o.id));
    await f.inviaFoto();
    expect(m.carica.mock.calls[0][2].id).toBe(m.carica.mock.calls[1][2].id);
    expect(f.statoFoto().foto).toEqual([]);
  });

  it("scarta ciò che non è una foto e non mostra né manda le foto di un'altra persona", async () => {
    linea(false);
    const f = await riapri();
    expect(await f.aggiungiFoto({ surveyId: "s1" }, [new File(["x"], "nota.txt", { type: "text/plain" }), foto()])).toEqual(["Non è una foto."]);
    m.utente = "tecnico-2";
    linea(true);
    const altro = await riapri();
    await altro.inviaFoto();
    expect(altro.statoFoto().foto).toEqual([]);
    expect(m.carica).not.toHaveBeenCalled();
    // Il segno resta: la foto del primo tecnico è ancora qui.
    expect(localStorage.getItem(altro.SEGNO_FOTO)).toBe("1");
  });
});
