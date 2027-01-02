import { useCallback, useState, type ComponentProps } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { toast } from "sonner";
import { archivioBozze, type BozzaSpesa } from "@/lib/costi/bozzeSpesa";
import { NuovaSpesaRapida } from "./NuovaSpesaRapida";
import { MAX_DOCUMENTO_OCR_BYTE, mimeDocumentoOcr } from "../../../shared/documenti/formati";

export function AcquisizioneSpese(props: ComponentProps<typeof NuovaSpesaRapida>) {
  const [coda, metti] = useState<BozzaSpesa[]>([]);
  const [attiva, scegli] = useState<BozzaSpesa>();
  const [occupato, blocca] = useState(false);
  const [cambiata, modificata] = useState(false);
  const iniziata = useCallback(() => modificata(true), []);
  const archivio = archivioBozze(props.company, props.user);
  const client = useQueryClient();
  const queryKey = ["bozze-spese", props.company, props.user];
  const bozze = useQuery({ queryKey, queryFn: archivio.elenco, retry: false, gcTime: 0 });
  const aggiorna = (): void => void client.invalidateQueries({ queryKey });
  async function importa(files: File[]) {
    if (!files.length) return;
    if (
      files.length > 15 ||
      files.some(
        (f) =>
          !f.size ||
          f.size > MAX_DOCUMENTO_OCR_BYTE ||
          !/^image\/(jpeg|png|webp|heic|heif|bmp)$/.test(mimeDocumentoOcr(f)),
      )
    ) {
      toast.error("Scegli fino a 15 foto valide, massimo 18 MB ciascuna.");
      return;
    }
    blocca(true);
    try {
      const lotto: BozzaSpesa[] = [];
      const viste = new Set<string>();
      for (const foto of files) {
        const hash = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", await foto.arrayBuffer())),
        ).join(".");
        if (viste.has(hash)) continue;
        viste.add(hash);
        const b = { id: crypto.randomUUID(), foto };
        await archivio.salva(b);
        lotto.push(b);
      }
      if (lotto.length < files.length) toast.info("Foto identiche escluse dal gruppo.");
      scegli(lotto[0]);
      metti(lotto.slice(1));
    } catch {
      toast.error("Importazione interrotta. Verifica le bozze salvate e lo spazio disponibile.");
    } finally {
      aggiorna();
      blocca(false);
    }
  }
  return (
    <>
      {!attiva && !cambiata && (
        <div className="sr-testa">
          {props.allegati && (
            <label className="sr-btn">
              Importa più foto
              <input
                className="sr-only"
                multiple
                type="file"
                accept="image/*"
                disabled={occupato}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void importa(files);
                }}
              />
            </label>
          )}
          {!!bozze.data?.length && (
            <details>
              <summary>Bozze su questo dispositivo · {bozze.data.length}</summary>
              {bozze.data.map((b) => (
                <div key={b.id} className="sr-gruppo">
                  <button
                    disabled={occupato}
                    className="sr-btn"
                    onClick={async () => {
                      blocca(true);
                      try {
                        scegli(await archivio.apri(b.id));
                      } catch {
                        toast.error("Impossibile aprire la bozza");
                      } finally {
                        blocca(false);
                      }
                    }}
                  >
                    Riprendi · {b.titolo}
                  </button>
                  <button
                    disabled={occupato}
                    onClick={async () => {
                      if (window.confirm("Eliminare questa bozza dal dispositivo?")) {
                        await archivio.elimina(b.id);
                        aggiorna();
                      }
                    }}
                  >
                    Elimina
                  </button>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      {occupato ? (
        <p role="status">Preparazione bozze…</p>
      ) : (
        <>
          {attiva && (
            <p role="status">
              {attiva.foto?.name || "Bozza"} · {coda.length + 1} da controllare. Le bozze restano sul dispositivo
              fino alla conferma o eliminazione.
            </p>
          )}
          <NuovaSpesaRapida
            key={attiva?.id ?? "nuova"}
            {...props}
            bozza={attiva}
            iniziata={iniziata}
            salvata={(esito) => {
              aggiorna();
              if (!coda.length || esito.allegatoMancante) {
                props.salvata(esito);
                return;
              }
              refreshFinancialQueries(client);
              void client.invalidateQueries({ queryKey: ["campo-mie-spese"] });
              void client.invalidateQueries({ queryKey: ["ufficio-spese-cantiere"] });
              toast.success(esito.personale ? "Anticipo inviato" : "Spesa registrata");
              scegli(coda[0]);
              metti(coda.slice(1));
            }}
          />
        </>
      )}
    </>
  );
}
