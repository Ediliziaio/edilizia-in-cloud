/**
 * I numeri del computo negli otto preventivatori edili (23/12/2026): quantità, prezzo, costi e misure si leggono
 * all'italiana. «1.020» valeva 1,02 — un prezzo mille volte più piccolo — e «1.020,5» lasciava la voce senza
 * numero, senza dirlo. Si prova l'editor vero di ogni modulo, battendo un tasto alla volta.
 */
import { useState, type ComponentType } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VoceDettagli } from "@/components/computo/VoceDettagli";
import type { DettagliVoce } from "@/lib/computo/vociDettagli";
import { battiTasti, riscrivi } from "@/test/helpers/battiTasti";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: true, canViewMargins: true }) }));
// Il selettore di voci dal listino interroga il database: qui non serve.
vi.mock("@/components/bagni/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/tetti/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/climatizzazione/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/elettrico/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/termoidraulico/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/pavimenti/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/piscine/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/components/ristrutturazione/ComputoEditor/AddVocePicker", () => ({ default: (): null => null }));
vi.mock("@/hooks/usePrezzoDiZona", () => ({
  usePrezzoDiZona: () => ({ confronti: [] as unknown[], riepilogo: null as unknown, regione: null as string | null, fonteLabel: null as string | null, isLoading: false, indisponibile: "regione-mancante" }),
}));
vi.mock("@/hooks/useCodiciPrezzarioListino", () => ({ useCodiciPrezzarioListino: () => ({}) }));
vi.mock("@/components/prezzario/PrezzoDiZonaRiepilogo", () => ({ PrezzoDiZonaRiepilogo: (): null => null }));

type Voce = Record<string, unknown>;
type Editor = ComponentType<{ value: Voce[]; onChange: (voci: Voce[]) => void; progettoId: string; companyId: string }>;

const MODULI: Array<{ slug: string; editor: () => Promise<{ default: unknown }> }> = [
  { slug: "bagni", editor: () => import("@/components/bagni/ComputoEditor/ComputoEditor") },
  { slug: "tetti", editor: () => import("@/components/tetti/ComputoEditor/ComputoEditor") },
  { slug: "climatizzazione", editor: () => import("@/components/climatizzazione/ComputoEditor/ComputoEditor") },
  { slug: "elettrico", editor: () => import("@/components/elettrico/ComputoEditor/ComputoEditor") },
  { slug: "termoidraulico", editor: () => import("@/components/termoidraulico/ComputoEditor/ComputoEditor") },
  { slug: "pavimenti", editor: () => import("@/components/pavimenti/ComputoEditor/ComputoEditor") },
  { slug: "piscine", editor: () => import("@/components/piscine/ComputoEditor/ComputoEditor") },
  { slug: "ristrutturazione", editor: () => import("@/components/ristrutturazione/ComputoEditor/ComputoEditor") },
];
const VOCE: Voce = {
  id: "v1", progetto_id: "p1", company_id: "c1", capitolo_nome: "Lavorazioni", descrizione: "Posa", unita_misura: "mq",
  quantita: 2, prezzo_unitario: 500, costo_materiali: 200, costo_manodopera: 100, sconto_pct: 0, importo: 1000,
  listino_voce_id: null, fonte: null, ordine: 0, ambiente: "Cucina",
};

/** Monta l'editor vero, che tiene le voci come fa il wizard, e dice com'è la voce adesso. */
async function monta(slug: string) {
  const Computo = (await MODULI.find((m) => m.slug === slug)!.editor()).default as Editor;
  let adesso: Voce = VOCE;
  function Vista() {
    const [voci, setVoci] = useState([VOCE]);
    adesso = voci[0];
    return <Computo value={voci} onChange={setVoci} progettoId="p1" companyId="c1" />;
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider><Vista /></TooltipProvider>
    </QueryClientProvider>,
  );
  return () => adesso;
}

afterEach(cleanup);

describe.each(MODULI)("computo di $slug", ({ slug }) => {
  it("quantità, prezzo e costi battuti con migliaia e virgola arrivano giusti", async () => {
    const voce = await monta(slug);
    riscrivi(screen.getByLabelText("Quantità Posa"), "1.020,5");
    riscrivi(screen.getByLabelText("Prezzo Posa"), "1.250");
    fireEvent.click(screen.getByText(/Costo unitario/));
    riscrivi(screen.getByLabelText(/Materiali/), "1.100");
    riscrivi(screen.getByLabelText(/Manodopera/), "0,75");
    expect(voce()).toMatchObject({ quantita: 1020.5, prezzo_unitario: 1250, costo_materiali: 1100, costo_manodopera: 0.75 });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un prezzo che non si legge resta scritto col motivo, e la voce risulta senza prezzo", async () => {
    const voce = await monta(slug);
    const prezzo = screen.getByLabelText("Prezzo Posa");
    riscrivi(prezzo, "12o");
    fireEvent.blur(prezzo);
    expect(prezzo).toHaveValue("12o");
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
    expect(voce().prezzo_unitario).toBeNull();
    riscrivi(prezzo, "120");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(voce().prezzo_unitario).toBe(120);
  });
});

describe("dettagli della voce", () => {
  function Dettagli({ onVoce }: { onVoce: (v: DettagliVoce) => void }) {
    const [voce, setVoce] = useState({
      id: "v1", quantita: 1, unita_misura: "mq", ore_previste: null as number | null,
      misure: [{ descrizione: "", parti: 1, lunghezza: 2.125 as number | null, larghezza: null as number | null, altezza: null as number | null }],
    } as Parameters<typeof VoceDettagli>[0]["voce"]);
    return <VoceDettagli embedded idBase="d" voce={voce}
      onChange={(patch) => setVoce((v) => { const dopo = { ...v, ...patch } as typeof v; onVoce(dopo); return dopo; })} />;
  }

  it("ore e misure: migliaia, virgola e tre decimali già salvati", () => {
    const onVoce = vi.fn<(v: DettagliVoce) => void>();
    render(<Dettagli onVoce={onVoce} />);
    const voce = () => onVoce.mock.lastCall![0];
    riscrivi(screen.getByLabelText("Ore previste (ore-persona)"), "1.020,5");
    expect(voce().ore_previste).toBe(1020.5);

    const lunghezza = screen.getByLabelText("Lunghezza, misura 1") as HTMLInputElement;
    expect(lunghezza).toHaveValue("2,125");
    fireEvent.change(lunghezza, { target: { value: "2,12" } });
    battiTasti(lunghezza, "5");
    expect(voce().misure![0].lunghezza).toBe(2.125);
    riscrivi(lunghezza, "1.200");
    expect(voce().misure![0].lunghezza).toBe(1200);
  });
});
