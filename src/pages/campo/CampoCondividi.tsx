import { Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useIsCampo } from "@/hooks/useIsCampo";
import { useCampoAssignments } from "@/hooks/campo/useCampoAssignments";
import { useFotoCantiere } from "@/hooks/useFotoCantiere";
import { destinazioni, riceviCondivisione } from "@/lib/campo/condivisione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";

const Ddt = lazy(() => import("./CampoDDT"));
const Spesa = lazy(() => import("./CampoSpese"));
const pulsante =
  "block w-full rounded-xl border bg-background px-4 py-3 text-left font-semibold";

export default function CampoCondividi() {
  const t = useT();
  const { hash } = useLocation();
  const { user, effectiveCompany, profile } = useAuth();
  const { isOperaio } = useIsCampo();
  return (
    <Suspense fallback={<p role="status">{t("Apro gli allegati…")}</p>}>
      <Ricezione
        key={JSON.stringify([
          hash,
          user?.id,
          effectiveCompany?.id,
          profile?.company_id,
          isOperaio,
        ])}
        id={hash.slice(1)}
        interno={isOperaio}
      />
    </Suspense>
  );
}

function Ricezione({ id, interno }: { id: string; interno: boolean }) {
  const t = useT();
  const [files, setFiles] = useState<File[]>();
  const richiesta = useRef<Promise<File[]> | null>(null);
  const [scelta, scegli] = useState<"ddt" | "spesa" | "foto">();
  useEffect(() => {
    let attivo = true;
    richiesta.current ??= riceviCondivisione(id);
    void richiesta.current.then((elenco) => {
      if (attivo) setFiles(elenco);
    });
    return () => {
      attivo = false;
    };
  }, [id]);
  if (!files) return <p role="status">{t("Apro gli allegati…")}</p>;
  const opzioni = destinazioni(files, interno);
  if (!opzioni)
    return (
      <div className="space-y-4">
        <p role="alert">
          {id === "errore"
            ? t("Scegli fino a 12 foto o PDF per un totale di 18 MB.")
            : t(
                "Allegato non disponibile. Condividilo di nuovo o sceglilo dalla galleria.",
              )}
        </p>
        <Link className={pulsante} to="/campo/ddt">
          {t("Bolla")}
        </Link>
        {interno && (
          <Link className={pulsante} to="/campo/spese">
            {t("Le mie spese")}
          </Link>
        )}
      </div>
    );
  if (scelta === "ddt") return <Ddt condivisi={files} />;
  if (scelta === "spesa" && opzioni.spesa)
    return <Spesa condivisa={files[0]} />;
  return (
    <div className="mx-auto max-w-lg space-y-3">
      <h1 className="text-xl font-bold">{t("Cosa hai ricevuto?")}</h1>
      <ul className="break-all text-sm">
        {files.map((f, i) => (
          <li key={i}>{f.name}</li>
        ))}
      </ul>
      {scelta === "foto" && opzioni.foto ? (
        <FotoRicevute files={files} />
      ) : (
        <>
          <button className={pulsante} onClick={() => scegli("ddt")}>
            {t("Bolla o DDT")}
          </button>
          {opzioni.spesa && (
            <button className={pulsante} onClick={() => scegli("spesa")}>
              {t("Scontrino · leggi con l’AI")}
            </button>
          )}
          {opzioni.foto && (
            <button className={pulsante} onClick={() => scegli("foto")}>
              {t("Foto di cantiere")}
            </button>
          )}
          <p className="text-sm">
            {t(
              "Controlla i dati prima di inviare. Per le spese scegli una foto alla volta.",
            )}
          </p>
        </>
      )}
      <Link className="inline-block py-3 underline" to="/campo" replace>
        {t("Annulla")}
      </Link>
    </div>
  );
}

function FotoRicevute({ files }: { files: File[] }) {
  const t = useT();
  const navigate = useNavigate();
  const { data = [] } = useCampoAssignments();
  const [id, seleziona] = useState("");
  const [restanti, aggiorna] = useState(files);
  const { upload, isUploading } = useFotoCantiere(id, { soloInvio: true });
  const ordine = data.find((a) => a.order_id === id)?.order;
  async function invia() {
    if (!ordine || isUploading) return;
    try {
      const risultato = await upload({
        files: restanti,
        ricevute: true,
        descrizione: t("Foto condivisa · data di caricamento"),
      });
      if (risultato.mancanti.length) aggiorna(risultato.mancanti);
      else navigate("/campo/lavoro/" + id + "/foto", { replace: true });
    } catch {
      /* Il gestore delle foto mostra l'errore e permette di riprovare. */
    }
  }
  return (
    <>
      <select
        aria-label={t("Cantiere")}
        className={pulsante}
        value={id}
        disabled={isUploading || restanti.length < files.length}
        onChange={(e) => seleziona(e.target.value)}
      >
        <option value="">{t("Scegli il cantiere")}</option>
        {data.map((a) => (
          <option key={a.order_id} value={a.order_id}>
            {a.order.order_code || a.order.description || a.order_id}
          </option>
        ))}
      </select>
      <p>
        {t(
          "Le foto ricevute saranno caricate senza aggiungere la tua posizione.",
        )}
      </p>
      <button
        className={pulsante + " disabled:opacity-50"}
        disabled={!ordine || isUploading}
        onClick={invia}
      >
        {t("Carica foto")} ({restanti.length})
      </button>
    </>
  );
}
