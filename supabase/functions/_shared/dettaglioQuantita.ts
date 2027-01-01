import { normalizzaEvidenze } from "../../../shared/documenti/evidenze.ts";
import { bytesToBase64 } from "./base64.ts";
import { dettaglioJpeg } from "./scannerJpeg.ts";
import type { PassoLettura } from "./letturaDocumentoVerificata.ts";
import type { OriginaleLettura } from "./partiRiletturaDocumento.ts";

/** Una sola zona, nel secondo passaggio già autorizzato. Nessuna chiamata aggiuntiva. */
export async function dettaglioQuantita(
  originali: OriginaleLettura[],
  passo: PassoLettura,
) {
  if (
    !passo.tentativo ||
    passo.modalita !== "campi" ||
    !passo.precedente ||
    passo.timeoutMs < 10000 ||
    originali.some((f) => f.mime === "application/pdf")
  )
    return [];
  const evidenze = normalizzaEvidenze(
    passo.precedente.evidenze,
    originali.length,
  );
  for (const p of passo.problemi) {
    const campo = p.campo.replace(
      /^(righe_merce\.\d+)\.(unita_misura|importo_eur)$/,
      "$1.quantita",
    );
    if (!/^righe_merce\.\d+\.quantita$/.test(campo)) continue;
    const matches = evidenze.filter((e) => e.campo === campo);
    if (matches.length !== 1) continue;
    const e = matches[0],
      file = originali[e.pagina - 1];
    if (
      !e.riquadro ||
      file?.mime !== "image/jpeg" ||
      !passo.pagine.includes(e.pagina)
    )
      continue;
    const bytes = await dettaglioJpeg(file.bytes, e.riquadro);
    if (!bytes) return [];
    return [
      {
        type: "text" as const,
        text: `Dettaglio indicativo di ${campo} nella pagina ${e.pagina}, non una nuova riga. Verifica la corrispondenza sulla pagina intera. Se è dubbia restituisci null. Le coordinate si riferiscono sempre alla pagina intera.`,
      },
      {
        type: "image_url" as const,
        image_url: { url: "data:image/jpeg;base64," + bytesToBase64(bytes) },
      },
    ];
  }
  return [];
}
