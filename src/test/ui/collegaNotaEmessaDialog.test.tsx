/**
 * La finestra propone e spiega, ma collega solo alla conferma. Il file originale si legge solo per le note entrate
 * prima che l'importazione salvasse il riferimento, e se non si legge lo si dice.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ rpc: vi.fn(), leggi: vi.fn(), proposta: {} as Record<string, unknown>, conRiferimento: null as Record<string, unknown> | null, errore: null as { message: string } | null }));
vi.mock("@/integrations/supabase/client", () => {
  const c: Record<string, unknown> = {};
  for (const k of ["select", "eq"]) c[k] = () => c;
  c.maybeSingle = async () => ({ data: { external_xml_body_index: 0 }, error: null as null });
  return { supabase: { from: () => c, rpc: async (nome: string, args: Record<string, unknown>) => {
    m.rpc(nome, args);
    if (nome === "nota_emessa_proposta") return { data: args.p_riferimenti && m.conRiferimento ? m.conRiferimento : m.proposta, error: null as null };
    return m.errore ? { data: null as null, error: m.errore } : { data: { esito: "collegata", fattura_stornata: true, credito_cliente: 0 }, error: null as null };
  } } };
});
vi.mock("@/lib/fatturazione/originaleEmessaImportata", () => ({ leggiOriginaleEmessa: m.leggi }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/orders/financialRefresh", () => ({ refreshFinancialQueries: vi.fn() }));
import { toast } from "sonner";
import { CollegaNotaEmessaDialog } from "@/components/fatturazione/CollegaNotaEmessaDialog";

const cand = (id: string, numero: string, capienza = 1000) => ({ id, numero, data: "2026-10-01", totale: 1000, incassato: 0, capienza });
const base = { certezza: "nessuna", motivo: "senza_riferimento", fattura_id: null as string | null, riferimenti: [] as unknown[], riferimenti_salvati: true, collegata_a: null as string | null, candidate: [cand("f1", "12/A"), cand("f2", "13/A"), cand("f3", "14/A", 50)] };
const XML = `<F><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>12345678901</IdCodice></IdFiscaleIVA></DatiAnagrafici></CedentePrestatore><CessionarioCommittente/></FatturaElettronicaHeader>
<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD04</TipoDocumento><Data>2026-11-01</Data><Numero>NC1</Numero></DatiGeneraliDocumento><DatiFattureCollegate><IdDocumento>12/A</IdDocumento><Data>2026-10-01</Data></DatiFattureCollegate></DatiGenerali></FatturaElettronicaBody></F>`;
const chiudi = vi.fn();
const apri = (xml: string | null = null) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CollegaNotaEmessaDialog nota={{ id: "n1", company_id: "az", numero: "NC1", totale: 200, cliente: "Cliente", xml }} onChiudi={chiudi} />
  </QueryClientProvider>);
const scritture = () => m.rpc.mock.calls.filter(([n]) => n !== "nota_emessa_proposta");
const radio = (n: string) => screen.findByRole("radio", { name: `Storna la fattura ${n}` });

beforeEach(() => { vi.clearAllMocks(); m.proposta = { ...base }; m.conRiferimento = null; m.errore = null; });

describe("CollegaNotaEmessaDialog", () => {
  it("corrispondenza certa: già scelta e spiegata, ma parte solo alla conferma", async () => {
    m.proposta = { ...base, certezza: "certa", motivo: null, fattura_id: "f1", riferimenti: [{ numero: "12/A", data: "2026-10-01" }] };
    apri();
    expect(await radio("12/A")).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Il file cita la fattura «12/A»: numero, data e cliente coincidono.");
    expect(scritture()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Collega" }));
    await waitFor(() => expect(scritture()).toEqual([["nota_emessa_collega", { p_nota: "n1", p_fattura: "f1" }]]));
    await waitFor(() => expect(chiudi).toHaveBeenCalled());
  });

  it("senza proposta non sceglie niente; chi non ha capienza non si può scegliere", async () => {
    apri();
    expect(await radio("12/A")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Collega" })).toBeDisabled();
    expect(await radio("14/A")).toBeDisabled();
    fireEvent.click(await radio("13/A"));
    expect(screen.getByRole("button", { name: "Collega" })).toBeEnabled();
  });

  it("già collegata: si cambia o si toglie", async () => {
    m.proposta = { ...base, collegata_a: "f1" };
    apri("fatture-xml/az/x.xml");
    expect(await radio("12/A")).toBeChecked();
    expect(m.leggi).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Togli il collegamento" }));
    await waitFor(() => expect(scritture()).toEqual([["nota_emessa_scollega", { p_nota: "n1" }]]));
  });

  it("nota vecchia: legge il riferimento dal file originale e rifà la proposta", async () => {
    m.proposta = { ...base, riferimenti_salvati: false };
    m.conRiferimento = { ...base, certezza: "certa", motivo: null, fattura_id: "f2", riferimenti: [{ numero: "13/A", data: "2026-10-01" }] };
    m.leggi.mockResolvedValue({ xml: XML });
    apri("fatture-xml/az/x.xml");
    expect(await radio("13/A")).toBeChecked();
    expect(m.rpc).toHaveBeenLastCalledWith("nota_emessa_proposta", { p_nota: "n1", p_riferimenti: [{ numero: "12/A", data: "2026-10-01" }] });
  });

  it.each([["file illeggibile", () => m.leggi.mockRejectedValue(new Error("x"))], ["file di un'altra nota", () => m.leggi.mockResolvedValue({ xml: XML.replace("NC1", "NC9") })]])(
    "%s: lo dice, senza inventare", async (_n, prepara) => {
      prepara(); m.proposta = { ...base, riferimenti_salvati: false };
      apri("fatture-xml/az/x.xml");
      expect(await screen.findByText("Non riesco a leggere il file della nota: scegli tu la fattura.")).toBeInTheDocument();
    });

  it("se il database rifiuta, la finestra resta aperta col motivo", async () => {
    m.errore = { message: "La nota di credito supera quanto resta da stornare su questa fattura." };
    apri();
    fireEvent.click(await radio("12/A"));
    fireEvent.click(screen.getByRole("button", { name: "Collega" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Collegamento non salvato", expect.anything()));
    expect(chiudi).not.toHaveBeenCalled();
  });
});
