import { it, expect, vi, afterEach } from "vitest";
import { act, render, fireEvent, screen, cleanup } from "@testing-library/react";
import { FvMaps3D } from "@/components/fotovoltaico/tetto/FvMaps3D";
import { improntaSolar } from "@/components/fotovoltaico/tetto/improntaSolar";
import { pianoDaMappaFv } from "@/components/fotovoltaico/tetto/mappaGeometria";
import { disponiModuliAutomaticamente } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
const carica = vi.hoisted(() => vi.fn());
vi.mock("@/components/fotovoltaico/tetto/googleMapsJsFv", () => ({
  caricaGoogleMapsFv: carica,
  ascoltaErroreGoogleFv: () => () => {},
}));
afterEach(cleanup);
it("isola i tetti vicini e segnala il taglio", () => {
  const m = {
    w: 5,
    h: 3,
    passo: 0.5,
    nodata: null as null,
    valori: [0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0],
    gps: () => ({ lat: 0, lng: 0 }),
    pixel: () => ({ x: 0, y: 0 }),
  };
  expect(improntaSolar(m, 1, 1)).toMatchObject({ mq: 0.5, bordo: false });
  expect(improntaSolar(m, 4, 1)?.bordo).toBe(true);
  expect(improntaSolar(m, 3, 1)).toBeNull();
});
const origine = { lat: 45, lng: 9 };
const piano = pianoDaMappaFv(
  {
    versione: 1,
    origine,
    ricerca: { indirizzo: "Demo", posizione: origine },
    distanzaOstacoli: 0.3,
    falde: [
      {
        id: "f",
        nome: "Sud",
        punti: [
          { x: 0, y: 0 },
          { x: 12, y: 0 },
          { x: 12, y: 10 },
          { x: 0, y: 10 },
        ],
        inclinazione: 25,
        azimut: 180,
        inclinazioneStimata: false,
      },
    ],
  },
  { corto: 1.134, lungo: 1.762, stimato: false },
);
it("mostra l’alternativa se Maps manca", async () => {
  carica.mockRejectedValueOnce(Error());
  render(<FvMaps3D piano={piano} />);
  fireEvent.click(screen.getByText("Carica vista reale"));
  expect(await screen.findByRole("alert")).toBeTruthy();
});
it("mantiene la posa passando da prima a dopo", async () => {
  const disegno = disponiModuliAutomaticamente(piano, 3, false, "f");
  const m = document.createElement("section");
  m.dataset.testid = "maps";
  carica.mockResolvedValueOnce({
    importLibrary: async () => ({
      Map3DElement: class {
        constructor() {
          return m;
        }
      },
      Polygon3DElement: class {
        constructor() {
          return document.createElement("div");
        }
      },
    }),
  });
  render(<FvMaps3D piano={disegno} />);
  fireEvent.click(screen.getByText("Carica vista reale"));
  expect((await screen.findByTestId("maps")).childElementCount).toBe(3);
  fireEvent.click(screen.getByText("Nascondi pannelli"));
  expect(m.childElementCount).toBe(0);
  fireEvent.click(screen.getByText("Mostra pannelli"));
  expect(m.childElementCount).toBe(3);
});

it("permette di riprovare se Maps non risponde", async()=>{
 vi.useFakeTimers();
 try {
  carica.mockReturnValueOnce(new Promise(()=>{}));
  render(<FvMaps3D piano={piano}/>);
  fireEvent.click(screen.getByText("Carica vista reale"));
  await act(async()=>{await vi.advanceTimersByTimeAsync(25001);});
  expect(screen.getByText("Riprova")).toBeTruthy();
 } finally {vi.useRealTimers();}
});
