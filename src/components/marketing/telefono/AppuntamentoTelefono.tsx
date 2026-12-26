/**
 * L'appuntamento sul telefono: aperto, dice chi, quando e dove, con i tasti per chiamare, andarci, spostarlo o annullarlo;
 * nuovo, chiede una cosa per volta. I dati e i salvataggi sono quelli di MarketingAppointmentDialog, che resta per i dettagli.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Ban, CalendarClock, Check, ExternalLink, MapPin, Pencil, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StrisciaGiorni } from "@/components/programmazione/telefono/GiornataTelefono";
import { PULSANTE_FONDO, RIGA, RIGA_SCELTA, Schermata, TITOLETTO } from "@/components/programmazione/telefono/Schermata";
import { TastiPersona, TastoAzione } from "@/components/shared/ContattoTelefono";
import { mezzore, orePrese } from "@/lib/crm/telefono";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const lungo = (g: string) => new Date(`${g}T12:00:00Z`).toLocaleDateString(intlCampo(), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export interface Quando {
  giorno: string;
  oggi: string;
  inizio: string;
  fine: string;
  /** Gli altri impegni di quel giorno, per dire quali ore sono già prese. */
  impegni: { inizio: string | null; fine: string | null }[];
  onGiorno: (g: string) => void;
  onInizio: (o: string) => void;
  onDurata: (minuti: number) => void;
  durata: number;
}

/** Il giorno in fila, le mezz'ore da toccare, quanto dura. */
function ScegliQuando({ giorno, oggi, inizio, fine, impegni, onGiorno, onInizio, onDurata, durata }: Quando) {
  const t = useT();
  const prese = orePrese(impegni);
  const durate = [30, 60, 90, 120];
  if (durata > 0 && !durate.includes(durata)) durate.push(durata);
  const nomeDurata = (m: number) => m < 60 ? t("{n} min", { n: m }) : m % 60 ? t("{ore} h e {n} min", { ore: Math.floor(m / 60), n: m % 60 }) : m === 60 ? t("1 ora") : t("{n} ore", { n: m / 60 });
  return <>
    <StrisciaGiorni giorno={giorno} oggi={oggi} onGiorno={onGiorno} />
    <h2 className="mt-4 text-lg font-bold first-letter:uppercase">{lungo(giorno)}</h2>
    <h3 className={TITOLETTO}>{t("A che ora")}</h3>
    <div className="grid grid-cols-4 gap-2">{mezzore(inizio).map((o) => { const presa = prese.has(o) && o !== inizio; return (
      <button key={o} type="button" aria-pressed={o === inizio} aria-label={presa ? t("{ora}, già occupata", { ora: o }) : o} onClick={() => onInizio(o)}
        className={cn("h-12 rounded-xl border bg-card text-base font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", presa && "border-dashed text-muted-foreground line-through", o === inizio && "border-primary bg-primary text-primary-foreground")}>{o}</button>); })}</div>
    <label className="mt-3 flex items-center justify-between gap-3 text-[15px]"><span>{t("Un'altra ora")}</span>
      <Input type="time" step={300} value={inizio} onChange={(e) => { if (e.target.value) onInizio(e.target.value); }} className="h-12 w-32 text-base" /></label>
    <h3 className={TITOLETTO}>{t("Quanto dura")}</h3>
    <div className="flex flex-wrap gap-2">{durate.map((m) => <button key={m} type="button" aria-pressed={m === durata} onClick={() => onDurata(m)} className={cn("h-11 rounded-full border bg-card px-4 text-[15px]", m === durata && "border-primary bg-primary/5 font-semibold")}>{nomeDurata(m)}</button>)}</div>
    <p className="mt-3 text-[13px] tabular-nums text-muted-foreground">{t("Dalle {inizio} alle {fine}", { inizio, fine })}</p>
  </>;
}

