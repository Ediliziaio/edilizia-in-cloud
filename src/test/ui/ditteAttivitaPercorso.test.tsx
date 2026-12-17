import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DitteContrattiCommessa } from "@/components/orders/DitteContrattiCommessa";

const m = vi.hoisted(() => ({ invalidate: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewCosts: true, canViewSubappaltatoriAmministrazione: true, solaLettura: false }) }));
vi.mock("@/hooks/useAssegnaAlleFasi", () => ({ useAssegnaAlleFasi: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/hooks/useRegistroSubappaltoLocale", () => ({ useRegistroSubappaltoLocale: () => ({ registro: { richieste: [] as never[] }, aggiorna: vi.fn(), disponibile: true }) }));
vi.mock("@/hooks/useVociPrevisteFasi", () => ({
  chiaveVociPreviste: () => ["voci"],
  useVociPrevisteFasi: () => ({ data: [
    { id: "ponte", phase_id: "f1", descrizione: "Ponteggi", quantita: 300, importo: 18000, costo_manodopera: 0, costo_materiali: 0, tariffa_id: "t" },
    { id: "tetto", phase_id: "f2", descrizione: "Tetto", quantita: 100, importo: 10000, costo_manodopera: 0, costo_materiali: 0, tariffa_id: "t" },
  ] }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: m.invalidate }),
  useMutation: () => ({ mutate: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey[0] === "ditte-contratti-commessa" ? {
    fasi: [{ id: "f1", name: "Ponteggi", position: 1 }, { id: "f2", name: "Tetto", position: 2 }, { id: "f3", name: "Senza voci", position: 3 }],
    assegnazioni: [] as never[], ditte: [] as never[], storico: [] as never[], varianti: [] as never[], contratti: [] as never[], schede: [] as never[], sottofasi: [] as never[], senzaSquadra: [] as never[],
  } : [] as never[] }),
}));
vi.mock("@/hooks/useAffidamentiCommessa", () => ({ useAffidamentiCommessa: () => ({ data: [] as never[] }), }));
vi.mock("@/components/orders/AffidaVociDialog", () => ({
  AffidaVociDialog: ({ voci, onChiudi }: { voci: { descrizione: string }[]; onChiudi: () => void }) => (
    <div role="dialog" aria-label="Affidamenti attività">
      {voci.map((v) => <p key={v.descrizione}>{v.descrizione}</p>)}
      <button onClick={onChiudi}>Torna alle ditte</button>
    </div>
  ),
}));
afterEach(cleanup);

it("apre le attività sulla fase scelta e permette poi la vista di tutte le voci", () => {
  render(<DitteContrattiCommessa orderId="ordine" aperto />);
  fireEvent.click(screen.getByRole("button", { name: "Più ditte per Ponteggi" }));
  expect(screen.getByRole("dialog", { name: "Affidamenti attività" })).toHaveTextContent("Ponteggi");
  expect(screen.getByRole("dialog", { name: "Affidamenti attività" })).not.toHaveTextContent("Tetto");
  fireEvent.click(screen.getByRole("button", { name: "Torna alle ditte" }));
  fireEvent.click(screen.getByRole("button", { name: "Ripartisci tra più ditte" }));
  expect(screen.getByRole("dialog", { name: "Affidamenti attività" })).toHaveTextContent("Tetto");
});

it("spiega il percorso e richiede una voce prima di creare affidamenti", () => {
  render(<DitteContrattiCommessa orderId="ordine" aperto />);
  expect(screen.getByRole("button", { name: "Più ditte per Senza voci" })).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "Ditta per l’intera fase Ponteggi" })).toBeVisible();
  expect(screen.getByText(/ognuno avrà la propria attività, quantità e prezzo/)).toBeVisible();
});
