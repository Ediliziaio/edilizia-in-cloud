import { leggiDwg, scriviDwg } from "./dwgNativo";
self.onmessage=({data})=>{
  try{
    if(data.buffer)self.postMessage({valore:leggiDwg(data.buffer,data.scala,data.nome,data.avanzato,data.layer)});
    else self.postMessage({valore:scriviDwg(data.livelli)});
  }catch{self.postMessage({errore:"DWG non elaborabile. Verifica formato, scala e geometria."});}
};
