import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PassiGuida } from "@/components/guide/PassiGuida";

const passi = ["Apri la fattura.", "Premi Invia."];

describe("i passi di una guida", () => {
  it("si spuntano, restano spuntati e portano al punto del video", () => {
    const vai = vi.fn();
    const primo = render(<PassiGuida passi={passi} momenti={[[12, 0.5, 0.5], null]} foto={{ 0: "data:," }} chiave="prova-passi" vaiAlVideo={vai} />);
    fireEvent.click(screen.getByRole("button", { name: "Guarda nel video" }));
    expect(vai).toHaveBeenCalledWith(12);
    fireEvent.click(screen.getByRole("button", { name: "Passo 1 fatto" }));
    expect(screen.queryByRole("img")).toBeNull();
    primo.unmount();
    render(<PassiGuida passi={passi} foto={{}} chiave="prova-passi" />);
    expect(screen.getByRole("status").textContent).toContain("1 di 2 fatti");
    fireEvent.click(screen.getByRole("button", { name: "Ricomincia" }));
    expect(screen.getByRole("button", { name: "Passo 1 fatto" }).getAttribute("aria-pressed")).toBe("false");
  });
});

it("permette di seguire un passo per volta anche senza foto e tollera dati locali corrotti", () => {
  localStorage.setItem("passi-solo-testo", "{}");
  render(<PassiGuida passi={passi} foto={{}} chiave="passi-solo-testo" />);
  fireEvent.click(screen.getByRole("button", { name: "Un passo alla volta" }));
  fireEvent.click(screen.getByRole("button", { name: "Fatto, avanti" }));
  expect(screen.getByRole("dialog").textContent).toContain(passi[1]);
  fireEvent.click(screen.getByRole("button", { name: "Fatto, finisci" }));
  expect(screen.getByRole("status").textContent).toContain("2 di 2 fatti");
});

it("mostra e ingrandisce un esempio anche se la guida non ha un video", () => {
  render(<PassiGuida passi={passi} foto={{}} immagini={{ 1: "chat" }} chiave="prova-senza-video" />);
  expect(screen.getByAltText("Schermata del passo 2")).toHaveAttribute("src", "/guide/schermate/chat.jpg");
  fireEvent.click(screen.getByText("Nascondi schermate"));
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByText("Mostra schermate"));
  fireEvent.click(screen.getByRole("button", { name: /Ingrandisci schermata/ }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Premi Invia.");
  expect(screen.queryByText("Guarda nel video")).toBeNull();
});

it("distingue la schermata vicina da quella del passo corrente senza segnarlo come fatto", () => {
  render(<PassiGuida passi={passi} momenti={[[12], null]} foto={{ 0: "data:," }} chiave="riferimento" />);
  fireEvent.click(screen.getByRole("button", { name: "Vedi la schermata del passo 1" }));
  expect(screen.getAllByAltText("Schermata del passo 1")).toHaveLength(2);
  expect(screen.queryByAltText("Schermata del passo 2")).toBeNull();
  expect(screen.getByRole("button", { name: "Passo 2 fatto" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Nascondi schermate" }));
  expect(screen.queryByRole("img")).toBeNull();
});

it("spiega la schermata di esempio anche nella vista ingrandita", () => {
  const nota = "Il consenso avviene sul telefono.";
  render(<PassiGuida passi={passi} immagini={{ 0: "linea" }} noteSchermate={{ 0: nota }} foto={{}} chiave="note-schermate" />);
  expect(screen.getByText(nota)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Ingrandisci schermata del passo 1/i }));
  expect(screen.getByRole("dialog").textContent).toContain(nota);
});
