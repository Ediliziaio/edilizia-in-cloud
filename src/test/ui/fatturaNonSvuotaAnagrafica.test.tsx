// 28/12/2026: una fattura da rendiconto nasceva senza via, codice destinatario e PEC, e
// «Fine modifica» li cancellava dall'anagrafica del cliente.
import { useReducer } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const db = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az-1" }));
vi.mock("@/hooks/useAnagraficheNative", () => ({ useAnagraficheNative: (): { data: unknown[] } => ({ data: [] }) }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      update: (...a: unknown[]) => {
        db.update(...a);
        return { eq: () => ({ eq: async (): Promise<{ error: unknown }> => ({ error: undefined }) }) };
      },
    }),
  },
}));

import { EditorClienteSection } from "@/pages/azienda/fatturazione/editor/EditorClienteSection";
import { editorReducer, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { prefillFatturaDaRendiconto } from "@/lib/appalto/fattura";

const INCOMPLETO = {
  ragione_sociale: "Edile Prova srl", partita_iva: "01234567890", codice_fiscale: "01234567890", tipo_cliente: "B2B",
  indirizzo_cap: "20121", indirizzo_comune: "MILANO", indirizzo_provincia: "MI",
};

function Harness() {
  const [state, dispatch] = useReducer(editorReducer, {
    tipo: "fattura", stato: "bozza", _initialized: true, righe: [], anagrafica_id: "cli-1", cliente_snapshot: INCOMPLETO,
  } as unknown as EditorState);
  return <EditorClienteSection state={state} dispatch={dispatch} />;
}

const apri = () => {
  render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
  fireEvent.click(screen.getAllByRole("button", { name: "Modifica" })[0]);
};
const chiudi = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Fine modifica" })); }); };

describe("«Fine modifica» sul cliente della fattura", () => {
  beforeEach(() => db.update.mockClear());

  it("senza correzioni non scrive niente in anagrafica", async () => {
    apri();
    await chiudi();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("scrive solo il campo corretto, mai i vuoti del documento", async () => {
    apri();
    fireEvent.change(screen.getByDisplayValue("Edile Prova srl"), { target: { value: "Edile Nuova srl" } });
    await chiudi();
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledWith({ ragione_sociale: "Edile Nuova srl" });
  });
});

describe("Fattura da rendiconto", () => {
  const dati = {
    numero: 11, periodoDal: "2026-12-01", periodoAl: "2026-12-31", cantieri: [] as never[], regimeIva: "reverse_charge" as const, ritenutaPct: 0,
    committente: { business_name: "Edile Prova srl", vat_number: "01234567890", postal_code: "20121", city: "MILANO", province: "MI" },
  };
  const scheda = {
    id: "cli-1", tipo_cliente: "B2B", ragione_sociale: "Edile Prova srl", partita_iva: "01234567890", codice_sdi: "ABC1234",
    pec: "prova@pec.it", indirizzo_via: "Via Roma 1", indirizzo_cap: "20123", indirizzo_comune: "MILANO", indirizzo_provincia: "MI",
  };

  it("prende il cliente dall'anagrafica fiscale, con codice destinatario, PEC e via", () => {
    expect(prefillFatturaDaRendiconto({ ...dati, anagraficaId: "cli-1", anagrafica: scheda }).cliente_snapshot).toMatchObject({
      codice_sdi: "ABC1234", pec: "prova@pec.it", indirizzo_via: "Via Roma 1", indirizzo_cap: "20123",
    });
  });

  it("se in anagrafica manca la via prende tutto l'indirizzo del profilo, non mezzo", () => {
    const c = prefillFatturaDaRendiconto({
      ...dati, committente: { ...dati.committente, address: "Via Po 2" }, anagrafica: { ...scheda, indirizzo_via: null },
    }).cliente_snapshot;
    expect(c).toMatchObject({ indirizzo_via: "Via Po 2", indirizzo_cap: "20121", codice_sdi: "ABC1234" });
  });
});
