// Il computo metrico dell'app, stampato lato server (07/12/2026): lo stesso codice di
// «Scarica PDF» dell'editor, per il PDF che il bot WhatsApp manda in chat. Il bundle
// (supabase/functions/computo-whatsapp/_render.mjs) va rigenerato quando si tocca il
// documento del computo:  node scripts/computo-render/build.mjs
//
// Logo, copertina e caratteri li prepara l'edge prima di chiamare `pdfComputo` (qui non
// c'è canvas né client supabase): la veste arriva con logo, foto e font già letti.
import { leggiBozzaComputo, bozzaVuota, type BozzaComputo } from "@/lib/computo/editorNativo";
import { leggiModelloComputo, conCondizioniDellArchivio, bozzaDalModello, vesteDalModello, type ContrattoDelModello } from "@/lib/computo/modelloComputo";
import { documentoDefinitivoComputo, type ContestoDocumentoComputo } from "@/lib/computo/documentoComputo";
import { generaDocumentoComputo } from "@/lib/computo/esportaComputo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { fontDelDocumento, fontStandard } from "@/lib/computo/fontDocumento";

export { leggiModelloComputo, vesteDalModello, conCondizioniDellArchivio, fontDelDocumento, fontStandard };

/** I campi che il bot decide; tutto il resto viene dal modello dell'azienda, come per un computo nuovo dell'editor. */
const CAMPI_DEL_BOT = ["titolo", "committente", "oggetto", "indirizzo", "clienteEmail", "clienteTelefono", "ivaModalita", "ivaAliquota", "voci"] as const;

export function bozzaWhatsApp(parziale: Record<string, unknown>, impostazioni: unknown, archivio: ContrattoDelModello[]) {
  const modello = conCondizioniDellArchivio(leggiModelloComputo(impostazioni), archivio);
  const base = bozzaDalModello(bozzaVuota(), modello);
  const scelti = Object.fromEntries(CAMPI_DEL_BOT.filter((k) => k in parziale).map((k) => [k, parziale[k]]));
  const bozza = leggiBozzaComputo(JSON.stringify({ ...base, ...scelti, allegati: [] }));
  return { bozza, totale: totaleElencoComputo(bozza) };
}

export function leggiBozza(payload: unknown): BozzaComputo {
  return leggiBozzaComputo(JSON.stringify(payload));
}

export async function pdfComputo(bozza: BozzaComputo, contesto: ContestoDocumentoComputo): Promise<Uint8Array> {
  const { voci, intestazione } = documentoDefinitivoComputo(bozza, contesto);
  const blob = await generaDocumentoComputo(voci, intestazione as never, []);
  return new Uint8Array(await blob.arrayBuffer());
}
