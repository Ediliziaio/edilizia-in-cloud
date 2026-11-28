import { describe, expect, it, vi } from "vitest";
import { coordinaChatProgetto, specialistiPerRichiesta } from "../../../shared/planimetrie/coordinamentoSilvio";
import { verificaSpostamentoInterpretato } from "../../../shared/planimetrie/interpreteComandi";
import type { ContestoChatProgetto } from "../../../shared/planimetrie/chatProgetto";

const contesto: ContestoChatProgetto = {stato:"fatto",piano:"Terra",alternative:[],
  ambiente:{nome:"Autorimessa",destinazione:"altro",superficieMq:29.04,superficieTavolaMq:46.5,origineSuperficie:"stimata",altezzaCm:270,origineAltezza:"stimata"}};
const parere = JSON.stringify({ambienteId:"principale",osservazione:"Verifica il perimetro."});
const valida = JSON.stringify({testo:"Controlla la misura del garage.",modifiche:[]});
const invalida = JSON.stringify({testo:"Nuovo tramezzo",modifiche:[{tipo:"tramezzo",valore:"999"}]});

describe("Silvio coordina gli specialisti della planimetria", () => {
  it("avvia in parallelo, raccoglie i pareri e usa una sola sintesi", async () => {
    const avviati: string[] = [];
    let fine!: () => void;
    const attesa = new Promise<void>(ok=>{fine=ok;});
    const promessa = coordinaChatProgetto("Qual è la superficie?",contesto,[],"Coordina",async(ruolo,_,dati)=>{
      avviati.push(ruolo);
      if (ruolo === "silvio") {
        expect(JSON.parse(dati).pareri).toHaveLength(2);
        return valida;
      }
      await attesa;
      return parere;
    });
    expect(avviati).toEqual(["ambienti","misure"]);
    fine();
    expect((await promessa).risposta?.modifiche).toEqual([]);
    expect(avviati.at(-1)).toBe("silvio");
  });
  it("accetta un riscontro del progetto senza superare tre specialisti",()=>{
    expect(specialistiPerRichiesta("Sposta la parete","impianti")).toEqual(["ambienti","impianti","distribuzione"]);
    expect(specialistiPerRichiesta("Cambia il parquet")).toContain("finiture");
  });
  it("scarta un parere su un ambiente estraneo e segnala un servizio indisponibile",async()=>{
    const r = await coordinaChatProgetto("Misura",contesto,[],"",async(ruolo,_,dati)=>{
      if (ruolo==="ambienti") throw new Error("timeout");
      if (ruolo==="misure") return JSON.stringify({ambienteId:"altro",osservazione:"Inventata"});
      expect(JSON.parse(dati).pareri).toEqual([]);
      return valida;
    });
    expect(r.verifiche.every(v=>v.stato==="indisponibile")).toBe(true);
    expect(r.risposta?.testo).toContain("garage");
  });
  it("chiede una sola revisione dei comandi respinti e ricontrolla il risultato",async()=>{
    const esegui=vi.fn(async(ruolo:string)=>ruolo==="silvio" || ruolo==="revisione" ? invalida : parere);
    expect((await coordinaChatProgetto("Tramezzo",contesto,[],"",esegui)).risposta).toBeNull();
    expect(esegui.mock.calls.filter(([r])=>r==="revisione")).toHaveLength(1);
    const riparata=await coordinaChatProgetto("Tramezzo",contesto,[],"",async(r)=>r==="silvio"?invalida:r==="revisione"?valida:parere);
    expect(riparata.risposta?.testo).toContain("garage");
  });
  it("ricorda la causa verificata e la usa nella prossima richiesta pertinente",async()=>{
    const prima = await coordinaChatProgetto("Tramezzo",contesto,[],"",async(r)=>r==="silvio"?invalida:r==="revisione"?valida:parere);
    expect(prima.correzione).toBe("tramezzo");
    const istruzioni: string[] = [];
    for (const frase of ["Sposta la parete", "Prova il parquet"]) {
      await coordinaChatProgetto(frase,contesto,[],"",async(r,istruzione)=>{
        if(r!=="silvio") return parere;
        istruzioni.push(istruzione);
        return valida;
      },undefined,prima.correzione);
    }
    expect(istruzioni[0]).toContain("Verifica preventiva");
    expect(istruzioni[1]).not.toContain("Verifica preventiva");
  });
  it("una domanda informativa e gli specialisti indisponibili non autorizzano una modifica",async()=>{
    const modifica=JSON.stringify({testo:"Rinomino",modifiche:[{tipo:"rinomina",valore:"Stanza"}]});
    const r=await coordinaChatProgetto("Quanto misura?",contesto,[],"",async(a)=>a==="silvio" || a==="revisione" ? modifica : parere);
    expect(r.correzione).toBe("informazione");
    expect(r.daRimborsare).toBe(true);
    const senza=await coordinaChatProgetto("Rinomina",contesto,[],"",async(a)=>a==="silvio" ? modifica : "null");
    expect(senza.risposta?.modifiche).toEqual([]);
    expect(senza.daRimborsare).toBe(true);
  });
  it("ricontrolla il bersaglio e la distanza dell’interprete prima di modificare la bozza",()=>{
    const esito={comandi:["Sposta il tramezzo di 20 cm verso Camera"],domanda:""};
    expect(verificaSpostamentoInterpretato(esito,"di 0,2 metri",["Camera"])).toBe(esito);
    expect(verificaSpostamentoInterpretato(esito,"di 200 mm",["Camera"])).toBe(esito);
    expect(verificaSpostamentoInterpretato(esito,"di 0,3 metri",["Camera"])?.comandi).toEqual([]);
    expect(verificaSpostamentoInterpretato(esito,"di 20 cm",["Camera","CAMERA"])?.comandi).toEqual([]);
    expect(verificaSpostamentoInterpretato(esito,"di 20 cm",["Studio"])?.comandi).toEqual([]);
  });
});
