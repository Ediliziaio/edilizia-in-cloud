import { aPlanimetria, duplicaProposta, piantaVuota, type Destinazione } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanzaDaMisure } from "@/components/planimetrie/editor/comandi";
import { PAVIMENTI_STANZA } from "../../../shared/planimetrie/finiture";

export function avvioStanza(larghezza: number, lunghezza: number, nome: string | undefined,
  destinazione: Destinazione, campioni: string[], sfrido: number) {
  if (![larghezza,lunghezza].every(n=>Number.isFinite(n) && n>=50 && n<=20000))
    throw new Error("Ogni lato deve misurare da 0,50 a 200 m.");
  if (campioni.length && (!Number.isFinite(sfrido) || sfrido<0 || sfrido>100))
    throw new Error("Controlla lo sfrido.");
  if (new Set(campioni).size!==campioni.length || campioni.length>3)
    throw new Error("Scegli al massimo tre pavimenti diversi.");
  const stanza = aggiungiStanzaDaMisure(piantaVuota(),larghezza,lunghezza,
    {nome,destinazione,stato:"esistente"});
  let documento = aPlanimetria(stanza.pianta);
  const piano = documento.livelli[0];
  if (!piano.fatto.locali.length) throw new Error("Controlla le dimensioni della stanza.");
  for (const id of campioni) {
    const materiale = PAVIMENTI_STANZA.find(c=>c.id===id);
    if (!materiale) throw new Error("Il campione scelto non è disponibile.");
    const copia = duplicaProposta(documento,piano.id);
    documento = copia.documento;
    const proposta = documento.livelli[0].proposte.find(v=>v.id===copia.id)!;
    // Alternative indipendenti dello stesso rilievo, senza prezzi presunti.
    delete proposta.alternativaDi;
    proposta.nome = materiale.nome;
    const locale = proposta.locali[0];
    locale.finiture = {pavimento:materiale.descrizione,pavimentoSpecifico:true};
    proposta.forniturePavimenti = {[locale.id]:{materiale:materiale.descrizione,sfrido}};
  }
  return documento;
}
