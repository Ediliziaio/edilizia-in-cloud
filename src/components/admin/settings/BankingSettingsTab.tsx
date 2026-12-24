import CompanyTesoreriaCard from "./banking/CompanyTesoreriaCard";

/**
 * Scheda «Collegamento» di Banking (admin): come si collegano i conti (Salt Edge) e per quali aziende
 * la Tesoreria è davvero accesa (sola lettura, si cambia da Funzionalità).
 *
 * Il collegamento Salt Edge AIS beta è configurato nei segreti del backend, non da questa schermata.
 */
export default function BankingSettingsTab() {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        I conti correnti si collegano con <strong>Salt Edge</strong> (Open Banking PSD2, beta). Le credenziali stanno nei
        segreti del progetto, non da qui. Le aziende collegano i loro conti da <em>Impostazioni → Integrazioni</em>, se hanno
        la Tesoreria accesa.
      </p>

      <CompanyTesoreriaCard />
    </div>
  );
}
