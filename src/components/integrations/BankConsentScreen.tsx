import * as Dialog from "@radix-ui/react-alert-dialog";
import { ExternalLink, Landmark, ShieldCheck } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./bankConsent.css";

type Props = {
  bank?: string;
  retryBank?: string;
  busy: boolean;
  retry?: boolean;
  onClose: () => void;
  onContinue: () => void;
};

export function BankConsentScreen({bank,busy,retry,retryBank,onClose,onContinue}:Props) {
  const t = useT();
  return <Dialog.Root open onOpenChange={open=>{if(!open && !busy) onClose();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="bank-consent-shade"/>
      <Dialog.Content className="bank-consent-screen">
        <header><Landmark size={21}/> Edilizia in Cloud <span className="uppercase">{t("Tesoreria")}</span></header>
        <Dialog.Title>{bank ? `${t("Rinnova consenso")} · ${bank}` : t("Collega conto")}</Dialog.Title>
        <Dialog.Description asChild>
          <div>
            <p>{t("Il collegamento bancario è fornito da Distyra. Autorizzando l’accesso, condividi saldi e movimenti con Edilizia in Cloud tramite Distyra, che può rielaborare e categorizzare i movimenti.")}</p>
            <a href="https://www.distyra.eu/privacy-policy" target="_blank" rel="noopener noreferrer">{t("Informativa privacy di Distyra")} <ExternalLink size={14}/></a>
            <div className="bank-consent-security"><ShieldCheck size={20}/><div><strong>{t("Solo lettura")}</strong><br/>{t("Non autorizzi pagamenti. Inserisci le tue credenziali solo sul sito o nell’app della banca.")}</div></div>
            <ol className="bank-consent-steps">
              <li><strong>{t("Scegli la banca")}</strong>{t("Su Distyra seleziona la tua banca e segui le istruzioni per scegliere i conti. Lascia aperta la pagina.")}</li>
              <li><strong>{t("Conferma con la tua banca")}</strong>{t("Segui il metodo indicato dalla banca. Se aspetti una notifica che non arriva, apri l’app ufficiale sul telefono associato e cerca le richieste in attesa. Approva solo l’accesso che hai appena richiesto.")}</li>
              <li><strong>{t("Torna alla pagina di collegamento")}</strong>{t("Attendi la conferma. Se la banca chiede un secondo consenso, controlla cosa riguarda prima di accettare.")}</li>
            </ol>
            {/banco\s*bpm/i.test(bank || retryBank || "") && <p><strong>Banco BPM · YouApp</strong><br/>{t("YouApp è l’app di Banco BPM sul telefono. Aprila per controllare la richiesta, poi torna alla pagina aperta nel browser.")}</p>}
            {retry && <p role="status">{t("C’è già un tentativo in attesa. Se hai concluso l’accesso, torna indietro e scegli «Verifica collegamento» prima di riprovare.")}</p>}
            {bank && <p>{t("Su Distyra scegli la stessa banca se richiesto e conferma gli stessi conti. Il rinnovo può comportare un costo.")}</p>}
            {!retry && <p>{t("Pagina chiusa? Torna qui e scegli «Verifica collegamento» sul tentativo in attesa.")}</p>}
          </div>
        </Dialog.Description>
        <footer>
          <Dialog.Cancel disabled={busy}>{t("Annulla")}</Dialog.Cancel>
          <button type="button" disabled={busy} onClick={onContinue}>{busy ? t("Apertura…") : t("Continua")} <ExternalLink size={15}/></button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
