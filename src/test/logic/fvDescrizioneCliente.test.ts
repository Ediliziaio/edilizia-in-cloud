import {it,expect} from "vitest";
import {descrizioneClienteFv,conDescrizioniFv} from "../../../supabase/functions/_shared/fvListino";
it("ripristina la variante cancellando il testo PDF", () => {
  const f = {descrizione:"Catalogo", custom_field_values:{fv_descrizione_pdf:"  Sintesi  "}};
  expect(descrizioneClienteFv(f, "Variante")).toBe("Sintesi");
  f.custom_field_values.fv_descrizione_pdf = " ";
  expect(descrizioneClienteFv(f, "Variante")).toBe("Variante");
  expect(descrizioneClienteFv(f, null)).toBe("Catalogo");
  expect(descrizioneClienteFv({note_interne:"private"})).toBeNull();
});
it("aggiorna solo i componenti collegati della stessa azienda", async () => {
  const db = {
    from: () => db, select: () => db,
    eq: (campo:string,id:string) => { expect([campo,id]).toEqual(["company_id","A"]); return db; },
    in: (_campo:string,ids:string[]) => {
      expect(ids).toEqual(["f"]);
      return {data:[{id:"f",custom_field_values:{fv_descrizione_pdf:"Nuovo"}}]};
    }
  };
  const collegato={listino_family_id:"f",descrizione_estesa:"Vecchio"};
  const risultato=await conDescrizioniFv(db,"A",[collegato,collegato,{descrizione_estesa:"Originale"}]);
  expect(risultato.map(r=>r.descrizione_estesa)).toEqual(["Nuovo","Nuovo","Originale"]);
});
