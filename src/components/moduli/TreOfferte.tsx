import { useEffect, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Switch } from "@/components/ui/switch";
import {
  leggiTreOfferte,
  salvaTreOfferte,
  MODELLO_AGGIORNATO,
  type SettoreOfferte,
} from "@/lib/moduli-vendita/archivioModelli";

function usePreferenza(companyId: string, settore: SettoreOfferte) {
  const chiave = companyId + ":" + settore;
  const [stato, setStato] = useState<{
    chiave: string;
    attivo: boolean;
    errore?: boolean;
  }>();
  const [giro, aggiorna] = useState(0);
  useEffect(() => {
    if (!companyId) return;
    let vivo = true;
    let versione = 0;
    function leggi() {
      const id = ++versione;
      leggiTreOfferte(companyId, settore)
        .then((attivo) => {
          if (vivo && id === versione) setStato({ chiave, attivo });
        })
        .catch(() => {
          if (vivo && id === versione)
            setStato({ chiave, attivo: false, errore: true });
        });
    }
    function notifica(e: Event) {
      if ((e as CustomEvent).detail?.companyId === companyId) leggi();
    }
    leggi();
    window.addEventListener(MODELLO_AGGIORNATO, notifica);
    window.addEventListener("focus", leggi);
    return () => {
      vivo = false;
      window.removeEventListener(MODELLO_AGGIORNATO, notifica);
      window.removeEventListener("focus", leggi);
    };
  }, [companyId, settore, chiave, giro]);
  return {
    dati: stato?.chiave === chiave ? stato : undefined,
    riprova: () => aggiorna((i) => i + 1),
  };
}
export function SeTreOfferte({
  companyId,
  settore,
  children,
}: {
  companyId: string;
  settore: SettoreOfferte;
  children: React.ReactNode;
}) {
  const { dati } = usePreferenza(companyId, settore);
  return dati?.attivo ? children : null;
}
export function PreferenzaOfferte({
  companyId,
  settore,
  canEdit,
}: {
  companyId: string;
  settore: SettoreOfferte;
  canEdit: boolean;
}) {
  const t = useT();
  const { dati, riprova } = usePreferenza(companyId, settore);
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState(false);
  const nome = settore === "sr" ? t("Serramenti") : t("Fotovoltaico");
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-sm">
      <span>
        <b>
          {nome} · {t("Tre offerte")}
        </b>
        <span className="block text-xs text-muted-foreground">
          {dati?.attivo
            ? t(
                "Puoi confrontare fino a tre importi. La singola offerta resta disponibile.",
              )
            : t(
                "Offerta singola. Attiva il confronto solo se proponi alternative.",
              )}
        </span>
      </span>
      {dati?.errore ? (
        <button type="button" className="underline" onClick={riprova}>
          {t("Lettura non riuscita. Riprova")}
        </button>
      ) : (
        <Switch
          aria-label={nome + " · " + t("Tre offerte")}
          disabled={!canEdit || busy || !dati}
          checked={dati?.attivo === true}
          onCheckedChange={async (v) => {
            if (!canEdit || busy || !dati) return;
            setBusy(true);
            setErrore(false);
            try {
              await salvaTreOfferte(companyId, settore, v);
            } catch {
              setErrore(true);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {errore && (
        <span role="alert" className="text-destructive">
          {t("Modifica non salvata. Riprova.")}
        </span>
      )}
    </div>
  );
}
