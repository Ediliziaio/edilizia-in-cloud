import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { createPortal } from "react-dom";
import { PostoStella } from "@/components/layouts/PostoStella";
import { TestataConSezioni } from "@/components/orders/TestataScheda";
import { SidebarProvider } from "@/components/ui/sidebar";
import { PreferitiRecenti, StellaPaginaInterna } from "@/components/layouts/PreferitiRecenti";
import { useMenuPersonale } from "@/hooks/useMenuPersonale";
import type { Permissions } from "@/hooks/usePermissions";
import { accessoSchedeCommesse, pagineInterne } from "@/lib/menu/pagineInterne";
import { macroAreas } from "@/lib/sidebarConfig";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "a" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const voci = macroAreas.flatMap((a) => a.items);
const p = { canViewOrders: true, canViewOrderAmounts: true, canViewGiornaleLavori: true } as Permissions;
const accesso = accessoSchedeCommesse(p, true, false, true);
const pagine = pagineInterne(voci, p, accesso, true, true);
function Menu() {
  const menu = useMenuPersonale([...voci, ...pagine], true);
  const [posto, setPosto] = useState<HTMLSpanElement | null>(null);
  return <>
    <PostoStella.Provider value={setPosto}>
      <TestataConSezioni titolo="Titolo della scheda">{null}</TestataConSezioni>
    </PostoStella.Provider>
    {posto && createPortal(<StellaPaginaInterna menu={menu} pagine={pagine} />, posto)}
    <PreferitiRecenti menu={menu} />
  </>;
}
function apri(url: string) {
  window.matchMedia ??= (() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[url]}>
    <SidebarProvider><Menu /></SidebarProvider>
  </MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); localStorage.clear(); });

it.each([
  ["Rapportini", "ordini?tab=rapportini&rap_sezione=rapportini"],
  ["Rendiconti", "ordini?tab=rapportini&rap_sezione=rendiconti"],
  ["Giornale lavori", "ordini?tab=rapportini&rap_sezione=giornale"], ["Bolle / DDT", "ordini?tab=ddt"],
  ["Ordini e Acquisti", "ordini?tab=acquisto"], ["Libro giornale", "contabilita-generale?vista=giornale"],
  ["Spese fisse", "costi?tab=spese-fisse"], ["Fiscalità", "documenti?tab=fiscalita"],
  ["Conti e banche", "tesoreria?tab=conti"],
])("salva e riapre %s senza i filtri, poi la rimuove", (nome, percorso) => {
  const url = "/azienda/" + percorso;
  const pagina = apri(url.replace("&rap_sezione=rapportini", "") + "&anno=2026&cerca=prova");
  const stella = screen.getByRole("button", { name: "Aggiungi " + nome + " ai preferiti" });
  expect(screen.getByRole("heading").nextElementSibling).toContainElement(stella);
  fireEvent.click(stella);
  expect(screen.getByRole("link", { name: nome })).toHaveAttribute("href", url);
  pagina.unmount();
  apri(url);
  expect(screen.getByRole("link", { name: nome })).toHaveAttribute("aria-current", "page");
  fireEvent.click(screen.getByRole("button", { pressed: true, name: /Rimuovi/ }));
  expect(screen.queryByRole("link", { name: nome })).toBeNull();
});

it("esclude sezioni spente, permessi mancanti e pagine fuori piano", () => {
  const limitate = pagineInterne(voci, p, accessoSchedeCommesse(p, false, false, true), false, false);
  expect(limitate.some(v => /ordini\?|contabilita-generale\?|tab=previsioni/.test(v.url))).toBe(false);
  expect(pagineInterne([], p, accesso, true, true)).toEqual([]);
  apri("/azienda/ordini?tab=marginalita");
  expect(screen.queryByRole("button", { name: /preferiti/ })).toBeNull();
});


it("Commesse e Rapportini hanno stelle indipendenti", () => {
  const commesse = apri("/azienda/ordini");
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi Commesse ai preferiti" }));
  commesse.unmount();
  apri("/azienda/ordini?tab=rapportini");
  expect(screen.getByRole("button", { name: "Aggiungi Rapportini ai preferiti" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("link", { name: "Commesse" })).toHaveAttribute("href", "/azienda/ordini");
});
