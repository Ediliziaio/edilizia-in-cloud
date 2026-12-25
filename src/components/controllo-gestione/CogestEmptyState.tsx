/**
 * CogestEmptyState — MP-DIR-001 Fase 2.1
 *
 * Mostrato dentro la Dashboard del Controllo di Gestione quando la company
 * ha la feature `controllo_gestione_v1` attiva ma NON ha ancora dati
 * (0 movimenti, 0 budget). Sostituisce i KPI vuoti con una landing che
 * spiega il valore del modulo e offre CTA chiare.
 *
 * Differente da `AddonNotActivePlaceholder` (mostrato quando la feature è OFF):
 * questo invece appare quando la feature è ATTIVA ma il modulo è vuoto.
 *
 * Demo data: già seedato via migration `cg_seed_demo_*` per le aziende create
 * via flow demo. Per aziende reali con 0 dati la CTA principale è
 * "Configurazione" dove si imposta classificazione + scenari.
 */
import { Link } from "react-router-dom";
import {
  TrendingUp, Target, Banknote, ArrowRight,
} from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button, Card, CardContent } from "@/components/controllo-gestione/ui/stile";

interface ValueCardProps {
  icon: typeof TrendingUp;
  title: string;
  desc: string;
}

function ValueCard({ icon: Icon, title, desc }: ValueCardProps) {
  return (
    <Card className="h-full">
      <CardContent className="p-4 pt-4">
        <div className={"mb-2 text-muted-foreground"}>
          <Icon className="h-5 w-5" />
        </div>
        <h3 className="mb-1 text-sm font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground leading-snug">{desc}</p>
      </CardContent>
    </Card>
  );
}

export function CogestEmptyState() {
  const t = useT();
  return (
    <div className="max-w-4xl mx-auto py-8 space-y-8">
      {/* Hero */}
      <div className="text-center space-y-3">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          {t("Smetti di guardare il bilancio una volta all'anno.")}
        </h1>
        <p className="text-base text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          {t("Il Controllo di Gestione ti dice ogni mese quanto stai facendo, su quali cantieri stai perdendo, dove tagliare costi e quanto cash avrai fra 90 giorni.")}
        </p>
      </div>

      {/* 3 value cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <ValueCard
          icon={TrendingUp}
          title={t("Margine cantiere")}
          desc={t("Vedi cantiere per cantiere quanto stai guadagnando davvero, costi inclusi. Smetti di scoprirlo a fine anno.")}
        />
        <ValueCard
          icon={Target}
          title={t("Budget vs Actual")}
          desc={t("Imposta il budget annuale e ricevi alert mensili sugli scostamenti. Sai subito dove correggere.")}
        />
        <ValueCard
          icon={Banknote}
          title={t("Cash flow 90gg")}
          desc={t("Forecast dei prossimi 90 giorni basato su scadenze attive, passive e payback medio. Niente sorprese.")}
        />
      </div>

      {/* CTA */}
      <div className="space-y-3 text-center">
        <Button asChild size="lg" className="gap-2">
          <Link to="/azienda/controllo-gestione/configurazione">
            {t("Inizia dalla classificazione voci")}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <p className="text-xs text-muted-foreground">
          {t("Configura piano dei conti, aliquote IRES/IRAP e note → poi i tab Bilancio, Budget e Marginalità si popolano automaticamente.")}
        </p>
      </div>

      {/* Footer info */}
      <Card className="bg-muted/40">
        <CardContent className="p-4 pt-4 text-sm text-muted-foreground space-y-2">
          <p>
            <strong className="text-foreground">{t("Da dove arrivano i dati?")}</strong> {t("Il modulo riclassifica automaticamente i movimenti di prima nota, le fatture attive/passive, i finanziamenti e gli ordini. Non serve inserire nulla a mano se hai già usato Tesoreria e Fatturazione.")}
          </p>
          <p>
            <strong className="text-foreground">{t("Quando attivarlo?")}</strong> {t("Quando inizi a fare bilancio mensile (non solo annuale), quando vuoi capire quali cantieri sono realmente profittevoli, o quando devi presentare un pacchetto banca aggiornato.")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
