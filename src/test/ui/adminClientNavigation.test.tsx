import { MemoryRouter } from "react-router-dom";
import { AdminBreadcrumb } from "@/components/admin/header/AdminBreadcrumb";
import { readCompanySegments, withCompanySegments } from "@/lib/admin/savedCompanyViews";
import { EMPTY_FILTERS } from "@/hooks/superadmin/useCompanyFilters";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { changeClientView, clientView, clientDetailHref, clientListHref } from "@/lib/admin/clientNavigation";
import { ClientListViews } from "@/components/admin/company/ClientListViews";
afterEach(cleanup);
describe("Navigazione clienti unica", () => {
  it("il breadcrumb della scheda conserva la vista di provenienza", () => {
    const path = clientDetailHref("id", "q=Alfa&status=trial") + "&tab=note";
    render(<MemoryRouter initialEntries={[path]}><AdminBreadcrumb /></MemoryRouter>);
    expect(screen.getByText("Scheda cliente")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clienti" })).toHaveAttribute("href", "/admin/aziende?q=Alfa&status=trial");
  });
  it("conserva anche i segmenti nel percorso scheda/elenco e scarta valori non validi", () => {
    const filters = { ...EMPTY_FILTERS, regions: ["Lombardia"], trialExpiringDays: 7 as const };
    const params = withCompanySegments(new URLSearchParams("q=Alfa"), filters);
    const detail = new URL(clientDetailHref("id", params.toString()), "http://localhost");
    const list = new URL(clientListHref(detail.searchParams.get("list")), "http://localhost");
    expect(readCompanySegments(list.searchParams.get("segments"))).toEqual(filters);
    expect(withCompanySegments(params, EMPTY_FILTERS).get("q")).toBe("Alfa");
    expect(withCompanySegments(params, EMPTY_FILTERS).has("segments")).toBe(false);
    expect(readCompanySegments('{"trialExpiringDays":-1}')).toBeUndefined();
    expect(readCompanySegments("invalid")).toBeUndefined();
  });
  it("cambia vista mantenendo ricerca, piano e ordinamento", () => {
    const original = new URLSearchParams("q=Alfa&plan=base&sort=name&status=suspended&health=critical");
    const trial = changeClientView(original, "trial");
    expect(clientView(trial)).toBe("trial");
    expect(trial.get("q")).toBe("Alfa"); expect(trial.get("plan")).toBe("base"); expect(trial.get("sort")).toBe("name");
    const follow = changeClientView(trial, "follow");
    expect(clientView(follow)).toBe("follow"); expect(follow.has("status")).toBe(false);
    expect(clientView(changeClientView(follow, "all"))).toBe("all");
    expect(original.get("status")).toBe("suspended");
  });
  // La tendina si apre da tastiera: il menu Radix non risponde al solo click.
  const apri = () => { fireEvent.keyDown(screen.getByRole("button", { name: /^Vista clienti/ }), { key: "Enter" }); return screen.getAllByRole("menuitemcheckbox"); };
  it("non presenta filtri personalizzati come Tutti", () => {
    const onChange = vi.fn();
    render(<ClientListViews params={new URLSearchParams("status=suspended&health=critical")} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Vista clienti: Vista personalizzata" })).toBeInTheDocument();
    expect(apri().every(v => v.getAttribute("aria-checked") === "false")).toBe(true);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "In prova" })); expect(onChange).toHaveBeenCalledWith("trial");
  });
  it("le scorciatoie sono viste: si riconoscono dall'indirizzo e tornando a Tutti non resta niente", () => {
    const partenza = new URLSearchParams("q=Alfa&plan=base");
    for (const vista of ["follow", "trial", "trial_expiring", "no_payment", "stripe_issue", "inactive", "paying", "complimentary", "free_plan", "suspended", "expired"] as const) {
      const dentro = changeClientView(partenza, vista);
      expect(clientView(dentro)).toBe(vista);
      expect(changeClientView(dentro, "all").toString()).toBe(partenza.toString());
    }
    expect(changeClientView(new URLSearchParams("sort=name&dir=desc"), "inactive").get("sort")).toBe("name");
    expect(clientView(new URLSearchParams("status=trial&noPayment=1"))).toBeNull();
  });
  it("mostra i numeri certi e nasconde le scorciatoie vuote", () => {
    render(<ClientListViews params={new URLSearchParams()} onChange={vi.fn()} conteggi={{ all: 42, trial: 0, no_payment: 9, stripe_issue: 0 }} />);
    expect(screen.getByRole("button", { name: "Vista clienti: Tutti" })).toHaveTextContent("Tutti42");
    apri();
    expect(screen.getByRole("menuitemcheckbox", { name: /^Tutti/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemcheckbox", { name: /^Senza pagamento/ })).toHaveTextContent("9");
    // Senza un dato certo la voce resta, ma senza numero.
    expect(screen.getByRole("menuitemcheckbox", { name: "Da seguire" })).toHaveTextContent(/^Da seguire$/);
    expect(screen.queryByRole("menuitemcheckbox", { name: /Stripe/ })).not.toBeInTheDocument();
  });
  it("la vista scelta si legge anche a menu chiuso", () => {
    render(<ClientListViews params={new URLSearchParams("revenue=paying")} onChange={vi.fn()} conteggi={{ paying: 10 }} />);
    expect(screen.getByRole("button", { name: "Vista clienti: Pagano" })).toHaveTextContent("Pagano10");
  });
  it("conserva il contesto dell'elenco nella scheda senza consentire destinazioni esterne", () => {
    const search = "q=Alfa+%26+Beta&status=trial&sort=name";
    const detail = new URL(clientDetailHref("company-id", search), "http://localhost");
    expect(clientListHref(detail.searchParams.get("list"))).toBe(`/admin/aziende?${search}`);
    expect(clientListHref("https://example.test/evil")).toMatch(/^\/admin\/aziende\?/);
    expect(clientListHref(null)).toBe("/admin/aziende");
    expect(clientListHref("x".repeat(8001))).toBe("/admin/aziende");
  });
});
