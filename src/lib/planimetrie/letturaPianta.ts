/**
 * La chiamata a `planimetria-genera`, in un posto solo (18/12/2026): la usano la pagina
 * «Nuova planimetria» e «Schizzo → pianta» dentro il sopralluogo. Stessa richiesta, stesso
 * addebito (lo decide la funzione: un credito a lettura, rimborsato se la lettura non riesce).
 */
import { supabase } from "@/integrations/supabase/client";
import {
  fotoPerRilievo, inBase64, leggiRispostaAI, preparaImmagine,
  type EsitoAI, type RichiestaAI,
} from "@/components/planimetrie/editor/generazione";
import { notaLetturaPianta } from "@/lib/planimetrie/documentoImmagine";
import type { SorgenteDocumentoPianta } from "@/components/planimetrie/ConfrontoDocumentoPianta";

export async function chiediLetturaPianta(richiesta: RichiestaAI): Promise<EsitoAI> {
  const { data, error } = await supabase.functions.invoke("planimetria-genera", { body: richiesta });
  // Diagnostica locale del collaudo: nessuna immagine, credenziale o dato del cliente.
  if (import.meta.env.DEV && data?.success) console.debug("[planimetria-lettura]", JSON.stringify({
    versione: data.versione_prompt, tentativi: data.tentativi, generazione: data.generazione,
    controlli_documento: data.planimetria?.letturaDocumento,
    livelli: data.planimetria?.livelli?.map((l: { fatto: { locali: unknown[]; aperture: unknown[]; elementi: unknown[]; muri: unknown[] } }) => l.fatto),
  }));
  if (!error) return leggiRispostaAI(data, 200);
  // l'errore della funzione ha il motivo nel corpo della risposta
  const risposta = (error as { context?: Response }).context;
  if (risposta && typeof risposta.json === "function") {
    const corpo: unknown = await risposta.json().catch((): unknown => null);
    return leggiRispostaAI(corpo, risposta.status);
  }
  return leggiRispostaAI(null, null);
}

type Traduci = (frase: string) => string;

/** Il motivo e, sempre, che fine ha fatto il credito: chi legge deve sapere se ha pagato. */
export function messaggioErroreLettura(esito: Extract<EsitoAI, { ok: false }>, t: Traduci) {
  const stato = esito.credito === "rimborsato" ? t("Il credito è stato rimborsato.")
    : esito.credito === "non_addebitato" ? t("Nessun credito è stato addebitato.")
    : t("Non è stato possibile verificare l’esito del credito. Controlla il saldo prima di riprovare.");
  return `${esito.messaggio} ${stato}`;
}

export const MASSIMO_FOTO_PARETI = 6;

/**
 * La richiesta per uno schizzo quotato di una stanza sola. Con le foto delle pareti l'ingresso
 * diventa «rilievo»: lo schizzo resta il foglio, le foto servono a vedere finestre e sanitari,
 * `appunti` (le misure già scritte nell'area) è il testo che il rilievo pretende.
 */
export async function richiestaDaSchizzo(input: {
  companyId: string; schizzo: Blob; nomeAmbiente: string; appunti?: string; fotoPareti?: Blob[];
}): Promise<{ richiesta: RichiestaAI; sorgente: SorgenteDocumentoPianta } | null> {
  const pronta = await preparaImmagine(input.schizzo);
  if (!pronta) return null;
  const pareti = (input.fotoPareti ?? []).slice(0, MASSIMO_FOTO_PARETI);
  const appunti = input.appunti?.trim().slice(0, 6000) ?? "";
  const rilievo = pareti.length > 0 && appunti.length > 0;
  const richiesta: RichiestaAI = {
    company_id: input.companyId, ingresso: rilievo ? "rilievo" : "schizzo",
    nota: notaLetturaPianta("ambiente", input.nomeAmbiente, "", true),
    mime: pronta.mime, file_base64: await inBase64(pronta.file), larghezza: pronta.larghezza, altezza: pronta.altezza,
  };
  if (rilievo) {
    richiesta.testo = appunti;
    richiesta.foto_base64 = [];
    for (const f of pareti) richiesta.foto_base64.push(await fotoPerRilievo(f));
  }
  const sorgente: SorgenteDocumentoPianta = { file: pronta.file, nome: `Schizzo ${input.nomeAmbiente}`.trim() };
  if (pronta.foglio && (pronta.foglio.larghezza < pronta.larghezza || pronta.foglio.altezza < pronta.altezza)) {
    sorgente.foglio = { x: pronta.foglio.x / pronta.larghezza, y: pronta.foglio.y / pronta.altezza,
      larghezza: pronta.foglio.larghezza / pronta.larghezza, altezza: pronta.foglio.altezza / pronta.altezza };
  }
  return { richiesta, sorgente };
}
