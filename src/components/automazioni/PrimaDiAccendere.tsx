/**
 * «Prima di accendere»: la frase, chi riceve cosa e con che testo, cosa c'è da sapere (25/12/2026).
 * Si apre da ogni punto che accende un'automazione: elenco, modelli pronti, editor. Non legge clienti e non invia
 * niente: mostra quello che è scritto nei passi, coi dati da riempire fra parentesi quadre.
 */
import type { ReactNode } from "react";
import { AlertTriangle, Bell, Globe, Loader2, Mail, MessageSquare, Phone, Power, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { FraseAutomazione, Messaggio } from "@/lib/automations/fraseAutomazione";
import { FraseARighe } from "./FraseAutomazione";

const CANALI: Record<Messaggio["canale"], { nome: string; icona: typeof Mail }> = {
  email: { nome: "Email", icona: Mail },
  whatsapp: { nome: "WhatsApp", icona: MessageSquare },
  sms: { nome: "SMS", icona: Smartphone },
  chiamata: { nome: "Telefonata dell'agente vocale", icona: Phone },
  avviso: { nome: "Avviso nel gestionale", icona: Bell },
  esterno: { nome: "Programma esterno", icona: Globe },
};

export function ElencoMessaggi({ messaggi }: { messaggi: Messaggio[] }) {
  const t = useT();
  if (!messaggi.length) return <p className="text-sm text-muted-foreground">{t("Non manda messaggi a nessuno: lavora solo dentro il gestionale.")}</p>;
  return (
    <ul className="divide-y">
      {messaggi.map((m) => {
        const { nome, icona: Icona } = CANALI[m.canale];
        return (
          <li key={m.chiave} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
            <Icona aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1 text-sm">
              <p><span className="font-medium">{t(nome)}</span> · {m.a}{m.dopo && <span className="text-muted-foreground"> · {t("dopo {tempo}", { tempo: m.dopo })}</span>}</p>
              {m.oggetto && <p className="mt-1 break-words font-medium">{m.oggetto}</p>}
              {m.testo
                ? <p className="mt-0.5 whitespace-pre-line break-words text-muted-foreground">{m.testo}</p>
                : !m.oggetto && <p className="mt-0.5 text-orange-700 dark:text-orange-300">{t("Testo da scrivere")}</p>}
              {m.soloConConsenso && <p className="mt-1 text-xs text-muted-foreground">{t("Solo a chi ha dato il consenso")}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function PrimaDiAccendere({ modificaAttiva, aperta, onChiudi, nome, frase, caricamento, errore, mancano = [], controlli, inCorso, onAccendi, onModifica, onProva, etichettaModifica }: {
  aperta: boolean;
  onChiudi: () => void;
  nome: string;
  frase: FraseAutomazione | null;
  caricamento?: boolean;
  /** La lettura dei passi non è riuscita: non si accende alla cieca. */
  errore?: string | null;
  /** Cosa manca: finché c'è qualcosa non si accende, si completa. */
  mancano?: string[];
  /** Per l'editor: righe in più in fondo. */
  controlli?: ReactNode;
  inCorso?: boolean;
  modificaAttiva?: boolean;
  onAccendi: () => void;
  onModifica?: () => void;
  onProva?: () => void;
  etichettaModifica?: string;
}) {
  const t = useT();
  const bloccata = mancano.length > 0 || !!errore || caricamento || !frase;
  return (
    <Dialog open={aperta} onOpenChange={(o) => { if (!o && !inCorso) onChiudi(); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{mancano.length ? t("Manca ancora qualcosa") : modificaAttiva ? t("Prima di pubblicare le modifiche") : t("Prima di accendere")}</DialogTitle>
          <DialogDescription className="break-words">{nome}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
          {errore ? <p role="alert" className="text-sm text-destructive">{errore}</p>
            : caricamento || !frase ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("Leggo i passi…")}</p>
            : <>
              <FraseARighe frase={frase} />
              {mancano.length > 0 && (
                <ul className="space-y-1 text-sm text-orange-700 dark:text-orange-300">
                  {mancano.map((m) => <li key={m} className="flex gap-2"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><span className="min-w-0 break-words">{m}</span></li>)}
                </ul>
              )}
              <section className="border-t pt-3">
                <h3 className="mb-2 text-sm font-semibold">{t("Chi riceve cosa")}</h3>
                <ElencoMessaggi messaggi={frase.messaggi} />
                {frase.messaggi.some((m) => /\[/.test(`${m.oggetto ?? ""}${m.testo ?? ""}`)) && <p className="mt-2 text-xs text-muted-foreground">{t("Fra parentesi quadre i dati che si riempiono da soli a ogni invio.")}</p>}
              </section>
              {frase.attenzioni.length > 0 && (
                <ul className="space-y-1 border-t pt-3 text-sm text-orange-700 dark:text-orange-300">
                  {frase.attenzioni.map((a) => <li key={a} className="flex gap-2"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{a}</li>)}
                </ul>
              )}
              {controlli}
              {!mancano.length && <p className="text-xs text-muted-foreground">{modificaAttiva ? t("I nuovi ingressi useranno la bozza. Se ci sono esecuzioni in corso, la pubblicazione verrà bloccata.") : t("Lavora sui casi veri da quando la accendi. Puoi spegnerla e correggerla quando vuoi.")}</p>}
            </>}
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="ghost" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
          {onProva && !bloccata && <Button variant="outline" onClick={onProva} disabled={inCorso}>{t("Prova su un contatto")}</Button>}
          {onModifica && <Button variant={mancano.length ? "default" : "outline"} onClick={onModifica} disabled={inCorso}>{etichettaModifica ?? (mancano.length ? t("Apri e completa") : t("Modifica"))}</Button>}
          {!mancano.length && <Button onClick={onAccendi} disabled={bloccata || inCorso}>{inCorso ? <Loader2 className="animate-spin" /> : <Power />}{modificaAttiva ? t("Pubblica modifiche") : t("Accendi")}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
