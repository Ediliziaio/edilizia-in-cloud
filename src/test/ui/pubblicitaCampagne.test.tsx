/** La prima schermata della Pubblicità: trattini al posto degli zeri finti, e nessuna azione che spende senza conferma. */
import { format, addDays } from "date-fns";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CampagneHome, type CampagnaElenco } from "@/components/ads/CampagneHome";
import { calcolaNumeri, type RigaSpesa } from "@/lib/ads/numeriInserzioni";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, profile: { id: "u1" } }) }));

const g = (n: number) => format(addDays(new Date(), n), "yyyy-MM-dd");
const periodo = { da: g(-29), a: g(0) };
const campagna = (id: string, x: Partial<CampagnaElenco> = {}): CampagnaElenco => ({ id, nome: `Campagna ${id}`, piattaforma: "meta", stato: "active", codice: `fb-${id}`, budgetGiornoCent: 2500, obiettivoCostoCent: 3000, ...x });
const azioni = { onCrea: vi.fn(), onApri: vi.fn(), onModifica: vi.fn(), onElimina: vi.fn(async () => {}), onStato: vi.fn(async () => true), onDecidi: vi.fn(async () => true), onRiprovaElenco: vi.fn() };

function monta(campagne: CampagnaElenco[], { spese = [], contatti = 0, titolare = true, elencoNonLetto = false }: { elencoNonLetto?: boolean; spese?: RigaSpesa[] | null; contatti?: number; titolare?: boolean } = {}) {
  const daContare = campagne.map((c) => ({ id: c.id, nome: c.nome, piattaforma: c.piattaforma, codice: c.codice, inCorso: c.stato === "active", pubblicata: !!c.codice, pubblicataIl: "2026-01-01T00:00:00Z", obiettivoCostoCent: c.obiettivoCostoCent }));
  const numeri = {
    ...calcolaNumeri({ campagne: daContare, spese, periodo, contatti: Array.from({ length: contatti }, (_, i) => ({ id: String(i), created_at: `${g(-1)}T10:00:00`, attr_campaign: campagne[0].codice })) }),
    ...(campagne.some(c => c.piattaforma === "google") ? {
      clienteGoogle: "123", riepilogoGoogle: { spesaCent: 3000, contatti: 3, costoCent: 1000 },
    } : {}),
    spesaDelMeseCent: null as number | null, periodo, spese, contattiLetti: [] as Parameters<typeof calcolaNumeri>[0]["contatti"], inAttesa: false, speseNonLette: spese === null, contattiNonLetti: false, riprova: vi.fn(),
  };
  return render(<MemoryRouter><CampagneHome campagne={campagne} numeri={numeri as unknown as Parameters<typeof CampagneHome>[0]["numeri"]} elencoInAttesa={false} elencoNonLetto={elencoNonLetto} collegamento={null} conto="Conto Demo" limiteMeseCent={0} puoDecidere={titolare} {...azioni} /></MemoryRouter>);
}
const spesa = (cent: number): RigaSpesa[] => [{ piattaforma: "meta", campagna: "a", nome: null, giorno: g(-1), cent }];

describe("Pubblicità, elenco delle campagne", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("mostra il conto Google e conserva il periodo nel collegamento al report", () => {
    monta([campagna("g", { piattaforma: "google", codice: "77" })]);
    const google = within(screen.getByRole("region", { name: "Google Ads" }));
    expect(google.getByText("Conto numero 123")).toBeTruthy();
    expect(google.getByText("3")).toBeTruthy();
    expect(google.getByRole("link").getAttribute("href")).toBe(
      `/azienda/marketing/reportistica?tab=google-ads&dal=${periodo.da}&al=${periodo.a}`);
  });

  it("una spesa che non si è letta non diventa 0 €", () => {
    monta([campagna("a")], { spese: null, contatti: 6 });
    expect(screen.queryByText(/^0\s*€$/)).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThan(1);
    expect(screen.getAllByText(/La spesa non si è caricata/).length).toBeGreaterThan(0);
  });

  it("se una parte delle campagne non si carica lo dice, e non mostra un totale parziale", () => {
    monta([campagna("a")], { spese: spesa(40_000), contatti: 6, elencoNonLetto: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Alcune campagne non si sono caricate");
    expect(screen.getAllByText(/^400\s*€$/)).toHaveLength(1); // nella sua riga, non nel totale
  });

  it("su pochi contatti non dice che costano troppo; da cinque in su sì", () => {
    const vista = monta([campagna("a")], { spese: spesa(40_000), contatti: 4 });
    expect(screen.queryByText(/costa più del previsto/)).toBeNull();
    vista.unmount();
    monta([campagna("a")], { spese: spesa(40_000), contatti: 5 });
    expect(screen.getByText(/costa più del previsto/)).toBeInTheDocument();
  });

  it("approvare un budget chiede conferma e dice la spesa massima", async () => {
    monta([campagna("a", { stato: "review", codice: null })]);
    fireEvent.click(screen.getByRole("button", { name: /^Approva: / }));
    const finestra = await screen.findByRole("alertdialog");
    expect(azioni.onDecidi).not.toHaveBeenCalled();
    expect(within(finestra).getByText(/750/)).toBeInTheDocument();
    fireEvent.click(within(finestra).getByRole("button", { name: "Approva il budget" }));
    await waitFor(() => expect(azioni.onDecidi).toHaveBeenCalledWith("a", true));
  });

  it("avviare chiede conferma; «Annulla» non avvia niente", async () => {
    monta([campagna("a", { stato: "published" })]);
    fireEvent.click(screen.getAllByRole("button", { name: /^Avvia: / })[0]);
    const finestra = await screen.findByRole("alertdialog");
    expect(within(finestra).getByText(/comincia a spendere\.$/)).toBeInTheDocument();
    fireEvent.click(within(finestra).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(azioni.onStato).not.toHaveBeenCalled();
  });

  it("chi non è titolare non approva e non avvia", () => {
    monta([campagna("a", { stato: "review", codice: null }), campagna("b", { stato: "published" })], { titolare: false });
    expect(screen.queryByRole("button", { name: /^Approva/ })).toBeNull();
    for (const avvia of screen.queryAllByRole("button", { name: /^Avvia: / })) {
      expect(avvia).toBeDisabled();
      expect(avvia).toHaveAttribute("title", "Solo il titolare può avviare una campagna.");
    }
    expect(screen.getByText(/aspetta l'ok del titolare/)).toBeInTheDocument();
  });
});
