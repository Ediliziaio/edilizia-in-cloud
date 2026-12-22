import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeggiFotoProspetto } from "@/components/planimetrie/LeggiFotoProspetto";
import { bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { paretiDelLocale } from "@/lib/planimetrie/prospettoInterno";
import type { Elemento } from "../../../shared/planimetrie/modello";

const invoke = vi.hoisted(() => vi.fn());
const prepara = vi.hoisted(() => vi.fn(async (f: Blob, ..._resto: unknown[]) => ({ file: f, mime: "image/jpeg", larghezza: 3000, altezza: 4000 })));
const avvisi = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: avvisi }));
vi.mock("@/components/planimetrie/editor/generazione", () => ({
  preparaImmagine: prepara,
  inBase64: async () => "QUJD",
}));

const lette = { distanza: true, quota: true };
const prospetto = {
  leggibile: true, titolo: "Prospetto parete lavabo", rotazione_foto: 0,
  parete: { larghezza_cm: 232.5, altezza_cm: 270, altezza_rivestimento_cm: 225, misure_lette: { larghezza: true, altezza: false, altezza_rivestimento: true } },
  elementi: [{ tipo: "wc", etichetta: null as string | null, da_spigolo: "destra", distanza_cm: 20, quota_base_cm: 0, larghezza_cm: 35, altezza_cm: 45, misure_lette: { distanza: false, quota_base: false, larghezza: false, altezza: false } }],
  punti: [
    { tipo: "scarico", serve: "lavabo", da_spigolo: "destra", distanza_cm: 113, quota_cm: 48, interasse_cm: null as number | null, misure_lette: lette, nota: "H48" },
    { tipo: "presa", serve: null, da_spigolo: "sinistra", distanza_cm: 39, quota_cm: 110, interasse_cm: null as number | null, misure_lette: { distanza: false, quota: true }, nota: null },
  ],
  finiture: ["piastrelle 60x120 rettificate", "MOBILE MAREA"], avvisi: ["Controlla la quota della presa."], dubbi: [] as string[],
};

function apri() {
  const { locale, stato } = bagnoRettangolare();
  const parete = paretiDelLocale(locale, stato).find(p => Math.abs(p.lunghezza - 232) < 0.5)!;
  const onAggiungi = vi.fn<(e: Elemento) => void>();
  const onUsaRivestimento = vi.fn<(a: number) => void>();
  const onNoteFiniture = vi.fn<(r: string[]) => void>();
  const { container } = render(<LeggiFotoProspetto companyId="azienda-1" parete={parete} localeId={locale.id} esistenti={stato.elementi} rivestimentoInPianta={220} onUsaRivestimento={onUsaRivestimento} onNoteFiniture={onNoteFiniture} onAggiungi={onAggiungi} />);
  const scegli = () => fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "prospetto.jpg", { type: "image/jpeg" })] } });
  return { onAggiungi, onUsaRivestimento, onNoteFiniture, scegli };
}

