import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import RisposteGuide from "@/components/guide/RisposteGuide";

const voce = (id: string, titolo: string, percorso: string, domande: string[] = []) =>
  ({ id, titolo, percorso, domande, faq: [] as never[], testo: titolo, verificata: true, principale: true, blocco: 0 });
const vietati = vi.hoisted(() => ({ percorsi: [] as string[] }));

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: [] as never[], isMobile: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/guide/archivio", async originale => ({
  ...(await originale<typeof import("@/lib/guide/archivio")>()),
  filtroPermessi: () => (p: string) => !vietati.percorsi.includes(p),
  caricaArchivio: async () => ({
    guide: [
      voce("comm-nuova", "Come apro una commessa?", "/azienda/ordini"),
      voce("comm-sal", "Come preparo il SAL per il cliente?", "/azienda/ordini"),
      voce("fatt-registra-incasso", "Come registro un incasso?", "/azienda/documenti", ["il cliente mi ha pagato"]),
    ],
    dettaglio: async () => ({ passi: ["Apri la fattura."], errori: [] as never[], faq: [] as never[], correlate: [] as never[] }),
  }),
}));

const apri = (ricerca: string, pagina: string) => render(
  <MemoryRouter initialEntries={[pagina]}>
    <RisposteGuide ricerca={ricerca} vociMenu={[]} assistenza={vi.fn()} chiudi={vi.fn()} avvia={vi.fn()}>{() => null}</RisposteGuide>
  </MemoryRouter>);
beforeEach(() => { vietati.percorsi = []; });

it("a «non me lo fa fare» chiede che cosa si stava facendo e mostra le guide della pagina", async () => {
  apri("Non me lo fa fare", "/azienda/ordini");
  expect(await screen.findByText(/Che cosa stavi facendo\?/)).toBeTruthy();
  expect(screen.getByText("Intanto, le guide di questa pagina")).toBeTruthy();
  expect(screen.queryByText("Come registro un incasso?")).toBeNull();
});
it("dentro la commessa la scheda aperta decide quale guida viene prima", async () => {
  apri("", "/azienda/ordini/123?tab=finanza&vista_economia=sal");
  await screen.findByText("Per questa pagina");
  const titoli = screen.getAllByRole("button").map(b => b.textContent ?? "").filter(x => x.includes("Come "));
  expect(titoli[0]).toContain("SAL");
});
it("chi non può aprire una pagina non ne vede nemmeno i titoli", async () => {
  vietati.percorsi = ["/azienda/documenti"];
  apri("il cliente mi ha pagato", "/azienda/ordini");
  expect(await screen.findByText(/una pagina che il tuo accesso non apre/)).toBeTruthy();
  expect(screen.queryByText("Come registro un incasso?")).toBeNull();
});
