// ============================================================================
// ProviderGuideAccordion — Email Dual-Provider FASE 10
// ============================================================================
// Guida passo-passo per inserire record DNS (TXT / CNAME / MX) sui 5 registrar
// italiani più diffusi. Mostrato sopra le righe da copiare in SettingsEmailDomain:
// si sceglie dove si è comprato il dominio e si vedono solo i suoi passi. L'ultimo
// («Controlla adesso») è uguale per tutti e lo dice la pagina.
//
// Dati e percorsi UI aggiornati ad aprile 2026 (Aruba, Register.it, OVH,
// GoDaddy, Cloudflare). Se il registrar non è in lista l'utente ha comunque
// tutti i valori da copiare.
// ============================================================================

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface ProviderGuide {
  id: string;
  name: string;
  /** Tempi medi di propagazione osservati (informativo). */
  avgPropagation: string;
  /** Gotchas specifici del provider. */
  gotchas: string[];
  /** URL documentazione ufficiale DNS del registrar. */
  docsUrl?: string;
  /** Istruzioni ordinate — 4-6 step pratici. */
  steps: string[];
}

// I due passi uguali per tutti.
const INCOLLA = "Scegli lo stesso tipo e incolla nome e valore delle righe qui sotto.";
const SALVA = "Salva e ripeti per le altre righe.";

const PROVIDERS: ProviderGuide[] = [
  {
    id: "aruba",
    name: "Aruba",
    avgPropagation: "30 min – 4h",
    docsUrl: "https://guide.hosting.aruba.it/dominio/dns/gestione-dns.aspx",
    gotchas: [
      "Il campo Nome non deve contenere il dominio principale (Aruba lo aggiunge in automatico). Es: scrivi 'mail' non 'mail.tuaazienda.it'.",
      "Per i record TXT Aruba richiede di avvolgere il valore tra virgolette.",
    ],
    steps: [
      "Accedi al pannello admin.aruba.it con le credenziali del dominio.",
      "Apri la sezione I tuoi domini, trova il dominio e clicca Gestisci.",
      "Clicca sul tab Zona DNS e poi sul pulsante + Nuovo Record.",
      INCOLLA,
      SALVA,
    ],
  },
  {
    id: "register_it",
    name: "Register.it",
    avgPropagation: "15 min – 2h",
    docsUrl: "https://we.register.it/ws/it/dns.html",
    gotchas: [
      "Per la riga facoltativa del conteggio metti un punto in fondo al valore: api.elasticemail.com.",
      "Dopo ogni salvataggio attendere almeno 15 min prima di verificare.",
    ],
    steps: [
      "Accedi a www.register.it e clicca Area Clienti.",
      "Dalla lista I tuoi domini seleziona il dominio interessato.",
      "Clicca sulla voce DNS nel menu laterale.",
      "Clicca Aggiungi record.",
      INCOLLA,
      SALVA,
    ],
  },
  {
    id: "ovh",
    name: "OVH",
    avgPropagation: "5 min – 1h",
    docsUrl: "https://help.ovhcloud.com/csm/it-dns-edit-zone",
    gotchas: [
      "Il pannello OVH mostra il dominio completo preselezionato: per il campo sotto-dominio scrivi solo la parte senza il dominio principale.",
    ],
    steps: [
      "Accedi a OVHcloud Manager → Web Cloud → Domini.",
      "Clicca sul dominio e apri il tab Zona DNS.",
      "Clicca Aggiungi una voce.",
      INCOLLA,
      SALVA,
    ],
  },
  {
    id: "godaddy",
    name: "GoDaddy",
    avgPropagation: "1 – 24h",
    docsUrl: "https://it.godaddy.com/help/add-a-dns-record-19239",
    gotchas: [
      "Nel campo Nome, per un record sul dominio principale, scrivi @ (non lasciare vuoto).",
    ],
    steps: [
      "Accedi a dcc.godaddy.com → I miei prodotti.",
      "Nella sezione Domini trova il dominio e clicca DNS.",
      "Clicca Aggiungi nuovo record.",
      INCOLLA,
      SALVA,
    ],
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    avgPropagation: "< 5 min",
    docsUrl: "https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/",
    gotchas: [
      "Cloudflare aggiunge automaticamente il dominio al campo Nome: inserisci solo il sottodominio.",
    ],
    steps: [
      "Accedi a dash.cloudflare.com e seleziona il dominio.",
      "Vai su DNS → Records e clicca + Add record.",
      INCOLLA,
      "IMPORTANTE: se appare l'icona nuvoletta arancione, clicca per renderla grigia (DNS only).",
      SALVA,
    ],
  },
];

/** Per chi ha il dominio altrove: la voce da cercare è la stessa ovunque. */
const ALTRO = "altro";

export function ProviderGuideAccordion() {
  const t = useT();
  const [scelto, setScelto] = useState<string | null>(null);
  const p = PROVIDERS.find((x) => x.id === scelto);
  const voci = [...PROVIDERS.map((x) => ({ id: x.id, nome: x.name })), { id: ALTRO, nome: t("Un altro") }];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Dove hai comprato il dominio?")}>
        <span className="text-sm max-sm:w-full">{t("Dove hai comprato il dominio?")}</span>
        {voci.map((v) => (
          <Button
            key={v.id}
            type="button"
            size="sm"
            variant={scelto === v.id ? "secondary" : "outline"}
            aria-expanded={scelto === v.id}
            aria-controls={scelto === v.id ? "guida-fornitore" : undefined}
            className="h-11 rounded-full px-3 text-[13px] font-normal sm:h-8"
            onClick={() => setScelto((prima) => (prima === v.id ? null : v.id))}
          >
            {v.nome}
          </Button>
        ))}
      </div>

      {scelto === ALTRO && (
        <p id="guida-fornitore" className="rounded-lg bg-muted/50 p-3 text-sm">
          {t("Entra nel sito dove hai comprato il dominio, cerca «Gestione DNS» o «Zona DNS» e aggiungi le righe qui sotto. Se non la trovi, chiedi a chi ti segue il sito.")}
        </p>
      )}

      {p && (
        <div id="guida-fornitore" className="grid gap-x-8 gap-y-3 rounded-lg bg-muted/50 p-3 text-sm lg:grid-cols-2">
          <div>
            <p className="font-medium">{t("Passi:")}</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              {p.steps.map((step) => <li key={step}>{t(step)}</li>)}
            </ol>
          </div>
          <div>
            <p className="font-medium">{t("Attenzione:")}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              {p.gotchas.map((g) => <li key={g}>{t(g)}</li>)}
            </ul>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-muted-foreground">{t("Tempo per attivarsi: {tempo}", { tempo: p.avgPropagation })}</span>
              {p.docsUrl && (
                <a href={p.docsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 text-primary underline underline-offset-2">
                  {t("Documentazione ufficiale {nome}", { nome: p.name })}
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </a>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