describe("«Leggi la foto del prospetto»", () => {
  beforeEach(() => { invoke.mockReset(); avvisi.error.mockReset(); avvisi.success.mockReset(); });

  it("chiede la lettura del prospetto e non mette niente in pianta finché non si conferma", async () => {
    invoke.mockResolvedValue({ data: { success: true, prospetto }, error: null });
    const { onAggiungi, scegli } = apri();
    scegli();
    await screen.findByText(/Prospetto parete lavabo/);
    expect(invoke).toHaveBeenCalledWith("planimetria-genera", { body: { company_id: "azienda-1", ingresso: "prospetto", mime: "image/jpeg", file_base64: "QUJD", operazione_id: expect.any(String), larghezza: 3000, altezza: 4000 } });
    expect(onAggiungi).not.toHaveBeenCalled();
    expect(screen.getByText("Scarico · lavabo")).toBeInTheDocument();
    expect(screen.getByText("119 · H 48")).toBeInTheDocument();
    // La misura non scritta sul foglio porta la tilde; il wc già in pianta resta senza spunta.
    expect(screen.getByText("~39 · H 110")).toBeInTheDocument();
    expect(screen.getByText(/già in pianta/)).toBeInTheDocument();
    expect(screen.getByText(/rivestimento arriva a H 225, in pianta a H 220/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi 2 elementi" }));
    expect(onAggiungi).toHaveBeenCalledTimes(2);
    expect(onAggiungi.mock.calls.map(c => c[0].tipo).sort()).toEqual(["presa", "scarico"]);
    expect(onAggiungi.mock.calls.find(c => c[0].tipo === "scarico")![0]).toMatchObject({ quotaDaPavimento: 48, origine: "da_documento" });
    expect(onAggiungi.mock.calls.find(c => c[0].tipo === "presa")![0]).toMatchObject({ origine: "stimata" });
  });

  it("porta in pianta l'altezza del rivestimento letta sul foglio", async () => {
    invoke.mockResolvedValue({ data: { success: true, prospetto }, error: null });
    const { onUsaRivestimento, scegli } = apri();
    scegli();
    fireEvent.click(await screen.findByRole("button", { name: "Rivestimento del locale a H 225" }));
    expect(onUsaRivestimento).toHaveBeenCalledWith(225);
  });

  it("le finiture scritte sul foglio si mostrano e vanno nelle note del piastrellista", async () => {
    invoke.mockResolvedValue({ data: { success: true, prospetto }, error: null });
    const { onNoteFiniture, scegli } = apri();
    scegli();
    expect(await screen.findByText("piastrelle 60x120 rettificate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Metti nelle note del piastrellista" }));
    expect(onNoteFiniture).toHaveBeenCalledWith(["piastrelle 60x120 rettificate", "MOBILE MAREA"]);
  });

  it("togliendo la spunta l'elemento non entra", async () => {
    invoke.mockResolvedValue({ data: { success: true, prospetto }, error: null });
    const { onAggiungi, scegli } = apri();
    scegli();
    await screen.findByText("Presa");
    fireEvent.click(screen.getByRole("checkbox", { name: /Presa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi 1 elemento" }));
    expect(onAggiungi.mock.calls.map(c => c[0].tipo)).toEqual(["scarico"]);
  });

  it("se la foto non si legge dice il motivo e che fine ha fatto il credito", async () => {
    invoke.mockResolvedValue({ data: null, error: { context: { status: 422, json: async () => ({ success: false, messaggio: "Nella foto non si riconosce un prospetto.", stato_credito: "rimborsato" }) } } });
    const { onAggiungi, scegli } = apri();
    scegli();
    await waitFor(() => expect(avvisi.error).toHaveBeenCalledWith("Nella foto non si riconosce un prospetto. Il credito è stato rimborsato."));
    expect(onAggiungi).not.toHaveBeenCalled();
    expect(screen.queryByText(/Aggiungi/)).toBeNull();
    // Il motivo resta scritto sotto il pulsante, non solo nell'avviso che sparisce.
    expect(screen.getByRole("alert")).toHaveTextContent("Nella foto non si riconosce un prospetto. Il credito è stato rimborsato.");
  });

  it("foto della parete sbagliata: propone quella larga come il foglio e rimappa senza rileggere", async () => {
    invoke.mockResolvedValue({ data: { success: true, prospetto }, error: null });
    const { locale, stato } = bagnoRettangolare();
    const pareti = paretiDelLocale(locale, stato);
    const corta = pareti.find(p => Math.abs(p.lunghezza - 167) < 0.5)!, lunga = pareti.find(p => Math.abs(p.lunghezza - 232) < 0.5)!;
    const onScegliParete = vi.fn<(l: string) => void>();
    const props = { companyId: "azienda-1", localeId: locale.id, esistenti: stato.elementi, onAggiungi: vi.fn(), pareti, onScegliParete };
    const { container, rerender } = render(<LeggiFotoProspetto {...props} parete={corta} />);
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "p.jpg", { type: "image/jpeg" })] } });
    const usa = await screen.findByRole("button", { name: `Usa la parete ${lunga.lettera} (232 cm)` });
    fireEvent.click(usa);
    expect(onScegliParete).toHaveBeenCalledWith(lunga.lettera);
    // Il foglio parte com'è, senza i bordi bianchi che rendono quadrate le piante.
    expect(prepara).toHaveBeenCalledWith(expect.any(File), 0, undefined, null, { squadra: false });
    rerender(<LeggiFotoProspetto {...props} parete={lunga} />);
    expect(screen.queryByRole("button", { name: /Usa la parete/ })).toBeNull();
    expect(screen.getByText("119 · H 48")).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

it("dopo un errore di rete il reinvio della foto conserva l'operazione", async () => {
  invoke.mockReset().mockResolvedValueOnce({ error: new Error("offline") }).mockResolvedValue({ data: { success: true, prospetto } });
  const { scegli } = apri();
  scegli();
  await screen.findByRole("alert");
  scegli();
  await screen.findByText(/Prospetto parete lavabo/);
  const id = invoke.mock.calls[0][1].body.operazione_id;
  expect(id).toBeTruthy();
  expect(invoke.mock.calls[1][1].body.operazione_id).toBe(id);
});

it("consegna le spunte in blocco e le ricorda tornando alla parete senza ripagare", async () => {
  invoke.mockReset().mockResolvedValue({ data: { success: true, prospetto } });
  const { locale, stato } = bagnoRettangolare();
  const pareti = paretiDelLocale(locale, stato);
  const props = { companyId: "azienda-1", localeId: locale.id, esistenti: stato.elementi, onAggiungi: vi.fn(), onAggiungiGruppo: vi.fn(), pareti };
  const { container, rerender } = render(<LeggiFotoProspetto {...props} parete={pareti[1]} />);
  fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "p.jpg")] } });
  fireEvent.click(await screen.findByText("Presa"));
  rerender(<LeggiFotoProspetto {...props} parete={pareti[0]} />);
  fireEvent.click(screen.getByText("Presa"));
  rerender(<LeggiFotoProspetto {...props} parete={pareti[1]} />);
  expect(screen.getByText("Aggiungi 1 elemento")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Presa"));
  fireEvent.click(screen.getByText("Aggiungi 2 elementi"));
  expect(props.onAggiungiGruppo).toHaveBeenCalledOnce();
  expect(props.onAggiungiGruppo.mock.calls[0][0]).toHaveLength(2);
  expect(props.onAggiungi).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledOnce();
});
