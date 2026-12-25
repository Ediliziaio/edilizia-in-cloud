import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuscioAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { CampoEmail, CampoPassword, TestataAccesso } from "@/components/auth/accesso/pezzi";

const niente = () => {};

describe("guscio delle pagine d'accesso", () => {
  it("il modulo c'è subito, senza aspettare la scena", () => {
    render(<GuscioAccesso porta="azienda"><button>Accedi</button></GuscioAccesso>);
    expect(screen.getByRole("button", { name: "Accedi" })).toBeTruthy();
    expect(screen.getByAltText("Edilizia in Cloud")).toBeTruthy();
  });

  it("all'accesso la password non ha un minimo: chi ne ha una vecchia e corta deve entrare", () => {
    render(<><CampoEmail id="e" valore="" onCambia={niente} /><CampoPassword id="p" valore="" onCambia={niente} /></>);
    const password = screen.getByLabelText("Password");
    expect(password.hasAttribute("minlength")).toBe(false);
    expect(password.getAttribute("autocomplete")).toBe("current-password");
    expect(screen.getByLabelText("Email").getAttribute("type")).toBe("email");
  });

  it("l'errore prende il posto della nota ed è annunciato", () => {
    const { rerender } = render(<TestataAccesso titolo="Accedi" nota="Usa le tue credenziali" errore={null} />);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<TestataAccesso titolo="Accedi" nota="Usa le tue credenziali" errore="Email o password errati" />);
    expect(screen.getByRole("alert").textContent).toContain("Email o password errati");
    expect(screen.queryByText("Usa le tue credenziali")).toBeNull();
  });
});
