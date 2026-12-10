import { expect, it } from "vitest";
import esempio from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { completezzaProgetto } from "@/lib/planimetrie/completezzaProgetto";

it("distingue mancanze e scelte opzionali e considera solo le dotazioni della variante", () => {
  const doc = structuredClone(esempio) as unknown as Planimetria;
  const l = doc.livelli[0];
  l.proposte = [{...structuredClone(l.fatto),id:"A",nome:"Proposta"}];
  const p = l.proposte[0], bagno = p.locali.find(c=>c.destinazione==="bagno")!;
  p.elementi=[];
  const r = completezzaProgetto(doc,l.id,p.id);
  expect(r.find(x=>x.id===bagno.id+"-wc")).toMatchObject({stato:"da_completare",localeId:bagno.id});
  expect(r.find(x=>x.id==="energia-wallbox")?.stato).toBe("opzionale");
  p.elementi.push({id:"wc-prova",tipo:"wc",localeId:bagno.id,larghezza:38,profondita:58,posizione:bagno.contorno[0],rotazione:0,stato:"nuovo",origine:"stimata"});
  expect(completezzaProgetto(doc,l.id,p.id).find(x=>x.id===bagno.id+"-wc")?.stato).toBe("presente");
  expect(completezzaProgetto(doc,l.id).find(x=>x.id==="energia-wallbox")?.stato).toBe("opzionale");
});

it("segnala ACS e regolazione separatamente dal generatore e riconosce i camini reali", () => {
  const doc=structuredClone(esempio) as unknown as Planimetria, piano=doc.livelli[0];
  piano.fatto.elementi=[{id:"pdc",tipo:"pompa_calore",posizione:{x:200,y:200},larghezza:100,profondita:40,stato:"nuovo",rotazione:0,origine:"stimata"},
    {id:"camino",tipo:"camino_legna",posizione:{x:300,y:200},larghezza:110,profondita:55,stato:"nuovo",rotazione:0,origine:"stimata"}];
  const prima=completezzaProgetto(doc,piano.id);
  expect(prima.find(r=>r.id==="energia-camino")?.stato).toBe("presente");
  expect(prima.find(r=>r.id==="acqua-sanitaria")?.stato).toBe("da_verificare");
  expect(prima.find(r=>r.id==="termoregolazione")?.stato).toBe("da_completare");
  expect(prima.find(r=>r.id==="sicurezza-rilevatore_co")?.stato).toBe("opzionale");
  piano.fatto.elementi[1].tipo="camino_elettrico";
  expect(completezzaProgetto(doc,piano.id).some(r=>r.id==="sicurezza-rilevatore_co")).toBe(false);
});

it("non confonde il raffrescamento canalizzato con il ricambio aria e controlla gli esterni", () => {
  const doc=structuredClone(esempio) as unknown as Planimetria, piano=doc.livelli[0];
  const bagno=piano.fatto.locali.find(l=>l.destinazione==="bagno")!;
  piano.fatto.aperture=[];
  piano.fatto.elementi=[{id:"aria",tipo:"bocchetta_mandata",localeId:bagno.id,posizione:bagno.contorno[0],larghezza:40,profondita:14,rotazione:0,stato:"nuovo",origine:"stimata"}];
  piano.fatto.locali.push({...structuredClone(bagno),id:"terrazzo-test",nome:"Terrazzo",destinazione:"terrazzo",aperto:true});
  const righe=completezzaProgetto(doc,piano.id);
  expect(righe.find(r=>r.id===bagno.id+"-aerazione")?.stato).toBe("da_verificare");
  expect(righe.find(r=>r.id==="terrazzo-test-esterno")).toMatchObject({stato:"da_verificare",localeId:"terrazzo-test"});
});
