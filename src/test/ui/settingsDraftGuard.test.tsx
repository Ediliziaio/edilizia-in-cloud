import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { confermaNavigazioneImpostazioni, useConfermaIndietro, useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";

function Draft({ dirty }: { dirty: boolean }) {
  const canLeave = useSettingsDraftGuard(dirty);
  return <><a href="/azienda/impostazioni/sedi"><span>Sedi</span></a><a href={`${window.location.pathname}${window.location.search}#sezione`}>Sezione</a><a href="/azienda/impostazioni/sedi" target="_blank">Nuova scheda</a><button onClick={() => canLeave()}>Cambia tab</button></>;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Protezione delle modifiche alle impostazioni", () => {
  it("protegge anche la ricerca e non lascia protezioni attive dopo lo smontaggio", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { unmount } = render(<Draft dirty />);
    expect(confermaNavigazioneImpostazioni()).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    unmount();
    expect(confermaNavigazioneImpostazioni()).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
  });
  it("annullare impedisce il link anche cliccando un elemento interno", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Draft dirty />);
    expect(fireEvent.click(screen.getByText("Sedi"))).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it("confermare permette il link", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<Draft dirty />);
    expect(fireEvent.click(screen.getByText("Sedi"))).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it("senza modifiche non interrompe la navigazione", () => {
    const confirm = vi.spyOn(window, "confirm");
    render(<Draft dirty={false} />);
    expect(fireEvent.click(screen.getByText("Sedi"))).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });
  it("non interrompe nuova scheda, click modificati o sezioni della stessa pagina", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Draft dirty />);
    expect(fireEvent.click(screen.getByText("Nuova scheda"))).toBe(true);
    expect(fireEvent.click(screen.getByText("Sedi"), { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(screen.getByText("Sezione"))).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });
  it("protegge il cambio tab esplicito e il ricaricamento", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Draft dirty />);
    fireEvent.click(screen.getByText("Cambia tab"));
    expect(confirm).toHaveBeenCalledOnce();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
  it("rimuove le protezioni dopo salvataggio o smontaggio", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { rerender, unmount } = render(<Draft dirty />);
    rerender(<Draft dirty={false} />);
    expect(fireEvent.click(screen.getByText("Sedi"))).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    unmount();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

function Pagina() {
  useConfermaIndietro();
  const { search } = useLocation();
  const navigate = useNavigate();
  return search === "?fornitore=1"
    ? <><p>Scheda aperta</p><Draft dirty /></>
    : <button onClick={() => navigate("/fornitori?fornitore=1")}>Apri</button>;
}

describe("Tasto indietro con modifiche non salvate", () => {
  const apri = async () => {
    window.history.replaceState(null, "", "/fornitori");
    render(<BrowserRouter><Pagina /></BrowserRouter>);
    fireEvent.click(screen.getByText("Apri"));
    await screen.findByText("Scheda aperta");
  };
  it("annullando si resta dov'è la bozza, con una domanda sola, anche riprovando", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await apri();
    for (const volte of [1, 2]) {
      act(() => window.history.back());
      await waitFor(() => expect(confirm).toHaveBeenCalledTimes(volte));
      await waitFor(() => expect(window.location.search).toBe("?fornitore=1"));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(screen.getByText("Scheda aperta")).toBeInTheDocument();
      expect(confirm).toHaveBeenCalledTimes(volte);
    }
  });
  it("accettando si torna indietro", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await apri();
    act(() => window.history.back());
    expect(await screen.findByText("Apri")).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("");
  });
  it("due «indietro» insieme, annullando: indirizzo e bozza restano d'accordo", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    window.history.pushState({ idx: 0 }, "", "/altra");
    window.history.pushState({ idx: 1 }, "", "/fornitori");
    render(<BrowserRouter><Pagina /></BrowserRouter>);
    fireEvent.click(screen.getByText("Apri"));
    await screen.findByText("Scheda aperta");
    act(() => { window.history.back(); window.history.back(); });
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(screen.getByText("Scheda aperta")).toBeInTheDocument();
    expect(window.location.search).toBe("?fornitore=1");
  });
  it("la guardia si aggancia al caricamento dell'app, prima del router (Chrome segue l'ordine di registrazione)", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toMatch(/^import "@\/lib\/guardiaIndietro";$/m);
  });
});
