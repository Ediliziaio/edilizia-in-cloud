/** Il logo dell'azienda leggibile dove sta: targhetta se è chiaro, simbolo se è troppo largo per la barra stretta. */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inizialiAzienda, tonoDelLogo, type FormaLogo } from "@/lib/marchio/formaLogo";

const stato = vi.hoisted(() => ({ forma: null as FormaLogo | null }));
vi.mock("@/lib/marchio/formaLogo", async (vero) => ({ ...(await vero<typeof import("@/lib/marchio/formaLogo")>()), formaGiaMisurata: () => stato.forma, misuraLogo: async () => stato.forma }));
import { LogoAzienda } from "@/components/shared/LogoAzienda";

const pixel = (quanti: number, ...rgba: number[]) => Array.from({ length: quanti }, () => rgba).flat();

describe("com'è fatto un logo", () => {
  it("bianco trasparente, scuro trasparente, con lo sfondo suo", () => {
    expect(tonoDelLogo([...pixel(50, 0, 0, 0, 0), ...pixel(50, 255, 255, 255, 255)])).toBe("chiaro");
    expect(tonoDelLogo([...pixel(50, 0, 0, 0, 0), ...pixel(50, 20, 20, 20, 255)])).toBe("scuro");
    expect(tonoDelLogo(pixel(100, 255, 255, 255, 255))).toBe("pieno");
  });
  it("iniziali", () => { expect(inizialiAzienda("Rossi costruzioni srl")).toBe("RC"); expect(inizialiAzienda(" ")).toBe("AZ"); });
});

describe("LogoAzienda", () => {
  beforeEach(() => { stato.forma = null; });
  it("un logo bianco su pagina chiara prende una targhetta scura; su fondo scuro no", () => {
    stato.forma = { rapporto: 4, tono: "chiaro" };
    const { rerender } = render(<LogoAzienda url="a.png" nome="Prova" />);
    expect(screen.getByAltText("Prova").className).toContain("bg-eic-navy");
    rerender(<LogoAzienda url="a.png" nome="Prova" fondo="scuro" />);
    expect(screen.getByAltText("Prova").className).not.toContain("bg-");
  });
  it("largo nella barra: c'è anche il simbolo; quadrato: resta il logo", () => {
    stato.forma = { rapporto: 6, tono: "scuro" };
    const { container, rerender } = render(<LogoAzienda url="a.png" nome="Edil Prova" conSimbolo />);
    expect(container.querySelector(".logo-simbolo")?.textContent).toBe("EP");
    rerender(<LogoAzienda url="a.png" nome="Edil Prova" conSimbolo icona="i.png" />);
    expect(container.querySelector(".logo-simbolo img")?.getAttribute("src")).toBe("i.png");
    stato.forma = { rapporto: 1, tono: "pieno" };
    rerender(<LogoAzienda url="b.png" nome="Edil Prova" conSimbolo />);
    expect(container.querySelector(".logo-simbolo")).toBeNull();
  });
});
