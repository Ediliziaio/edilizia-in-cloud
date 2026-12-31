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
