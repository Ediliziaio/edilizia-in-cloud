/** «Modifica»: si cambia guardando i dati veri, e si salva solo premendo «Salva». */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modifica } from "@/components/dashboard/Modifica";
import type { AreaPronta } from "@/components/dashboard/areaPronta";
import { blocchiStandard, chiaveNumero, type Blocco } from "@/lib/cruscotto/blocchi";

const m = vi.hoisted(() => ({ permessi: {} as Record<string, boolean> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/components/dashboard/MotoreMetriche", () => ({ MotoreMetriche: (): null => null }));

const marketing: AreaPronta = {
  pannelli: { percorso: <p>Percorso vero</p>, canali: <p>Canali veri</p> },
  numeri: { lead: <p>33 lead</p>, contratti: <p>4 contratti</p> },
};
type Salvata = { nome: string; ambito: string; blocchi: Blocco[] };
const salva = vi.fn<(x: Salvata) => Promise<void>>(async () => undefined);
const chiudi = vi.fn();
function apri(props: Partial<Parameters<typeof Modifica>[0]> = {}) {
  render(<MemoryRouter><Modifica nome="Marketing" blocchi={blocchiStandard("marketing")} ambito="personal" proprie={{ marketing }} salva={salva} chiudi={chiudi} {...props} /></MemoryRouter>);
}
/** Quelli coi comandi: dentro, un riquadro che sta arrivando ha già il suo nome. */
const riquadri = () => screen.getAllByRole("region").filter((r) => r.querySelector(":scope > div > button")).map((r) => r.getAttribute("aria-label"));
const premi = (dentro: string, comando: string) => fireEvent.click(within(screen.getAllByRole("region", { name: dentro })[0]).getAllByRole("button", { name: comando })[0]);
const salvato = async () => { fireEvent.click(screen.getByRole("button", { name: "Salva" })); await waitFor(() => expect(salva).toHaveBeenCalled()); return salva.mock.calls[0][0]; };

beforeEach(() => { m.permessi = { isAdmin: false, canViewMarketingDashboard: true }; salva.mockClear(); chiudi.mockClear(); });
afterEach(cleanup);

describe("modificare una dashboard", () => {
  it("si vedono i dati veri, ma non si possono premere", () => {
    apri();
    expect(screen.getByText("Percorso vero").closest("[inert]")).not.toBeNull();
    expect(screen.getByText("33 lead").closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  });

  it("togliere, spostare e allargare finiscono nel salvataggio", async () => {
    apri();
    const prima = riquadri();
    premi(prima[1]!, "Togli");
    premi(prima[2]!, "Sposta dopo");
    expect(riquadri()).toEqual([prima[0], prima[3], prima[2], ...prima.slice(4)]);
    premi("Da dove arrivano i lead", "Metti a tutta riga");
    const { blocchi, ambito } = await salvato();
    expect(ambito).toBe("personal");
    expect(blocchi.find((b) => b.id === "marketing:canali")?.largo).toBe(true);
    expect(chiudi).toHaveBeenCalled();
  });

  it("da «Aggiungi» si mette e si toglie, solo dalle aree che si possono vedere", async () => {
    apri({ blocchi: [] });
    const popup = within(screen.getByRole("dialog", { name: "Cosa vuoi sapere?" }));
    expect(popup.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Marketing", "Altri numeri e grafici", "Anteprima"]);
    fireEvent.click(popup.getByRole("button", { name: "Aggiungi «Lead nuovi»" }));
    fireEvent.click(popup.getByRole("button", { name: "Aggiungi «Contratti per fonte»" }));
    fireEvent.click(popup.getByRole("button", { name: "Aggiungi «Da dove arrivano i lead»" }));
    expect(popup.getByRole("button", { name: "Togli «Lead nuovi»" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(popup.getByRole("button", { name: "Togli «Da dove arrivano i lead»" }));
    fireEvent.click(popup.getByRole("button", { name: "Fatto" }));
    const { blocchi } = await salvato();
    expect(blocchi.map((b) => (b.tipo === "numeri" ? b.voci.map((v) => v.id) : b.id))).toEqual([[chiaveNumero("marketing", "lead")], "misura-contratti-fonte"]);
  });

  it("scelta una domanda se ne vede la risposta vera, prima di metterla; cercando restano solo quelle con le parole", () => {
    apri({ blocchi: [] });
    const popup = within(screen.getByRole("dialog", { name: "Cosa vuoi sapere?" }));
    fireEvent.click(popup.getByRole("button", { name: /Quanti lead sono arrivati\?/ }));
    expect(within(popup.getByRole("region", { name: "Anteprima" })).getByText("33 lead")).toBeInTheDocument();
    fireEvent.click(popup.getByRole("button", { name: "Fatto" }));
    // Guardare non è aggiungere.
    expect(screen.queryByText("33 lead")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Aggiungi" })[0]);
    const dinuovo = within(screen.getByRole("dialog", { name: "Cosa vuoi sapere?" }));
    fireEvent.change(dinuovo.getByRole("searchbox"), { target: { value: "firmato" } });
    expect(dinuovo.getByText("Quanti contratti abbiamo firmato?")).toBeInTheDocument();
    expect(dinuovo.queryByText("Quanti lead sono arrivati?")).toBeNull();
  });

  it("ogni mossa si annulla e si ripete; tornati al punto di partenza non c'è niente da salvare", () => {
    apri();
    const prima = riquadri();
    premi(prima[1]!, "Togli");
    expect(riquadri()).toHaveLength(prima.length - 1);
    expect(screen.getByText("Modifiche da salvare")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annulla l'ultima mossa" }));
    expect(riquadri()).toEqual(prima);
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ripeti la mossa" }));
    expect(riquadri()).toHaveLength(prima.length - 1);
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(riquadri()).toEqual(prima);
  });

  it("per tutta l'azienda la salva solo chi amministra", async () => {
    m.permessi = { isAdmin: true };
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Per tutta l'azienda" }));
    expect((await salvato()).ambito).toBe("company");
    cleanup();
    m.permessi = { isAdmin: false, canViewMarketingDashboard: true };
    apri();
    expect(screen.queryByRole("button", { name: "Per tutta l'azienda" })).toBeNull();
  });

  it("uscire con una modifica a metà chiede conferma", () => {
    // La domanda del browser non si vede ovunque (nel riquadro dell'app risponde «no» da sola).
    const delBrowser = vi.spyOn(window, "confirm").mockReturnValue(false);
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    expect(chiudi).toHaveBeenCalledTimes(1);
    premi(riquadri()[1]!, "Togli");
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    fireEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));
    expect(chiudi).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Esci" }));
    fireEvent.click(screen.getByRole("button", { name: "Esci senza salvare" }));
    expect(chiudi).toHaveBeenCalledTimes(2);
    expect(delBrowser).not.toHaveBeenCalled();
    delBrowser.mockRestore();
  });

  it("se non si salva la bozza resta", async () => {
    salva.mockRejectedValueOnce(new Error("rete"));
    apri({ nome: "Mia", conNome: true });
    fireEvent.change(screen.getByRole("textbox", { name: "Nome" }), { target: { value: "Nostra" } });
    await salvato();
    await waitFor(() => expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled());
    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("Nostra");
    expect(chiudi).not.toHaveBeenCalled();
  });
});
