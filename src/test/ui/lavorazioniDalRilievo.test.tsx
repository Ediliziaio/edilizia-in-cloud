import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LavorazioniDalRilievo } from "@/components/ristrutturazione/LavorazioniDalRilievo";
import type { LavorazioneRilevata } from "@/lib/ristrutturazione/catenaSopralluogo";
import type { RstComputoVoce } from "@/types/ristrutturazione";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const lavorazioni: LavorazioneRilevata[] = [
  { id: "1:posa", ambiente: "Soggiorno", capitolo_nome: "Pavimenti e rivestimenti", descrizione: "Nuovo pavimento", unita_misura: "mq", quantita: 12 },
  { id: "2:tinteggio", ambiente: "Soggiorno", capitolo_nome: "Tinteggiature", descrizione: "Tinteggiatura pareti", unita_misura: "mq", quantita: null },
];
beforeEach(() => localStorage.clear());
afterEach(cleanup);
const monta = (onCambia = vi.fn()) => { render(<LavorazioniDalRilievo lavorazioni={lavorazioni} codice="SOP-1" voci={[]} progettoId="p" companyId="c" onCambia={onCambia} />); return onCambia; };

it("aggiunge solo le scelte, con stanza e quantità e senza prezzo, e poi non ripropone", () => {
  const onCambia = monta();
  fireEvent.click(screen.getByRole("button", { name: "Rivedi" }));
  expect(screen.getByText("da misurare")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi al computo (1)" }));
  const voci = onCambia.mock.calls[0][0] as RstComputoVoce[];
  expect(voci).toHaveLength(1);
  expect(voci[0]).toMatchObject({ descrizione: "Tinteggiatura pareti", ambiente: "Soggiorno", quantita: null, prezzo_unitario: null, fonte: null });
  cleanup(); monta();
  expect(screen.queryByRole("button", { name: "Rivedi" })).toBeNull();
});

it("«Non aggiungere» non tocca il computo e resta ricordato", () => {
  const onCambia = monta();
  fireEvent.click(screen.getByRole("button", { name: "Non aggiungere" }));
  expect(onCambia).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Rivedi" })).toBeNull();
});
