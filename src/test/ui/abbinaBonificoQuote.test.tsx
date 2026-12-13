import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { SceltaBonifico } from "@/components/fatturazione/AbbinaBonificoDialog";
import type { IncassoFattura, MovimentoBanca } from "@/lib/fatturazione/abbinaBanca";

const disponibilita = { richiedeQuote: true as const, daVerificare: false, commesse: [
  { ordine_id: "a", nome: "Commessa A", totale: 60, incassato: 0 },
  { ordine_id: "b", nome: "Commessa B", totale: 40, incassato: 0 },
] };
const movimento: MovimentoBanca = { id: "tx", data: "2026-01-03", importo: 30, descrizione: "Pagamento", controparte: null, riferimento: null, conto: null };

describe("abbinamento banca con ripartizione", () => {
  it("richiede quote esatte e le invia con il movimento", () => {
    const onAbbina = vi.fn();
    render(<MemoryRouter><Dialog open><DialogContent><SceltaBonifico
      fattura={{ numero: "42", cliente: "Cliente", residuo: 100 }} incassi={[]}
      banca={{ isLoading: false, isError: false, error: null, data: { bancaCollegata: true, movimenti: [movimento] } }}
      disponibilitaQuote={disponibilita} inCorso={false} onAbbina={onAbbina} onChiudi={() => {}}
    /></DialogContent></Dialog></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /30,00/ }));
    expect(screen.getByRole("button", { name: "Abbina" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Commessa A"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Commessa B"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Abbina" }));
    expect(onAbbina).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "tx", importo: 30,
      quote: [{ ordine_id: "a", centesimi: 2000 }, { ordine_id: "b", centesimi: 1000 }] }));
  });
  it("blocca la creazione se la disponibilità non è caricata", () => {
    const onAbbina = vi.fn();
    render(<MemoryRouter><Dialog open><DialogContent><SceltaBonifico
      fattura={{ numero: "42", cliente: "Cliente", residuo: 100 }} incassi={[]}
      banca={{ isLoading: false, isError: false, error: null, data: { bancaCollegata: true, movimenti: [movimento] } }}
      disponibilitaQuote={null} inCorso={false} onAbbina={onAbbina} onChiudi={() => {}}
    /></DialogContent></Dialog></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /30,00/ }));
    expect(screen.getByRole("button", { name: "Abbina" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Ripartizione dell'incasso non disponibile");
  });
  it("consente di collegare un incasso esistente senza crearne un altro", () => {
    const onAbbina = vi.fn();
    const incasso: IncassoFattura = { id: "incasso", data_movimento: "2026-01-03", importo: 30, metodo: "bonifico", riferimento: null,
      note: null, created_at: "2026-01-03", parlante: false, riconciliazione_id: null, abbinamento: null,
      bonifico_id: null, bonifico_data: null, bonifico_importo: null, bonifico_descrizione: null };
    render(<MemoryRouter><Dialog open><DialogContent><SceltaBonifico
      fattura={{ numero: "42", cliente: "Cliente", residuo: 100 }} incassi={[incasso]}
      banca={{ isLoading: false, isError: false, error: null, data: { bancaCollegata: true, movimenti: [movimento] } }}
      disponibilitaQuote={null} inCorso={false} onAbbina={onAbbina} onChiudi={() => {}}
    /></DialogContent></Dialog></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /30,00/ }));
    fireEvent.click(screen.getByRole("button", { name: "Abbina" }));
    expect(onAbbina).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "tx", incassoId: "incasso" }));
    expect(onAbbina.mock.calls[0][0].quote).toBeUndefined();
  });
  it("ripartisce il lordo della fattura per un bonifico parlante", () => {
    const onAbbina = vi.fn();
    render(<MemoryRouter><Dialog open><DialogContent><SceltaBonifico
      fattura={{ numero: "42", cliente: "Cliente", residuo: 100 }} incassi={[]}
      banca={{ isLoading: false, isError: false, error: null, data: { bancaCollegata: true, movimenti: [{ ...movimento, importo: 89.98 }] } }}
      disponibilitaQuote={disponibilita} inCorso={false} onAbbina={onAbbina} onChiudi={() => {}}
    /></DialogContent></Dialog></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /89,98/ }));
    fireEvent.change(screen.getByLabelText("Lordo €"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Commessa A"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Commessa B"), { target: { value: "40" } });
    expect(screen.getByRole("button", { name: "Abbina" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Ritenuta d’acconto bancaria"), { target: { value: "9,02" } });
    fireEvent.change(screen.getByLabelText("Commissioni bancarie"), { target: { value: "1" } });
    fireEvent.click(screen.getByLabelText("Confermo la ritenuta e le commissioni indicate nella contabile bancaria."));
    fireEvent.click(screen.getByRole("button", { name: "Abbina" }));
    expect(onAbbina).toHaveBeenCalledWith(expect.objectContaining({ parlante: true, importo: 100, ritenuta: 9.02, commissioni: 1, confermato: true,
      quote: [{ ordine_id: "a", centesimi: 6000 }, { ordine_id: "b", centesimi: 4000 }] }));
  });
  it("permette di indicare un bonifico parlante parziale", () => {
    const onAbbina = vi.fn();
    render(<MemoryRouter><Dialog open><DialogContent><SceltaBonifico
      fattura={{ numero: "42", cliente: "Cliente", residuo: 100 }} incassi={[]}
      banca={{ isLoading: false, isError: false, error: null, data: { bancaCollegata: true, movimenti: [{ ...movimento, importo: 45 }] } }}
      disponibilitaQuote={disponibilita} inCorso={false} onAbbina={onAbbina} onChiudi={() => {}}
    /></DialogContent></Dialog></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /45,00/ }));
    fireEvent.click(screen.getByLabelText("Questo è un bonifico parlante."));
    fireEvent.change(screen.getByLabelText("Lordo €"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Commessa A"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Commessa B"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Ritenuta d’acconto bancaria"), { target: { value: "4,51" } });
    fireEvent.change(screen.getByLabelText("Commissioni bancarie"), { target: { value: "0,49" } });
    fireEvent.click(screen.getByLabelText("Confermo la ritenuta e le commissioni indicate nella contabile bancaria."));
    fireEvent.click(screen.getByRole("button", { name: "Abbina" }));
    expect(onAbbina).toHaveBeenCalledWith(expect.objectContaining({ parlante: true, importo: 50, ritenuta: 4.51, commissioni: 0.49, confermato: true }));
  });
});
