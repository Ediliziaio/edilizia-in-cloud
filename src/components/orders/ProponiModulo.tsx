/**
 * La proposta al momento giusto: una riga sobria nella scheda Rapportini della commessa, dove l'ufficio
 * i rapportini li legge davvero. Non è un giro di presentazione: dice cosa si potrebbe chiedere in più e
 * porta al modello del settore già dichiarato in anagrafica.
 *
 * Perché qui: all'08/12/2026 solo 10 aziende su 58 hanno almeno un rapportino, e 3 un modulo. Chi non è
 * mai passato dalle Impostazioni → Rapportini non sa che la personalizzazione esiste; questa scheda sì,
 * la apre. La proposta compare solo se: l'azienda non ha ancora un modulo, ha già almeno un rapportino,
 * chi guarda può cambiare le impostazioni, e nessuno ha già detto no (lo decide il server,
 * `modulo_cantiere_proposta`).
 *
 * «No grazie» è definitivo: si riaccende solo dalle impostazioni.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Lightbulb, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useProposta, useRifiutaProposta } from "@/hooks/useLibreriaModuli";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const PAGINA = "/azienda/impostazioni/rapportini-cantiere";

export function ProponiModulo() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { data: proposta } = useProposta(companyId);
  const rifiuta = useRifiutaProposta(companyId);
  const [chiusa, setChiusa] = useState(false);

  if (!proposta?.proponi || chiusa) return null;
  const primo = proposta.modelli?.[0];
  if (!primo) return null;

  const diciNo = async () => {
    setChiusa(true);
    try { await rifiuta.mutateAsync(true); } catch (e) { setChiusa(false); toast.error(messaggioErrore(e)); }
  };

  return (
    <aside aria-label={t("Modulo di cantiere")} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2">
      <Lightbulb className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-48 flex-1">
        <p className="text-sm font-medium">
          {t("Le tue squadre registrano i lavori: vuoi chiedere anche i dati del tuo mestiere?")}
        </p>
        <p className="text-xs text-muted-foreground">
          {primo.descrizione
            ? t("Parti dal modello «{nome}»: {descrizione}", { nome: primo.nome, descrizione: primo.descrizione })
            : t("Parti dal modello «{nome}» e adattalo: nulla cambia finché non salvi.", { nome: primo.nome })}
        </p>
      </div>
      <div className="flex items-center gap-1.5 max-md:w-full max-md:flex-wrap">
        <Button asChild size="sm" variant="outline" className="h-8 text-xs max-md:h-auto max-md:min-h-8 max-md:max-w-full max-md:whitespace-normal max-md:py-1.5">
          <Link to={`${PAGINA}?modello=${encodeURIComponent(primo.codice)}#campi-propri`}>
            {t("Guarda il modello {nome}", { nome: primo.nome })}
          </Link>
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={() => void diciNo()} disabled={rifiuta.isPending}>
          <X className="mr-1 h-3.5 w-3.5" />{t("No grazie")}
        </Button>
      </div>
    </aside>
  );
}
