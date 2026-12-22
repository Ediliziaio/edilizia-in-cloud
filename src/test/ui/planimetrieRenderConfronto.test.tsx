import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PrimaEDopo } from "@/components/planimetrie/PrimaEDopo";
import type { RenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";

const richieste = vi.hoisted(() => ({ avvia: vi.fn(), aggiorna: vi.fn(), sessioni: [] as RenderDellaPianta[] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: richieste.aggiorna }) }));
vi.mock("@/lib/planimetrie/fontiPrezzi", () => ({ useFontiPrezzi: () => ({ fonti: { listino: [] as unknown[], prezzario: {}, prezzarioNome: null as string | null }, pronte: true }) }));
vi.mock("@/lib/planimetrie/archivio", () => ({ useSalvaVersionePlanimetria: () => ({}) }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({
  useRenderDellaPianta: () => ({ data: richieste.sessioni }), chiaviRenderPianta: { dellaPianta: () => ["pianta"] },
}));
vi.mock("@/lib/planimetrie/render/renderInSerie", () => ({ avviaRenderStanza: richieste.avvia }));
vi.mock("@/components/planimetrie/PreventivoDaPiantaDialog", () => ({ PreventivoDaPiantaDialog: (): null => null }));

const documento = structuredClone(bilocale) as unknown as Planimetria;
const piano = documento.livelli[0];
piano.proposte = [{ ...structuredClone(piano.fatto), id: "A", nome: "Proposta A" }];
const scheda = (sola = false) => <PrimaEDopo documento={documento} titolo="Bilocale" planimetriaId="pianta" versione={2} livelloId="pt" propostaId="A" sola={sola} />;
const sessione = (ambito: "fatto" | "progetto:A", propostaId: string, status = "completed"): RenderDellaPianta => ({
  id: ambito, created_at: new Date().toISOString(), saved_to_gallery: false, status, result_urls: status === "completed" ? ["/" + ambito + ".png"] : [],
  planimetria: { planimetria_id: "pianta", livello_id: "pt", ambito, locale_id: "l1", versione: 2, partenza: "vista_3d", confronto: { id: "coppia", propostaId } },
});
afterEach(() => { cleanup(); richieste.sessioni.length = 0; vi.clearAllMocks(); vi.restoreAllMocks(); });

it("mostra entrambi gli esiti aggiornati sulla scheda e riprende solo il render mancante", async () => {
  richieste.sessioni.push(sessione("fatto", "A"), sessione("progetto:A", "B"));
  const view = render(scheda());
  expect(screen.getAllByRole("img").filter(i => i.getAttribute("src") === "/fatto.png")).toHaveLength(1);
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Completa il progetto (1 credito)" }));
  await waitFor(() => expect(richieste.avvia).toHaveBeenCalledTimes(1));
  expect(conferma.mock.calls[0][0]).toContain("1 credito");
  expect(richieste.avvia).toHaveBeenCalledWith(expect.objectContaining({ ambito: "progetto:A" }), expect.objectContaining({ confronto: expect.objectContaining({ id: "coppia" }) }));
  richieste.sessioni.unshift(sessione("progetto:A", "A"));
  view.rerender(scheda());
  expect(screen.getAllByRole("img").filter(i => i.getAttribute("src") === "/progetto:A.png")).toHaveLength(1);
});
it("disabilita l'addebito in sola lettura e mentre la generazione è in corso", () => {
  const view = render(scheda(true));
  expect(screen.getByRole("button", { name: /2 crediti/ })).toBeDisabled();
  richieste.sessioni.push(sessione("fatto", "A", "processing"));
  view.rerender(scheda());
  expect(screen.getByRole("button", { name: /2 crediti/ })).toBeDisabled();
  expect(richieste.avvia).not.toHaveBeenCalled();
});