export function DettaglioAppuntamentoTelefono({ titolo, chi, telefono, dove, naviga, stato, annullato, venditore, nota, quando, giornoSalvato, inizioSalvato, fineSalvata, avviso, errore, modificabile, inCorso, schedaContatto, onSposta, onAnnullaSpostamento, onAnnulla, onModifica, onChiudi }: {
  titolo: string;
  chi: string;
  telefono: string | null;
  dove: string;
  naviga: string | null;
  stato: string;
  annullato: boolean;
  venditore: string;
  nota: string;
  /** Il giorno e l'ora che si stanno scegliendo. */
  quando: Quando;
  giornoSalvato: string;
  inizioSalvato: string;
  fineSalvata: string;
  avviso: ReactNode;
  errore: string;
  modificabile: boolean;
  inCorso: boolean;
  schedaContatto: string | null;
  onSposta: () => void;
  onAnnullaSpostamento: () => void;
  onAnnulla: () => void;
  onModifica: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const [sposta, setSposta] = useState(false);
  if (sposta) {
    const uguale = quando.giorno === giornoSalvato && quando.inizio === inizioSalvato && quando.fine === fineSalvata;
    return <Schermata titolo={t("Quando lo sposti?")} onIndietro={() => { onAnnullaSpostamento(); setSposta(false); }}
      fondo={<>{avviso && <div className="mb-2">{avviso}</div>}{errore && <p role="alert" className="mb-2 text-[13px] text-destructive">{errore}</p>}
        <Button type="button" className={PULSANTE_FONDO} disabled={uguale || inCorso || !!errore} onClick={onSposta}>{inCorso ? t("Salvataggio...") : t("Sposta alle {ora}", { ora: quando.inizio })}</Button></>}>
      <ScegliQuando {...quando} />
    </Schermata>;
  }
  return <Schermata titolo={t("Appuntamento")} onIndietro={onChiudi}>
    <p className="text-[15px] font-semibold text-primary first-letter:uppercase">{giornoSalvato && lungo(giornoSalvato)}{inizioSalvato && ` · ${inizioSalvato}${fineSalvata ? `–${fineSalvata}` : ""}`}</p>
    <h2 className={cn("mt-1 text-xl font-bold leading-snug", annullato && "line-through")}>{titolo}</h2>
    {chi && <p className="mt-1 text-base">{chi}</p>}
    {dove && <p className="mt-1 flex items-start gap-1.5 text-[15px] text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{dove}</p>}
    <div className="mt-4 grid grid-cols-2 gap-2">
      <TastiPersona telefono={telefono} naviga={naviga} />
      {modificabile && !annullato && <TastoAzione icona={CalendarClock} disabled={inCorso} onClick={() => setSposta(true)}>{t("Sposta")}</TastoAzione>}
      <TastoAzione icona={Pencil} onClick={onModifica}>{modificabile ? t("Esito e dettagli") : t("Dettagli e note")}</TastoAzione>
      {schedaContatto && <Button variant="outline" className="h-12 justify-start gap-2.5 px-3 text-[15px] font-medium" asChild><Link to={schedaContatto} onClick={onChiudi}><ExternalLink className="size-4 shrink-0" aria-hidden="true" />{t("Apri contatto")}</Link></Button>}
      {modificabile && !annullato && <TastoAzione icona={Ban} rosso className="col-span-2" disabled={inCorso} onClick={onAnnulla}>{t("Annulla appuntamento")}</TastoAzione>}
    </div>
    <dl className="mt-5 space-y-2 text-[15px]">
      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("Stato")}</dt><dd className="text-right font-medium">{stato}</dd></div>
      {venditore && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("Chi ci va")}</dt><dd className="text-right font-medium">{venditore}</dd></div>}
    </dl>
    {nota && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-muted p-3 text-[15px]">{nota}</p>}
  </Schermata>;
}

export interface PersonaTrovata { id: string; nome: string; nota: string }

export function FissaAppuntamentoTelefono({ persona, contattoScelto, cerca, onCerca, trovati, cercando, erroreRicerca, onRiprova, onScegli, onCambiaPersona, quando, titolo, onTitolo, calendari, calendario, onCalendario, via, conVia, onConVia, avviso, errore, inCorso, onSalva, onTutto, onTempoBloccato, onChiudi }: {
  persona: string;
  contattoScelto: boolean;
  cerca: string;
  onCerca: (s: string) => void;
  trovati: PersonaTrovata[];
  cercando: boolean;
  erroreRicerca: boolean;
  onRiprova: () => void;
  onScegli: (id: string, nome: string) => void;
  onCambiaPersona: () => void;
  quando: Quando;
  titolo: string;
  onTitolo: (s: string) => void;
  calendari: { id: string; name: string }[];
  calendario: string;
  onCalendario: (id: string) => void;
  /** L'indirizzo che il cliente ha già in anagrafica. */
  via: string;
  conVia: boolean;
  onConVia: (si: boolean) => void;
  avviso: ReactNode;
  errore: string;
  inCorso: boolean;
  onSalva: () => void;
  onTutto: () => void;
  onTempoBloccato: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const [passo, setPasso] = useState<1 | 2 | 3>(contattoScelto ? 2 : 1);
  if (passo === 1 || !contattoScelto) return <Schermata titolo={t("Con chi?")} passo={1} di={3} onIndietro={onChiudi}>
    <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input type="search" value={cerca} onChange={(e) => onCerca(e.target.value)} aria-label={t("Cerca contatti")} placeholder={t("Nome, telefono o città")} className="h-12 pl-9 text-base" /></div>
    {!cerca && trovati.length > 0 && <h2 className={TITOLETTO}>{t("Gli ultimi")}</h2>}
    {erroreRicerca ? <div role="alert" className="mt-4 text-center text-[15px]"><p>{t("Non riesco a leggere i contatti.")}</p><Button type="button" variant="outline" className="mt-3 h-11 max-md:h-11 px-5" onClick={onRiprova}>{t("Riprova")}</Button></div>
      : cercando && !trovati.length ? <p role="status" className="mt-6 text-center text-[15px] text-muted-foreground">{t("Cerco...")}</p>
        : !trovati.length ? <p className="mt-6 text-center text-[15px] text-muted-foreground">{t("Nessun contatto trovato.")}</p>
          : <ul className={cn("space-y-2", cerca && "mt-3")}>{trovati.map((p) => <li key={p.id}><button type="button" className={RIGA} onClick={() => { onScegli(p.id, p.nome); setPasso(2); }}>
            <span className="min-w-0 flex-1"><span className="block truncate text-base font-semibold">{p.nome}</span>{p.nota && <span className="block truncate text-[13px] text-muted-foreground">{p.nota}</span>}</span></button></li>)}</ul>}
    <Button type="button" variant="ghost" className="mt-4 h-12 w-full text-[15px]" onClick={onTempoBloccato}><Ban className="mr-2 size-4" aria-hidden="true" />{t("Blocca tempo")}</Button>
  </Schermata>;
  if (passo === 2) return <Schermata titolo={t("Quando?")} passo={2} di={3} onIndietro={() => { onCambiaPersona(); setPasso(1); }} onChiudi={onChiudi}
    fondo={<>{avviso && <div className="mb-2">{avviso}</div>}{errore && <p role="alert" className="mb-2 text-[13px] text-destructive">{errore}</p>}<Button type="button" className={PULSANTE_FONDO} disabled={!!errore} onClick={() => setPasso(3)}>{t("Avanti")}</Button></>}>
    <p className="mb-3 truncate text-[15px] text-muted-foreground">{persona}</p>
    <ScegliQuando {...quando} />
  </Schermata>;
  return <Schermata titolo={t("Va bene così?")} passo={3} di={3} onIndietro={() => setPasso(2)} onChiudi={onChiudi}
    fondo={<>{avviso && <div className="mb-2">{avviso}</div>}{!calendario && <p role="status" className="mb-2 text-[13px] text-muted-foreground">{t("Scegli il calendario")}</p>}
      <Button type="button" className={PULSANTE_FONDO} disabled={inCorso || !calendario || !titolo.trim()} onClick={onSalva}>{inCorso ? t("Salvataggio...") : t("Fissa l'appuntamento")}</Button></>}>
    <p className="text-xl font-bold">{persona}</p>
    <p className="mt-1 text-base first-letter:uppercase">{lungo(quando.giorno)} · {quando.inizio}–{quando.fine}</p>
    <h2 className={TITOLETTO}><label htmlFor="appuntamento-telefono-titolo">{t("Cosa si fa")}</label></h2>
    <Input id="appuntamento-telefono-titolo" value={titolo} onChange={(e) => onTitolo(e.target.value)} className="h-12 text-base" />
    {via && <><h2 className={TITOLETTO}>{t("Dove")}</h2>
      <button type="button" aria-pressed={conVia} onClick={() => onConVia(!conVia)} className={cn(RIGA, conVia && RIGA_SCELTA)}>
        <span className="min-w-0 flex-1"><span className="block text-base font-semibold">{t("Dal cliente")}</span><span className="block text-[13px] text-muted-foreground">{via}</span></span>
        {conVia && <Check className="size-5 shrink-0 text-primary" aria-hidden="true" />}</button></>}
    {calendari.length > 1 && <><h2 className={TITOLETTO}>{t("Su quale calendario")}</h2>
      <div className="flex flex-wrap gap-2">{calendari.map((c) => <button key={c.id} type="button" aria-pressed={c.id === calendario} onClick={() => onCalendario(c.id)} className={cn("min-h-11 rounded-full border bg-card px-4 py-1 text-left text-[15px]", c.id === calendario && "border-primary bg-primary/5 font-semibold")}>{c.name}</button>)}</div></>}
    <Button type="button" variant="outline" className="mt-5 h-12 w-full text-[15px]" onClick={onTutto}>{t("Aggiungi altri dettagli")}</Button>
  </Schermata>;
}
