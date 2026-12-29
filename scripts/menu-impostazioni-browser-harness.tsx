/** Il menu delle impostazioni dentro la barra a scomparsa vera, e accanto le sezioni del menu principale per confrontarne il passo. */
/* eslint-disable react-refresh/only-export-components -- pagina di prova, non un modulo dell'app */
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Building2, HardHat, Wallet } from "lucide-react";
import "@/index.css";
import "@/styles/impostazioni.css";
import { MenuImpostazioni } from "@/components/impostazioni/MenuImpostazioni";
import { GruppoMenu, TestataMenu } from "@/components/layouts/MenuArea";
import { LARGHEZZA_MENU } from "@/components/layouts/stileMenu";
import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar";

const parametri = new URLSearchParams(location.search);
const principale = parametri.has("principale");
document.body.classList.add("eic-azienda");

const niente = () => {};
const Principale = () => <>{[["Vendite", Building2], ["Cantieri", HardHat], ["Soldi", Wallet]].map(([nome, icona]) =>
  <GruppoMenu key={nome as string} nome={nome as string} icona={icona as typeof Wallet} aperto={false} accesa={false} onToggle={niente}>{null}</GruppoMenu>)}</>;

function Menu() {
  const { pathname } = useLocation();
  return <>
    <Sidebar className="border-r" collapsible="icon" pagina={pathname}>
      <TestataMenu a="/azienda/attivita" nome="Edilizia in Cloud" />
      <SidebarContent>{principale ? <Principale /> : <MenuImpostazioni />}</SidebarContent>
    </Sidebar>
    <main className="flex-1 bg-muted/40 p-6"><output>{pathname}</output></main>
  </>;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[parametri.get("via") ?? "/azienda/impostazioni"]}>
      <SidebarProvider aScomparsa chi="prova" pannelloSotto={1280} style={LARGHEZZA_MENU}><Menu /></SidebarProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);
