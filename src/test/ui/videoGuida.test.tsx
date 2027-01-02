import { MemoryRouter } from "react-router-dom";
import { Guida } from "@/components/guide/RisposteGuide";
import type { Archivio, VoceArchivio } from "@/lib/guide/archivio";

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { VideoGuida, useIndirizzoVideo } from "@/components/guide/VideoGuida";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

function Prova({ file }: { file: string }) {
  const video = useIndirizzoVideo(file);
  return <VideoGuida {...video} titolo="Prova" />;
}

it("rinnova il link dopo un errore del lettore senza riprovare all'infinito", async () => {
  invoke.mockResolvedValueOnce({ data: { url: "/prima" } }).mockResolvedValueOnce({ data: { url: "/seconda" } });
  render(<Prova file="guide/prova.mp4" />);
  fireEvent.error(await screen.findByLabelText("Video: Prova"));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect((await screen.findByLabelText("Video: Prova")).getAttribute("src")).toBe("/seconda#t=0.1");
  expect(invoke).toHaveBeenCalledTimes(2);
});

const profilo = vi.hoisted(() => ({ user: { id: "primo" }, effectiveCompany: { id: "demo" } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => profilo }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: [] as never[], isMobile: false }) }));

it("isola i link video, i passi e i preferiti al cambio azienda o utente", async () => {
  const voce = { id: "prova-video", titolo: "Prova", percorso: "/azienda/guide", video: true, verificata: true } as VoceArchivio;
  const archivio = { guide: [voce], dettaglio: async () => ({
    video: "guide/prova.mp4", passi: ["Apri la guida."], correlate: [] as never[], errori: [] as never[], faq: [] as never[],
  }) } as unknown as Archivio;
  invoke.mockImplementation(async () => ({ data: { url: "/" + profilo.user.id + "/" + profilo.effectiveCompany.id } }));
  const pagina = () => <MemoryRouter><Guida voce={voce} vicine={[voce]} archivio={archivio}
    apri={vi.fn()} avvia={vi.fn()} chiudi={vi.fn()} /></MemoryRouter>;
  const view = render(pagina());
  const lettore = () => screen.findByLabelText("Video: Prova");
  const passo = () => screen.getByRole("button", { name: "Passo 1 fatto" });
  expect((await lettore()).getAttribute("src")).toBe("/primo/demo#t=0.1");
  fireEvent.click(passo());
  fireEvent.click(screen.getByRole("button", { name: "Salva guida" }));
  for (const [user, azienda] of [["primo", "altra"], ["secondo", "demo"], ["primo", "demo"]]) {
    const vecchio = await lettore();
    profilo.user.id = user;
    profilo.effectiveCompany.id = azienda;
    view.rerender(pagina());
    expect(vecchio.isConnected).toBe(false);
    expect((await lettore()).getAttribute("src")).toBe("/" + user + "/" + azienda + "#t=0.1");
    const originale = user === "primo" && azienda === "demo";
    expect(passo().getAttribute("aria-pressed")).toBe(String(originale));
    expect(screen.getByRole("button", { name: originale ? "Salvata su questo dispositivo" : "Salva guida" })).toBeTruthy();
  }
});
