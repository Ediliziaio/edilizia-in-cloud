import { ConflittoComputoCloud, leggiComputoCloud, primoComputoCloudEsistente, salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { completaContestoComputo, contestoComputoDaPianta } from "./contestoComputo";
import type { PermessiScelta } from "@/lib/preventivatore/selezionaCliente";
import { oggiIso } from "./dataPrezzi";
import { chiaveBozzaComputo } from "@/lib/computo/editorNativo";
import { caricaPlanimetria, caricaVersione, elencaVersioni } from "./archivio";
import { computoStudio, computoStudioRevisionato, idComputoStudio, studioDaFonte, type FonteStudio } from "./studioImmobiliare";
import { caricaFontiPrezzi } from "./fontiPrezzi";
import { conPrezziProposti, tipiDaCercare } from "./prezziProposti";
import { ambitiDi } from "../../../shared/planimetrie/modello.ts";
import { verificaUrbanisticaAperta } from "../../../shared/planimetrie/urbanistica.ts";

/** Unica bozza per azienda, planimetria, versione e variante, qualunque sia la pagina di partenza. */
export async function apriComputoDaVariante(companyId: string, userId: string, fonte: FonteStudio, permessi: PermessiScelta & { canViewPreventivi?: boolean } = {}) {
  const { planimetriaId, varianteId, versione } = fonte;
  const corrente = await caricaPlanimetria(planimetriaId);
  if (corrente.riga.company_id !== companyId) throw new Error("Scegli una planimetria di questa azienda.");
  const id = await idComputoStudio(fonte);
  if (await leggiComputoCloud(companyId,id)) return { id, precedente:null };

  const revisione = versione === corrente.versione.numero ? corrente.versione : await caricaVersione(planimetriaId,versione);
  const documento = revisione.documento;
  const variante = ambitiDi(documento).find(a => a.propostaId === (fonte.lavoroFatto ? null : varianteId));
  if (!variante) throw new Error("La variante non è disponibile in questa versione.");
  const studio = studioDaFonte(documento,fonte);
  if (!studio.righe.length) throw new Error("Servono ambienti o lavorazioni misurabili per generare il computo.");
  if (studio.bagniDaRivedere.length || studio.cucineDaRivedere.length) throw new Error("Rivedi i locali degli spostamenti nella variante.");
  const aperte = fonte.lavoroFatto ? false : verificaUrbanisticaAperta(documento.urbanistica,varianteId,versione);
  // Gli stessi prezzi dell'editor, della scheda e del fascicolo: quello scritto nella variante, poi il listino
  // dell'azienda, il prezzario di zona e il prezzo indicativo, ognuno con la sua fonte. Dal 28/11 al 22/12/2026 le
  // proposte nascevano senza: l'editor diceva 11.120 € e il computo della stessa pianta 2.380 €.
  const fontiPrezzi = fonte.lavoroFatto || permessi.canViewPreventivi ? await caricaFontiPrezzi(companyId, tipiDaCercare(studio.righe)) : undefined;
  const righe = fontiPrezzi ? conPrezziProposti(studio.righe, fontiPrezzi) : studio.righe;
  let bozza = computoStudio(fonte,`${documento.titolo || corrente.riga.titolo} · ${fonte.lavoroFatto === "pavimenti" ? "Pavimenti · Stato di fatto" : variante.nome}`,righe,aperte,!!fonte.lavoroFatto);
  let precedente: number | null = null;
  let prezziRipresiAl: string | undefined;
  const fonti = await Promise.all((await elencaVersioni(planimetriaId)).filter(v => v.numero < versione).map(async v => ({
    numero:v.numero, id:await idComputoStudio({...fonte,versione:v.numero}),
  })));
  const precedenteId = await primoComputoCloudEsistente(companyId,fonti.map(f=>f.id));
  const daRiprendere = fonti.find(f=>f.id===precedenteId);
  if (daRiprendere) {
    const cloud = await leggiComputoCloud(companyId,daRiprendere.id);
    if (cloud) {
      const vecchia = await caricaVersione(planimetriaId,daRiprendere.numero);
      const vecchieRighe = studioDaFonte(vecchia.documento, fonte).righe;
      const assegnatiPrima = new Set(vecchieRighe.filter(r => r.prezzo).map(r => r.id));
      const bozzaPrima = fonte.lavoroFatto ? cloud.bozza : { ...cloud.bozza, voci: cloud.bozza.voci
        // La sicurezza stimata è un costo in più della previsione, non una lavorazione: nel totale dei lavori non c'è.
        .filter(v => !(v.id.startsWith("sicurezza:") && v.fonte.startsWith("Stima della previsione dei lavori")))
        // Chi non vede i prezzi non eredita quelli proposti.
        .map(v => !fontiPrezzi && !assegnatiPrima.has(v.id) && /da confermare/.test(v.fonte)
          ? { ...v, prezzo: "", fonte: "", tariffa: "", costo: "" } : v) };
      bozza = computoStudioRevisionato(bozza, bozzaPrima,
        computoStudio({ ...fonte, versione: daRiprendere.numero }, "", fontiPrezzi ? conPrezziProposti(vecchieRighe, fontiPrezzi) : vecchieRighe),
        new Set(studio.righe.filter(r => r.quantificazioneSospesa || r.misuraConfermata || r.riscontroScaduto).map(r => r.id)));
      bozza = completaContestoComputo(bozza, cloud.bozza);
      precedente = daRiprendere.numero;
      prezziRipresiAl = cloud.bozza.fontePlanimetria?.prezziAl;
    }
  }

  // Il giorno dei prezzi: quello del computo ripreso, se c'era, altrimenti oggi.
  bozza = { ...bozza, fontePlanimetria: { ...fonte, prezziAl: prezziRipresiAl ?? oggiIso() } };
  bozza = { ...completaContestoComputo(bozza, await contestoComputoDaPianta(companyId, corrente.riga, documento, permessi)), contestoPiantaAcquisito: true };
  const scope = chiaveBozzaComputo(companyId,userId,`preventivo:${id}`);
  try {
    await salvaComputoCloud(companyId,id,scope,bozza,0);
  } catch (e) {
    if (!(e instanceof ConflittoComputoCloud) || !await leggiComputoCloud(companyId,id)) throw e;
    return { id, precedente:null };
  }
  return { id, precedente };
}
