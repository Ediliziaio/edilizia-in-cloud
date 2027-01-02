import { leggiImporto, TIPI_SPESA, type TipoSpesa } from "@/lib/campo/spese";
import { rigaUscita } from "./usciteSenzaFattura";

export type Destinazione = "generale" | "commessa" | "mezzo";
export type Pagamento = "carta" | "contanti" | "personale";
export type SpesaRapida = {
  nome: string;
  totale: string;
  data: string;
  tipo: TipoSpesa | "";
  destinazione: Destinazione | "";
  ordine: string;
  mezzo: string;
  pagamento: Pagamento | "";
};

export function nuovaSpesa(oggi: string): SpesaRapida {
  return { nome: "", totale: "", data: oggi, tipo: "", destinazione: "", ordine: "", mezzo: "", pagamento: "" };
}

export function preparaSpesa(f: SpesaRapida, oggi: string, company: string, user: string, id: string) {
  const totale = leggiImporto(f.totale);
  if (!company || !user || !id) throw Error("Sessione non disponibile");
  if (!totale) throw Error("Controlla il totale");
  if (!f.nome.trim()) throw Error("Indica l’esercente o la descrizione");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(f.data) ||
    !Number.isFinite(Date.parse(f.data)) ||
    new Date(f.data).toISOString().slice(0, 10) !== f.data ||
    f.data > oggi
  )
    throw Error("Controlla la data");
  const categoria = TIPI_SPESA.find((x) => x.value === f.tipo);
  if (!categoria) throw Error("Scegli una categoria");
  if (!f.destinazione) throw Error("Scegli dove attribuire la spesa");
  const ordine = f.destinazione === "commessa" ? f.ordine : "";
  const mezzo = f.destinazione === "mezzo" ? f.mezzo : "";
  if (f.destinazione === "commessa" && !ordine) throw Error("Seleziona la commessa");
  if (f.destinazione === "mezzo" && !mezzo) throw Error("Seleziona il mezzo");
  if (!f.pagamento) throw Error("Indica chi ha pagato");
  const nome = f.nome.trim().slice(0, 200);
  if (f.pagamento === "personale") {
    if (mezzo) throw Error("Per un anticipo personale scegli spese generali o una commessa");
    return {
      tipo: "richiesta" as const,
      riga: {
        id,
        company_id: company,
        user_id: user,
        order_id: ordine || null,
        tipo: categoria.value,
        descrizione: nome,
        importo: totale,
        giorno: f.data,
        pagata_con: "soldi_miei",
      },
    };
  }
  // Uscita già pagata senza fattura. Nessuna aliquota dedotta dallo scontrino.
  const costo = rigaUscita(
    {
      descrizione: nome,
      imponibile: totale.toFixed(2).replace(".", ","),
      aliquota: "0",
      data: f.data,
      mese: "",
      riferimento: "",
      fornitoreId: "",
      categoria: categoria.label,
      commesse: ordine ? [{ id: ordine, pct: "100" }] : [],
      mezzoId: mezzo,
      pagata: true,
      dataPagamento: f.data,
      note: "",
    },
    company,
  );
  return { tipo: "costo" as const, riga: { ...costo, id, payment_method: f.pagamento, recurrence_auto: false } };
}

export type VoceArchivio = {
  updated_at?: string;
  supplier_id?: string | null;
  allegato_path?: string | null;
  id: string;
  name: string;
  amount: number;
  vat_rate: number | null;
  order_id: string | null;
  mezzo_id: string | null;
  allocations: unknown;
  category: string | null;
  due_date: string;
  documento_data: string | null;
  paid_date?: string | null;
  documento_riferimento?: string | null;
  notes?: string | null;
  is_paid: boolean;
  payment_method: string | null;
};

export function ambitoSpesa(r: VoceArchivio): Destinazione {
  if (r.order_id || (Array.isArray(r.allocations) && r.allocations.length)) return "commessa";
  return r.mezzo_id ? "mezzo" : "generale";
}

export function centesimiSpesa(r: VoceArchivio) {
  return Math.round(Number(r.amount) * (100 + Number(r.vat_rate ?? 0)));
}
