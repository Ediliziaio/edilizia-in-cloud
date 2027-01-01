import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccessoServizio } from "@/modules/servizi/PulsanteServizio";
import { archivioVisibile } from "@/modules/servizi/presentazione";
import { iniziale } from "@/modules/servizi/modello";
import { eventoServizio } from "@/modules/servizi/apriServizio";
import { paginePulsante, posizione } from "@/modules/servizi/posizioni";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("Accessi ai servizi", () => {
  it.each(["marketing", "opportunita"])("mostra Trova Nuovi Clienti in %s", (pagina) => {
    const regola = { servizio: "marketing", titolo: "Trova clienti con una campagna", voce: "Campagne pubblicitarie" };
    const vista = render(<AccessoServizio regola={regola} pagina={pagina} />);
    expect(vista.getByRole("button", { name: "Trova Nuovi Clienti" })).toHaveTextContent("Trova Nuovi Clienti");
  });

  it.each([
    ["/azienda/ordini", "", "visure", "Estratto di mappa"],
    ["/azienda/marketing/preventivi", "", "enea", "Fotovoltaico"],
    ["/azienda/documenti", "?tipo=preventivo", "enea", "Serramenti e infissi"],
  ])("non ripropone il vecchio pulsante in %s", (path, search, servizio, voce) => {
    const regola = { servizio, titolo: voce, voce };
    const vista = render(<AccessoServizio regola={regola} pagina={posizione(path, search)!} />);
    expect(vista.container).toBeEmptyDOMElement();
  });

  it("toglie l’estratto anche dai cataloghi esistenti e conserva ENEA", () => {
    const dati = iniziale();
    const visure = dati.schede.find(s => s.id === "visure")!;
    expect(visure.opzioni).not.toContain("Estratto di mappa");
    visure.opzioni = [...visure.opzioni, "Estratto di mappa"];
    const { schede } = archivioVisibile(dati);
    expect(schede.find(s => s.id === "visure")?.opzioni).not.toContain("Estratto di mappa");
    expect(schede.some(s => s.id === "enea")).toBe(true);
    expect(visure.opzioni).toContain("Estratto di mappa");
  });

  it("riconosce committenti e fiscalità anche nelle schede integrate", () => {
    expect(posizione("/azienda/clienti", "?tipo=committenti")).toBe("committenti");
    expect(posizione("/azienda/clienti", "")).toBeUndefined();
    expect(posizione("/azienda/documenti", "?tab=fiscalita&sezione=contabilita")).toBe("fisco");
  });

  it("offre soltanto posizioni manuali", () => {
    expect(Object.keys(paginePulsante).some(p => p.startsWith("auto_"))).toBe(false);
    expect(paginePulsante.opportunita).toBe("Opportunità");
  });

  it("apre la visura solo al clic, con il riferimento del fornitore e senza aprire la riga", () => {
    const riga = vi.fn();
    const apri = vi.fn();
    const regola = { servizio: "visure", titolo: "Richiedi una visura", voce: "Visura camerale ordinaria" };
    window.addEventListener(eventoServizio, apri, { once: true });
    render(<div onClick={riga}><AccessoServizio regola={regola} pagina="fornitori" rif="abc" nome="Edil Rossi" /></div>);
    expect(apri).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Visura · Edil Rossi" }));
    expect(riga).not.toHaveBeenCalled();
    expect(apri).toHaveBeenCalledTimes(1);
    expect(apri.mock.calls[0][0].detail.url).toContain("origine=fornitori&rif=abc");
  });
});
