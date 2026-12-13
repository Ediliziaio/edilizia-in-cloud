import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import VideoCasaDialog from "@/components/planimetrie/VideoCasaDialog";
import { cameraVideo, istruzioniVideo } from "@/lib/planimetrie/regiaCasa";
import type { Telecamera3D } from "@/lib/planimetrie/tred";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import { creaWebm, estraiVp8 } from "@/lib/planimetrie/webmCasa";

afterEach(cleanup);
it("parte da una stanza selezionata e aggiorna tempi e ordine", () => {
  const d = bilocale as unknown as Planimetria;
  const p = d.livelli[0];
  render(
    <VideoCasaDialog
      documento={d}
      ambito="fatto"
      livello={p.id}
      locale={p.fatto.locali.find((l) => l.nome === "Bagno")!.id}
      chiudi={() => undefined}
    />,
  );
  expect(screen.getByText(/Sequenza · 5 s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Camera" }));
  expect(screen.getByText(/Sequenza · 6 s/)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Anticipa Camera"));
  expect(screen.getByText("1. Camera")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Rimuovi Camera"));
  fireEvent.click(screen.getByLabelText("Rimuovi Bagno"));
  expect(screen.getByText(/Crea video 3D/)).toBeDisabled();
});
it("ruota dalla stessa posizione senza alterare la telecamera originale", () => {
  const c: Telecamera3D = {
    posizione: [1, 1.6, 2],
    guarda: [1, 1.6, 0],
    fov: 60,
  };
  expect(cameraVideo(c, "destra", 1).guarda[0]).toBeGreaterThan(1);
  expect(cameraVideo(c, "sinistra", 1).guarda[0]).toBeLessThan(1);
  expect(cameraVideo(c, "zoom", 1).fov).toBeLessThan(60);
  expect(cameraVideo(c, "destra", 0).posizione).toEqual(c.posizione);
  expect(c.fov).toBe(60);
});
it("collega le scene ordinate alle immagini e rifiuta input incompleti", () => {
  const s = istruzioniVideo(
    [{ movimento: "zoom" }, { movimento: "sinistra" }],
    "9:16",
  );
  expect(s).toContain("3-6s @Image2: pan left");
  expect(() => istruzioniVideo([], "16:9")).toThrow();
  expect(() =>
    istruzioniVideo(Array(6).fill({ movimento: "zoom" }), "16:9"),
  ).toThrow();
  expect(() => estraiVp8(new ArrayBuffer(16))).toThrow();
  expect(() => creaWebm([], 640, 360)).toThrow();
});

it("ripristina ordine, formato e dettaglio solo nel contesto corretto", () => {
  const d = bilocale as unknown as Planimetria;
  const p = d.livelli[0];
  const apri = (memoria: string) =>
    render(
      <VideoCasaDialog
        documento={d}
        ambito="fatto"
        livello={p.id}
        memoria={memoria}
        chiudi={() => undefined}
      />,
    );
  const v = apri("prova-1");
  fireEvent.click(screen.getByRole("button", { name: /^Soggiorno/ }));
  fireEvent.click(screen.getByText("Aggiungi dettaglio"));
  fireEvent.change(screen.getByLabelText("Formato video"), {
    target: { value: "9:16" },
  });
  const oggetto = (
    screen.getAllByLabelText(/^Inquadra/)[1] as HTMLSelectElement
  ).value;
  expect(oggetto).toBeTruthy();
  expect(localStorage.getItem("eic.video.v1.prova-1")).not.toContain(
    "contorno",
  );
  v.unmount();
  const altra = apri("prova-2");
  expect(screen.getByText(/Sequenza · 0 s/)).toBeInTheDocument();
  altra.unmount();
  apri("prova-1");
  expect(screen.getByText(/Sequenza · 6 s/)).toBeInTheDocument();
  expect(screen.getByLabelText("Formato video")).toHaveValue("9:16");
  expect(screen.getAllByLabelText(/^Inquadra/)[1]).toHaveValue(oggetto);
  fireEvent.click(screen.getAllByLabelText(/^Rimuovi/)[0]);
  expect(screen.getByLabelText(/^Inquadra/)).toHaveValue(oggetto);
  fireEvent.click(screen.getByText("Svuota sequenza"));
  expect(localStorage.getItem("eic.video.v1.prova-1")).toBeNull();
});

it("ignora una bozza corrotta senza bloccare l’apertura", () => {
  const d = bilocale as unknown as Planimetria;
  localStorage.setItem("eic.video.v1.rotta", "{");
  render(
    <VideoCasaDialog
      documento={d}
      ambito="fatto"
      livello={d.livelli[0].id}
      memoria="rotta"
      chiudi={() => undefined}
    />,
  );
  expect(screen.getByText(/Sequenza · 0 s/)).toBeInTheDocument();
  localStorage.removeItem("eic.video.v1.rotta");
});

it("suggerisce altre scene senza sostituire la prima e permette di annullare",()=>{
  const documento = bilocale as unknown as Planimetria;
  const piano = documento.livelli[0];
  render(<VideoCasaDialog documento={documento} ambito="fatto" livello={piano.id}
    locale={piano.fatto.locali.find(l=>l.nome==="Bagno")!.id} chiudi={()=>undefined}/>);
  fireEvent.click(screen.getByText("Suggerisci scene del piano"));
  expect(screen.getByText("1. Bagno")).toBeInTheDocument();
  expect(screen.getByText(/^2\. /,{selector:"span"})).toBeInTheDocument();
  fireEvent.click(screen.getByText("Annulla modifica"));
  expect(screen.queryByText(/^2\. /,{selector:"span"})).not.toBeInTheDocument();
  expect(screen.getByText("1. Bagno")).toBeInTheDocument();
});
