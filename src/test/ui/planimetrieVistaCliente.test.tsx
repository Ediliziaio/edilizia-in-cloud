import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import VistaClienteDialog from "@/components/planimetrie/tred/VistaClienteDialog";
import { catturaVistaProgetto } from "@/components/planimetrie/tred/fotogramma";
import { salvaRenderVisita } from "@/lib/planimetrie/renderVisitaArchivio";
import { ASPETTO_PREDEFINITO } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred/adattatore";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: vi.fn() }));
vi.mock("@/lib/planimetrie/renderVisitaArchivio", () => ({ salvaRenderVisita: vi.fn() }));
vi.mock("@/lib/planimetrie/renderFotorealisticoLocale", () => ({
  fotorealisticoDisponibile: () => true, descrizioneMotoreFotorealistico: () => "Render locale",
}));
const pianta = pianteDaPlanimetria(bilocale as unknown as Planimetria).fatto;
const archivio = { planimetriaId: "p1", versione: 3, ambito: "fatto" };
const cattura = vi.mocked(catturaVistaProgetto);
function apri() {
  const onRender = vi.fn();
  render(<VistaClienteDialog aperto pianta={pianta} vista="fatto" aspetto={ASPETTO_PREDEFINITO} piano="Piano terra"
    pianoId="pt" versione={3} archivio={archivio} onChiudi={vi.fn()} onRender={onRender} />);
  return onRender;
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("usa la stessa scena e camera nell'anteprima e nel render, conserva archivio e impostazioni della vista", async () => {
  cattura.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  const onRender = apri();
  await screen.findByRole("img", { name: /Pianta arredata/ });
  fireEvent.click(screen.getByText("Spaccato 3D"));
  fireEvent.click(screen.getByRole("button", { name: "Ruota a destra di 45°" }));
  fireEvent.click(screen.getByRole("switch", { name: /Abbassa le pareti/ }));
  fireEvent.click(screen.getByRole("switch", { name: /Proponi finiture/ }));
  await screen.findByRole("img", { name: /Spaccato 3D/ });
  fireEvent.click(screen.getByRole("button", { name: "Render fotorealistico" }));
  const ultima = cattura.mock.lastCall![0];
  expect(onRender).toHaveBeenCalledOnce();
  const dati = onRender.mock.calls[0][0];
  expect(dati).toMatchObject({ archivio, versione: 3, vista: "fatto", varianteVista: expect.stringContaining("45"), pianoId: "pt" });
  expect(dati.scena).toBe(ultima.scena);
  expect(dati.telecamera).toBe(ultima.telecamera);
  expect(dati.pianta).toBe(ultima.pianta);
  expect(dati.pianta).not.toBe(pianta);
});
it("permette di ripetere una cattura fallita", async () => {
  cattura.mockRejectedValueOnce(new Error("GPU occupata")).mockResolvedValue(new Blob(["png"]));
  apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("GPU occupata");
  expect(screen.getByRole("button", { name: "Render fotorealistico" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await waitFor(() => expect(screen.getByRole("link", { name: /Scarica immagine/ })).toHaveAttribute("download", "Piano terra-Pianta arredata.png"));
});


it("salva nel PDF la sola anteprima scelta anche cambiando preset durante il salvataggio", async () => {
  const immagine = new Blob(["png"], { type: "image/png" });
  cattura.mockResolvedValue(immagine);
  let completa!: () => void;
  vi.mocked(salvaRenderVisita).mockImplementationOnce(() => new Promise(resolve => { completa = resolve; }));
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Includi nel PDF" }));
  expect(salvaRenderVisita).toHaveBeenCalledWith(archivio, expect.objectContaining({ id: "pt/vista-cliente/anteprima/alto-progetto",
    nome: "Pianta arredata", presentazioneCliente: "anteprima", render: immagine, anteprima: immagine }));
  fireEvent.click(screen.getByText("Spaccato 3D"));
  completa();
  expect(await screen.findByRole("button", { name: "Includi nel PDF" })).toBeEnabled();
  fireEvent.click(screen.getByText("Pianta arredata"));
  expect(await screen.findByRole("button", { name: "Aggiunto al PDF" })).toBeDisabled();
});

it("esporta e archivia l’ambiente selezionato separatamente dalla vista del piano", async () => {
  cattura.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  const onRender = apri();
  await screen.findByRole("img");
  const stanza = pianta.locali[1];
  const selettore = document.querySelector<HTMLSelectElement>("select[data-uniform-select-native]")!;
  fireEvent.change(selettore, { target: { value: stanza.id } });
  await screen.findByRole("img", { name: new RegExp(stanza.nome) });
  fireEvent.click(screen.getByRole("button", { name: "Render fotorealistico" }));
  const dati = onRender.mock.calls[0][0];
  expect(dati.pianta.locali).toEqual([stanza]);
  expect(dati.scena).toBe(cattura.mock.lastCall![0].scena);
  expect(dati.localeId).toBe(stanza.id);
  expect(screen.getByRole("link", { name: "Scarica immagine" }).getAttribute("download")).toContain(stanza.nome);
  fireEvent.click(screen.getByRole("button", { name: "Includi nel PDF" }));
  await screen.findByText("Aggiunto al PDF");
  expect(vi.mocked(salvaRenderVisita).mock.calls[0][1].id).toContain("ambiente-" + stanza.id);
  fireEvent.change(selettore, { target: { value: "" } });
  await screen.findByRole("img", { name: "Pianta arredata · Piano terra" });
  expect(screen.getByRole("button", { name: "Includi nel PDF" })).toBeEnabled();
});
