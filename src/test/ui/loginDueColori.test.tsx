import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ branding: null as Record<string, unknown> | null }));
vi.mock("@/hooks/useBrandingByDomain", () => ({ useBrandingByDomain: () => ({ data: stato.branding }) }));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ isLoading: false, signIn: vi.fn() }) }));

import { LoginForm } from "@/components/auth/LoginForm";
import { hexToHslComponents } from "@/lib/brandTheme";

const branding = (colori: Record<string, unknown>) => ({ company_id: "c", platform_name: "Impresa di prova", ...colori });
const primario = () => document.documentElement.style.getPropertyValue("--primary");
const apri = () => render(<MemoryRouter><LoginForm /></MemoryRouter>);

describe("pagina di accesso con i colori dell'azienda", () => {
  afterEach(() => { stato.branding = null; });

  it("i bottoni usano il secondario e all'uscita il tema si pulisce", () => {
    stato.branding = branding({ primary_color: "#15448F", secondary_color: "#C2410C" });
    const vista = apri();
    expect(primario()).toBe(hexToHslComponents("#C2410C"));
    vista.unmount();
    expect(primario()).toBe("");
  });

  it("senza secondario valgono i colori del marchio", () => {
    stato.branding = branding({ primary_color: "#15448F" });
    const vista = apri();
    expect(primario()).toBe(hexToHslComponents("#15448F"));
    vista.unmount();
  });

  it.each([null, "222 47% 11%"])("con un principale non valido (%s) resta l'aspetto di EdiliziaInCloud", (primary_color) => {
    stato.branding = branding({ primary_color, secondary_color: "#C2410C" });
    const vista = apri();
    expect(primario()).toBe("");
    vista.unmount();
  });

  it("sul dominio principale non cambia niente", () => {
    const vista = apri();
    expect(primario()).toBe("");
    vista.unmount();
  });
});
