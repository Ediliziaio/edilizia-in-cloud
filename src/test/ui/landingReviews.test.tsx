import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompanyLogoMarquee from "@/components/landing/CompanyLogoMarquee";
import TestimonialsSection from "@/components/landing/TestimonialsSection";
import { landingReviews } from "@/data/landingReviews";
import { companyLogos } from "@/data/companyLogos";

vi.mock("@/hooks/useScrollAnimation", () => ({ useScrollAnimation: () => ({ ref: { current: null as HTMLDivElement | null }, isVisible: true }) }));
beforeEach(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Recensioni e loghi della landing", () => {
  it("rende i 30 testi integrali con pseudonimi dichiarati e tiene separati i loghi", () => {
    render(<><CompanyLogoMarquee /><TestimonialsSection /></>);
    expect(screen.getByText(/I nomi sono pseudonimi/)).toBeVisible();
    const reviews = screen.getByRole("region", { name: "Le 30 recensioni di Edilizia in Cloud" });
    expect(reviews.querySelectorAll("figure")).toHaveLength(30);
    for (const review of landingReviews) expect(within(reviews).getByText(review.quote)).toBeInTheDocument();
    expect(within(reviews).queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/5 stelle|Casi Studio Reali|80.000 €|360.000 €/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(30);
    expect(screen.getAllByRole("region", { name: "Loghi delle aziende" })).toHaveLength(1);
    for (const logo of companyLogos) expect(screen.getByRole("img", { name: logo.name })).toBeInTheDocument();
  });

  it("non mostra pulsanti sui loghi e rispetta il focus e la visibilità della scheda", () => {
    const { container } = render(<CompanyLogoMarquee />);
    const area = container.querySelector(".eic-proof-logo-area")!;
    expect(area).toHaveAttribute("data-running", "true");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    const lane = screen.getByRole("region", { name: "Loghi delle aziende" });
    fireEvent.focus(lane);
    expect(area).toHaveAttribute("data-running", "false");
    fireEvent.blur(lane, { relatedTarget: null });
    expect(area).toHaveAttribute("data-running", "true");
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    fireEvent(document, new window.Event("visibilitychange"));
    expect(area).toHaveAttribute("data-running", "false");
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    fireEvent(document, new window.Event("visibilitychange"));
    expect(area).toHaveAttribute("data-running", "true");
  });

  it("permette di aprire e richiudere una recensione lunga senza cambiare il testo", () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(300);
    render(<TestimonialsSection />);
    const card = screen.getByText(landingReviews[29].quote).closest("figure")!;
    fireEvent.click(within(card).getByRole("button", { name: /Leggi tutta/ }));
    expect(within(card).getByRole("button", { name: /Riduci/ })).toHaveAttribute("aria-expanded", "true");
    expect(within(card).getByText(landingReviews[29].quote)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: /Riduci/ }));
    expect(within(card).getByRole("button", { name: /Leggi tutta/ })).toHaveAttribute("aria-expanded", "false");
  });
});
