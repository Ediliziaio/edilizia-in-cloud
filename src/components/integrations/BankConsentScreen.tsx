import * as Dialog from "@radix-ui/react-alert-dialog";
import { ExternalLink, Landmark, ShieldCheck } from "lucide-react";
import "./bankConsent.css";

type Props = {
  bank?: string;
  busy: boolean;
  retry?: boolean;
  onClose: () => void;
  onContinue: () => void;
};

export function BankConsentScreen({bank,busy,retry,onClose,onContinue}:Props) {
  return <Dialog.Root open onOpenChange={open=>{if(!open && !busy) onClose();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="bank-consent-shade"/>
      <Dialog.Content className="bank-consent-screen">
        <header><Landmark size={21}/> Edilizia in Cloud <span>TESORERIA</span></header>
        <Dialog.Title>{bank ? "Rinnova consenso · "+bank : "Collega conto"}</Dialog.Title>
        <Dialog.Description asChild>
          <div>
            <p>Il collegamento bancario è fornito da <strong>Distyra</strong>. Autorizzando l’accesso, condividi saldi e movimenti con Edilizia in Cloud tramite Distyra, che può rielaborare e categorizzare i movimenti.</p>
            <a href="https://www.distyra.eu/privacy-policy" target="_blank" rel="noopener noreferrer">Informativa privacy di Distyra <ExternalLink size={14}/></a>
            <div className="bank-consent-security"><ShieldCheck size={20}/><div><strong>Solo lettura</strong><br/>Non autorizzi pagamenti. Inserisci le tue credenziali solo sul sito o nell’app della banca.</div></div>
            {(!bank || /banco\s*bpm/i.test(bank)) && <p><strong>Banco BPM · YouApp</strong><br/>Lascia aperta la scheda del browser e apri YouApp manualmente. Verifica la richiesta di collegamento. Per lo storico oltre 90 giorni può arrivare una seconda richiesta. Conferma solo le richieste che riconosci, poi torna alla stessa scheda e attendi l’esito.</p>}
            {retry && <p role="status">C’è già un tentativo in attesa. Se hai concluso l’accesso, torna indietro e scegli «Verifica collegamento» prima di riprovare.</p>}
            {bank && <p>Su Distyra scegli la stessa banca se richiesto e conferma gli stessi conti. Il rinnovo può comportare un costo.</p>}
            <p>Completa la procedura nel browser. Se la finestra si chiude, riapri Edilizia in Cloud per verificare l’esito.</p>
          </div>
        </Dialog.Description>
        <footer>
          <Dialog.Cancel disabled={busy}>Annulla</Dialog.Cancel>
          <button type="button" disabled={busy} onClick={onContinue}>{busy ? "Apertura…" : "Continua"} <ExternalLink size={15}/></button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
