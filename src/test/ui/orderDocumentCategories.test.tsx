import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentFoldersNavigation, TUTTI_DOCUMENTI } from "@/components/orders/DocumentFoldersNavigation";
import type { CartellaDocumenti } from "@/lib/commesse/documentiCommessa";

afterEach(cleanup);
const folder = (id: string, nome: string, archived = false): CartellaDocumenti => ({id, nome, company_id: "company", posizione: 1, obbligatoria: false, visibile_cliente: false, archiviata_at: archived ? "2026-01-01" : null});
const folders = [folder("quote", "Preventivi"), folder("empty", "Pratiche"), folder("required", "Contratti"), folder("old", "Archivio", true), folder("old-empty", "Archivio vuoto", true)];
const base = {cartelle: folders, conteggi: {quote: 2, old: 1}, totale: 3, senzaCartella: 0, mancanti: ["required"], selezione: TUTTI_DOCUMENTI, onSelect: vi.fn()};
const draw = (props = {}) => render(<MemoryRouter><DocumentFoldersNavigation {...base} compact {...props} /></MemoryRouter>);

const cartella = (name: string) => screen.getByRole("button", {name});

describe("Categorie documenti: cartelle in fila, le vuote a richiesta", () => {
  it("mostra subito le cartelle coi documenti e quelle obbligatorie mancanti", () => {
    draw();
    expect(cartella("Tutti i documenti: 3 documenti")).toHaveAttribute("aria-current", "true");
    expect(cartella("Preventivi: 2 documenti")).not.toHaveAttribute("aria-current");
    expect(cartella("Contratti: 0 documenti")).toContainElement(screen.getByLabelText("Cartella obbligatoria vuota"));
    expect(screen.queryByRole("button", {name: "Pratiche: 0 documenti"})).not.toBeInTheDocument();
  });
  it("i fogli dicono quanti documenti ci sono: nessuno se è vuota, mai più di tre", () => {
    draw({conteggi: {quote: 2, old: 40}});
    const fogli = (name: string) => cartella(name).querySelectorAll(".cv-foglio").length;
    expect(fogli("Contratti: 0 documenti")).toBe(0);
    expect(fogli("Preventivi: 2 documenti")).toBe(2);
    expect(fogli("Archivio · archiviata: 40 documenti")).toBe(3);
  });
  it("conserva i file archiviati e non espone archivi vuoti", () => {
    draw();
    expect(cartella("Archivio · archiviata: 1 documenti")).toBeInTheDocument();
    fireEvent.click(cartella("Mostra altre 1"));
    expect(screen.queryByText(/Archivio vuoto/)).not.toBeInTheDocument();
  });
  it("consente di selezionare anche una categoria vuota per il caricamento", () => {
    const select = vi.fn(); draw({onSelect: select});
    fireEvent.click(cartella("Mostra altre 1"));
    fireEvent.click(cartella("Pratiche: 0 documenti"));
    expect(select).toHaveBeenCalledWith("empty");
    fireEvent.click(cartella("Mostra meno"));
    expect(screen.queryByRole("button", {name: "Pratiche: 0 documenti"})).not.toBeInTheDocument();
  });
  it("riceve i file trascinati, ma non in una cartella archiviata", () => {
    const drop = vi.fn(); draw({onDropCartella: drop});
    fireEvent.drop(cartella("Preventivi: 2 documenti"), {dataTransfer: {files: []}});
    expect(drop).toHaveBeenCalledWith(expect.anything(), "quote");
    fireEvent.drop(cartella("Archivio · archiviata: 1 documenti"), {dataTransfer: {files: []}});
    expect(drop).toHaveBeenCalledTimes(1);
  });
  it("mantiene senza categoria, selezione e permessi di configurazione", () => {
    draw({senzaCartella: 1, selezione: "empty", puoGestireCartelle: true});
    expect(cartella("Pratiche: 0 documenti")).toHaveAttribute("aria-current", "true");
    expect(cartella("Senza cartella: 1 documenti")).toBeInTheDocument();
    expect(screen.getByRole("link", {name: "Gestisci cartelle"})).toHaveAttribute("href", "/azienda/impostazioni/cartelle-documenti");
  });
  it("non offre la configurazione senza il permesso", () => {
    draw(); expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
