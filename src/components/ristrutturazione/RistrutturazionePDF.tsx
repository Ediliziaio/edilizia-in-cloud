import { specializzazione } from "@/lib/moduli-vendita/settori";
import { isSport } from "@/lib/moduli-vendita/sportCatalog";
/**
 * RistrutturazionePDF — il PDF cliente del preventivo Ristrutturazione.
 *
 * Dal 20/09/2026 l'impaginazione non sta più qui: gli otto moduli edili
 * consegnano lo stesso documento, il «Piano dei lavori» di
 * `@/components/preventivi/pdf/DocumentoEdilePDF`. Questo file dice solo che
 * cosa cambia per le ristrutturazioni: le parole di copertina e i fatti
 * dell'intervento da mettere nella scheda.
 */
import * as React from "react";
import type { RstPdfEnriched } from "@/hooks/useRistrutturazionePDF";
import { DocumentoEdilePDF } from "@/components/preventivi/pdf/DocumentoEdilePDF";
import { costruisciDatiEdile } from "@/components/preventivi/pdf/adattatoreEdile";
import { MODULI_EDILI } from "@/components/preventivi/pdf/moduliEdili";

const MODULO = MODULI_EDILI.ristrutturazione;

export function RistrutturazionePDF(props: RstPdfEnriched) {
  const { progetto: p, template, company, capitoli, totali, media, computoOptions } = props;
  const spec = specializzazione(template?.pdf_blocchi?.modulo_intervento);
  const sport = isSport(template?.pdf_blocchi?.modulo_intervento);
  const dati = costruisciDatiEdile({
    modulo: spec ? {...MODULO,etichetta:spec.area.title,titoloCopertina:spec.title,sottotitoloCopertina:spec.area.summary} : sport ? { ...MODULO, etichetta: "Impianti sportivi", titoloCopertina: "Il tuo impianto sportivo", sottotitoloCopertina: "Proposta di intervento" } : MODULO,
    progetto: p,
    template: template as unknown as Record<string, unknown>,
    azienda: company,
    capitoli,
    totali,
    media,
    opzioniComputo: computoOptions,
    schedaModulo: sport || spec ? [] : [
      { etichetta: "Vani", valore: p.numero_vani ? String(p.numero_vani) : null },
      { etichetta: "Altezza media", valore: p.altezza_media_m ? `${String(p.altezza_media_m).replace(".", ",")} m` : null },
    ],
  });
  if (spec) {
    dati.settoreIntervento = spec.title;
    dati.scheda = dati.scheda.filter(v=>v.etichetta !== "Immobile");
    dati.passiChiusura = [
      {titolo:"Conferma",descrizione:"Rivediamo insieme le quantità e il perimetro della proposta."},
      {titolo:"Avvio",descrizione:spec.area.start+"."},
      {titolo:"Consegna",descrizione:spec.area.end+"."},
    ];
  }
  if (sport) {
    dati.impiantoSportivo = true;
    dati.scheda = dati.scheda.map(voce => voce.etichetta === "Immobile"
      ? { etichetta: "Impianto", valore: "Impianto sportivo" } : voce);
    dati.passiChiusura = [
      { titolo: "Conferma", descrizione: "Verifichiamo insieme le voci della proposta prima della conferma." },
      { titolo: "Definizione tecnica", descrizione: "Concordiamo materiali, accessi e aree di lavoro." },
      { titolo: "Programmazione", descrizione: "Definiamo le date con chi gestisce le attività sportive." },
      { titolo: "Realizzazione", descrizione: "Eseguiamo le lavorazioni concordate." },
      { titolo: "Verifiche e consegna", descrizione: "Rivediamo gli interventi eseguiti e le indicazioni per la ripresa del gioco." },
    ];
  }
  return <DocumentoEdilePDF dati={dati} />;
}

export default RistrutturazionePDF;
