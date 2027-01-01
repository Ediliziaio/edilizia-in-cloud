import { ingressoCinema } from "@/lib/planimetrie/cinemaCasa";
import { describe, expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { pianiDaPlanimetria } from "@/lib/planimetrie/tred";
import { carrello, dimensioniCinema, sequenzaCinema, type Cinema } from "@/lib/planimetrie/cinemaCasa";
import { allestisciVideo } from "@/components/planimetrie/tred/allestisciVideo";
import { naturaMorta } from "@/components/planimetrie/tred/setCinema";
import { Box3, Vector3 } from "three";

const doc = bilocale as unknown as Planimetria;
const piani = pianiDaPlanimetria(doc);
const pianta = piani[0].piante.fatto;
const scene = pianta.locali.map((l) => ({
  id: l.id,
  piano: piani[0].id,
  pianta,
  locale: l.id,
  nome: l.nome,
  movimento: "destra" as const,
}));
const op: Cinema = { piani, qualita: "hd", programma: "visita", esterno: true, tramonto: false };

describe("tour cinematografico", () => {
  it("adatta il lato corto e la frequenza", () => {
    expect(dimensioniCinema("hd", "16:9")).toEqual({ larghezza: 1280, altezza: 720, fps: 24 });
    expect(dimensioniCinema("full", "9:16")).toEqual({ larghezza: 1080, altezza: 1920, fps: 30 });
    expect(dimensioniCinema("fluida", "1:1")).toEqual({ larghezza: 1080, altezza: 1080, fps: 60 });
    expect(dimensioniCinema("uhd", "16:9")).toEqual({ larghezza: 3840, altezza: 2160, fps: 30 });
  });
  it("antepone il volo senza mutare la sequenza", () => {
    const clip = sequenzaCinema(scene, op);
    expect(clip[0].esterno).toBe(true);
    expect(clip.slice(1)).toEqual(scene);
    expect(() => sequenzaCinema([], op)).toThrow();
  });
  it("abbina il prima al dopo per ID e rifiuta stanze mancanti", () => {
    const confronto = { ...op, programma: "confronto" as const };
    expect(sequenzaCinema(scene, confronto).map((s) => s.fase)).toEqual(
      scene.flatMap(() => ["fatto", "progetto"]),
    );
    expect(() => sequenzaCinema([{ ...scene[0], locale: "eliminato" }], confronto)).toThrow(/identificativo/);
  });
  it("il movimento si arresta davanti a un arredo", () => {
    const stanza = {
      ...scene[0],
      pianta: {
        ...pianta,
        muri: [],
        elementi: [],
        locali: [
          {
            ...pianta.locali[0],
            contorno: [
              { x: 0, y: 0 },
              { x: 500, y: 0 },
              { x: 500, y: 500 },
              { x: 0, y: 500 },
            ],
          },
        ],
      },
    } as (typeof scene)[number];
    const camera = {
      posizione: [1, 1.5, 1] as [number, number, number],
      guarda: [4, 1.5, 1] as [number, number, number],
      fov: 64,
    };
    expect(carrello(stanza, "fatto", camera)[0]).toBeGreaterThan(0.6);
    stanza.pianta.elementi = [
      {
        tipo: "armadio",
        id: "a",
        centro: { x: 150, y: 100 },
        rotazione: 90,
        larghezza: 100,
        profondita: 50,
      },
    ];
    expect(carrello(stanza, "fatto", camera)[0]).toBeLessThan(0.12);
  });
  it("collega gli arredi suggeriti al locale, senza salvare i soprammobili", () => {
    const video = allestisciVideo(doc, scene, "organico");
    const tavolo = video[0].pianta.elementi.find((e) => e.tipo === "tavolino");
    expect(tavolo?.localeId).toBe(scene[0].locale);
    const misura = new Box3().setFromObject(naturaMorta()).getSize(new Vector3());
    expect(misura.y).toBeGreaterThan(0.3);
    expect(misura.x).toBeLessThan(0.55);
    expect(pianta.elementi.some((e) => e.tipo === "tavolino")).toBe(false);
  });
});

it("attraversa soltanto l'apertura reale fra locali adiacenti e rinuncia davanti a un ostacolo", () => {
  const pi = { ...pianta, elementi: pianta.elementi.filter(() => false) };
  const da = { ...scene[0], pianta: pi },
    a = { ...scene[1], pianta: pi };
  const ingresso = ingressoCinema(da, a, "fatto", "16:9")!;
  expect(ingresso?.porta).toBeTruthy();
  expect(ingressoCinema(da, { ...a, piano: "altro" }, "fatto", "16:9")).toBeUndefined();
  expect(ingressoCinema(da, { ...a, pianta: { ...pi, aperture: [] } }, "fatto", "16:9")).toBeUndefined();
  const [x, , z] = ingresso.camera.posizione;
  pi.elementi.push({
    tipo: "armadio",
    id: "blocco",
    centro: { x: x * 100, y: z * 100 },
    rotazione: 0,
    larghezza: 80,
    profondita: 50,
  });
  expect(ingressoCinema(da, a, "fatto", "16:9")).toBeUndefined();
});

it("mantiene la direzione e l'altezza durante il raccordo senza superare la soglia prevista", async () => {
  const { posaSoglia, raccordoTour } = await import("@/components/planimetrie/tred/raccordoTour");
  const pi: typeof pianta = { ...pianta, elementi: [] };
  const da = { ...scene[0], pianta: pi },
    a = { ...scene[1], pianta: pi };
  const r = ingressoCinema(da, a, "fatto", "16:9")!;
  expect(raccordoTour(undefined, a, "fatto", "16:9", "giorno")).toBeUndefined();
  expect(raccordoTour(da, a, "fatto", "9:16", "sera")).toBeTypeOf("function");
  expect(posaSoglia(r, -1)).toEqual(r.camera);
  for (const t of [0, 0.25, 0.5, 0.75, 1, 1.1]) {
    const c = posaSoglia(r, t);
    expect(c.posizione[1]).toBe(1.49);
    for (const i of [0, 2])
      expect(c.guarda[i] - c.posizione[i]).toBeCloseTo(r.camera.guarda[i] - r.camera.posizione[i]);
  }
  expect(posaSoglia(r, 1).posizione).toEqual(r.camera.posizione.map((v, i) => v + r.delta[i]));
});
