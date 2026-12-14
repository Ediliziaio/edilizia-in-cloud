import { acceptanceDaModello } from "../../../supabase/functions/collaudo-commessa/model";
import type { ModuloSchema, ValoreCampo } from "../../../supabase/functions/_shared/moduliCantiere";
import { esempioRapportino, materialeEsempio, FASI_ANTEPRIMA } from "./anteprimaModulo";

export async function pdfDimostrativo(schema: ModuloSchema, verbale: boolean, fineLavori: boolean, valori: ValoreCampo[], prova = esempioRapportino) {
  const data = "2027-03-18";
  const company = "FACSIMILE - Impresa di esempio";
  const id = "00000000-0000-4000-8000-000000000001";
  if (verbale) {
    const { renderAcceptance } = await import("../../../supabase/functions/collaudo-commessa/render");
    const contenuto = acceptanceDaModello(data, schema);
    return renderAcceptance({...contenuto, valori}, {
      company, order:"PROVA", address:"Cantiere dimostrativo", id, version:1,
    });
  }
  const { renderRapportino } = await import("../../../supabase/functions/genera-pdf-rapportino/render");
  const fasi = schema.blocchi.fasi ? FASI_ANTEPRIMA : [];
  return renderRapportino({
    report: {
      id, data_lavoro:data, ore_lavorate:Number(prova.ore), lavoro_completato:fineLavori,
      descrizione_lavori:prova.descrizione,
      ordine:{order_code:"PROVA", description:"Cantiere dimostrativo"},
      autore:{ first_name:"Operatore", last_name:"Esempio" },
      campi_extra:valori, stato:"bozza", role_type:"employee",
      fasi_lavorate:fasi.map(f => ({phase_id:f.id,nome:f.nome})),
      materiali_usati:schema.blocchi.materiali ? [materialeEsempio(schema)] : [],
    },
    company:{ name:company }, branding:{}, phases:fasi.map(f => ({id:f.id,name:f.nome})),
    punches:[], warnings:[], revision:"ANTEPRIMA", generatedAt:data+"T12:00:00Z",
  }, async () => null);
}
