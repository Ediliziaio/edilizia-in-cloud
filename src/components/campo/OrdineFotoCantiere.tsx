/**
 * Foto di cantiere della commessa, lato ufficio.
 *
 * Le foto scattate dal campo arrivano qui con data, ora e coordinate impresse
 * sull'immagine: è la differenza fra "il cliente contesta" e "ecco la foto
 * delle 14:32 con il GPS del cantiere".
 */
import { useState } from "react";
import { Camera, Plus, X } from "lucide-react";
import { RiquadroCommessa } from "@/components/orders/TabellaCommessa";
import { Button } from "@/components/ui/button";
import { useFotoCantiere } from "@/hooks/useFotoCantiere";
import { FotoGrid } from "@/components/foto-cantiere/FotoGrid";
import { FotoUploader } from "@/components/foto-cantiere/FotoUploader";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OrdineFotoCantiere({ orderId }: { orderId: string }) {
  const t = useT();
  const { foto, isLoading, upload, isUploading, elimina, getSignedUrl } = useFotoCantiere(orderId);
  // Il modulo di caricamento serve di rado: stava sempre aperto sotto la galleria
  // e occupava più spazio delle foto stesse. Si apre dal pulsante.
  const [caricaAperto, setCaricaAperto] = useState(false);

  return (
    <RiquadroCommessa
      icona={<Camera />}
      titolo={t("Foto cantiere")}
      conteggio={foto.length}
      azioni={
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={caricaAperto}
          aria-controls="foto-cantiere-carica"
          onClick={() => setCaricaAperto((aperto) => !aperto)}
        >
          {caricaAperto ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {caricaAperto ? t("Chiudi") : t("Aggiungi foto")}
        </Button>
      }
    >
      <div className="space-y-3">
        {caricaAperto && (
          <div id="foto-cantiere-carica">
            <FotoUploader
              onUpload={async (params) => {
                const esito = await upload({ files: params.files, descrizione: params.descrizione });
                if (esito.mancanti.length === 0) setCaricaAperto(false);
                return esito;
              }}
              isUploading={isUploading}
            />
          </div>
        )}
        <FotoGrid foto={foto} isLoading={isLoading} onElimina={elimina} getSignedUrl={getSignedUrl} />
      </div>
    </RiquadroCommessa>
  );
}
