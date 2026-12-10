// src/components/settings/AcquistiMaterialiConfig.tsx
// Impostazioni → Acquisti e materiali: se i materiali si comprano solo dopo la
// validazione del tecnico, e i dati che servono al fabbisogno (giorni di
// consegna, promemoria all'ufficio acquisti), e la soglia oltre cui la
// quadratura dello scadenzario con la banca diventa un avviso (30/11/2026).
import { useState, type KeyboardEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RigaImpostazione, RigaInterruttore, SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useAuth } from "@/contexts/AuthContext";
import {
  useFattureNelloScadenzario, useImpostazioniAcquisti, useQuantiValidatori,
  useSalvaFattureNelloScadenzario, useSalvaSoglieDiscordanze, useSalvaSoglieQuadratura, useSoglieDiscordanze, useSoglieQuadratura,
  type ImpostazioniAcquisti, type SoglieDiscordanze, type SoglieQuadratura,
} from "@/hooks/useImpostazioniAcquisti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function AcquistiMaterialiConfig({ puoModificare }: { puoModificare: boolean }) {
  const { impostazioni, isLoading, salva, salvaConferma } = useImpostazioniAcquisti();
  // Il modulo riparte dai valori salvati quando arrivano (o cambiano da un'altra scheda).
  const chiave = `${impostazioni.validazione_obbligatoria}-${impostazioni.giorni_consegna_predefiniti}-${impostazioni.promemoria_attivo}-${impostazioni.conferma_giorni_promemoria}-${impostazioni.conferma_tolleranza_mm}`;
  return <Modulo key={chiave} iniziali={impostazioni} isLoading={isLoading} salva={salva} salvaConferma={salvaConferma} puoModificare={puoModificare} />;
}

function Modulo({ iniziali, isLoading, salva, salvaConferma, puoModificare }: {
  iniziali: ImpostazioniAcquisti;
  isLoading: boolean;
  salva: ReturnType<typeof useImpostazioniAcquisti>["salva"];
  salvaConferma: ReturnType<typeof useImpostazioniAcquisti>["salvaConferma"];
  puoModificare: boolean;
}) {
  const tr = useT();
  const validatori = useQuantiValidatori();
  const [giorniConferma, setGiorniConferma] = useState(String(iniziali.conferma_giorni_promemoria ?? 3));
  const [tolleranza, setTolleranza] = useState(String(iniziali.conferma_tolleranza_mm ?? 5));
  const salvaControllo = () => {
    const g = Number(giorniConferma);
    const t = Number(tolleranza.replace(",", "."));
    if (!Number.isInteger(g) || g < 1 || g > 60 || !Number.isFinite(t) || t < 0 || t > 50) {
      setGiorniConferma(String(iniziali.conferma_giorni_promemoria ?? 3));
      setTolleranza(String(iniziali.conferma_tolleranza_mm ?? 5));
      return;
    }
    if (g !== iniziali.conferma_giorni_promemoria || t !== iniziali.conferma_tolleranza_mm) salvaConferma.mutate({ giorni: g, tolleranza: t });
  };
  const [bozza, setBozza] = useState<ImpostazioniAcquisti>(iniziali);
  const [giorni, setGiorni] = useState(String(iniziali.giorni_consegna_predefiniti));

  const bloccato = !puoModificare || isLoading || salva.isPending;
  const scrivi = (nuove: ImpostazioniAcquisti) => {
    setBozza(nuove);
    salva.mutate(nuove);
  };
  const salvaGiorni = () => {
    // Vuoto non vuol dire zero: si torna al valore salvato.
    const n = giorni.trim() === "" ? Number.NaN : Number(giorni);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      setGiorni(String(bozza.giorni_consegna_predefiniti));
      return;
    }
    if (n !== bozza.giorni_consegna_predefiniti) scrivi({ ...bozza, giorni_consegna_predefiniti: n });
  };

  return (
    <div className="space-y-4">
      <SezioneImpostazione
        id="validazione"
        titolo={tr("Validazione del tecnico")}
        descrizione={tr("La distinta dei materiali, calcolata dal computo, la controlla il tecnico prima che la veda l'ufficio acquisti.")}
      >
        <RigaInterruttore
          id="validazione-obbligatoria"
          titolo={tr("I materiali si comprano solo dopo la validazione del tecnico")}
          descrizione={bozza.validazione_obbligatoria
            ? tr("Acceso: nessun ordine né richiesta d'offerta per i materiali di una fase che il tecnico non ha validato, o che non è in una fase.")
            : tr("Spento: si ordina come sempre. Solo una fase mandata al tecnico resta ferma finché lui non la valida o la rimanda indietro.")}
          checked={bozza.validazione_obbligatoria}
          disabled={bloccato}
          onCheckedChange={(v) => scrivi({ ...bozza, validazione_obbligatoria: v })}
        >
          {bozza.validazione_obbligatoria && validatori.data === 0 && (
            <Alert className="mt-2">
              <AlertDescription className="text-xs">
                {tr("Nessun dipendente ha il permesso «Valida distinta»: per ora può validare solo l'amministratore. Lo assegni in Dipendenti → Permessi, altrimenti gli acquisti restano fermi ad aspettarlo.")}
              </AlertDescription>
            </Alert>
          )}
        </RigaInterruttore>
      </SezioneImpostazione>

      <SezioneImpostazione
        id="fabbisogno"
        titolo={tr("Fabbisogno e promemoria")}
        descrizione={tr("Entro quando ordinare: l'inizio della fase meno i giorni di consegna del fornitore.")}
      >
        <RigaImpostazione
          titolo={tr("Giorni di consegna predefiniti")}
          descrizione={tr("Quando il fornitore non ha i suoi giorni di consegna (si scrivono nella sua scheda).")}
          htmlFor="giorni-consegna"
          comando={
            <div className="flex items-center gap-1.5">
              <Input
                id="giorni-consegna"
                inputMode="numeric"
                className="h-8 w-16 text-right tabular-nums"
                value={giorni}
                disabled={bloccato}
                onChange={(e) => setGiorni(e.target.value)}
                onBlur={salvaGiorni}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                aria-describedby="giorni-consegna-descrizione"
              />
              <span className="text-xs text-muted-foreground">{tr("giorni")}</span>
            </div>
          }
        />
        <RigaInterruttore
          id="promemoria-acquisti"
          titolo={tr("Promemoria all'ufficio acquisti")}
          descrizione={tr("Ogni mattina una notifica con i materiali da ordinare in ritardo o entro 7 giorni. Arriva a chi ha il permesso «Acquisti» e agli amministratori.")}
          checked={bozza.promemoria_attivo}
          disabled={bloccato}
          onCheckedChange={(v) => scrivi({ ...bozza, promemoria_attivo: v })}
        />
      </SezioneImpostazione>

      <SezioneImpostazione
        id="controllo-conferma"
        titolo={tr("Conferma del fornitore")}
        descrizione={tr("Per i beni su misura: quanto può scostarsi una misura e quanto aspettare la conferma.")}
      >
        <RigaImpostazione
          titolo={tr("Tolleranza sulle misure")}
          descrizione={tr("Fino a questo scarto la differenza è gialla, oltre è un errore.")}
          htmlFor="conferma-tolleranza"
          comando={
            <div className="flex items-center gap-1.5">
              <Input id="conferma-tolleranza" inputMode="decimal" className="h-8 w-16 text-right tabular-nums" value={tolleranza} disabled={bloccato}
                onChange={(e) => setTolleranza(e.target.value)} onBlur={salvaControllo} />
              <span className="text-xs text-muted-foreground">{tr("mm")}</span>
            </div>
          }
        />
        <RigaImpostazione
          titolo={tr("Promemoria se la conferma non arriva")}
          descrizione={tr("Dopo quanti giorni dall'invio dell'ordine, se nessuna conferma è stata controllata.")}
          htmlFor="conferma-giorni"
          comando={
            <div className="flex items-center gap-1.5">
              <Input id="conferma-giorni" inputMode="numeric" className="h-8 w-16 text-right tabular-nums" value={giorniConferma} disabled={bloccato}
                onChange={(e) => setGiorniConferma(e.target.value)} onBlur={salvaControllo} />
              <span className="text-xs text-muted-foreground">{tr("giorni")}</span>
            </div>
          }
        />
      </SezioneImpostazione>

      <DiscordanzeBollaFatturaConfig puoModificare={puoModificare} />
      <QuadraturaScadenzarioConfig puoModificare={puoModificare} />
      <FattureNelloScadenzarioConfig puoModificare={puoModificare} />

      {!puoModificare && (
        <p className="text-xs text-muted-foreground">{tr("Le cambia l'amministratore o chi modifica la configurazione ordini.")}</p>
      )}
      {salva.isError && (
        <Button type="button" size="sm" variant="outline" onClick={() => salva.mutate(bozza)}>{tr("Riprova a salvare")}</Button>
      )}
    </div>
  );
}

/**
 * Quadratura dello scadenzario: quando la differenza con la banca diventa un
 * avviso, e se avvisare (30/11/2026).
 *
 * Il 31/08 la banca aveva ritirato 49.287,74 € di Ri.Ba. e nello scadenzario ne
 * risultavano 24.616: il titolare l'ha scoperto da solo a fine novembre. Ora il
 * controllo lo dice nel rapporto del mattino, ma a una soglia: uno scarto dello
 * 0,7% è arrotondamento, uno dell'8% è un problema. Le due soglie valgono
 * INSIEME sullo stesso addebito, e si possono lasciare vuote (vale quella di
 * piattaforma) o spegnere del tutto — una spia che suona sempre non la guarda
 * nessuno.
 */
function QuadraturaScadenzarioConfig({ puoModificare }: { puoModificare: boolean }) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const soglie = useSoglieQuadratura(effectiveCompany?.id);
  const salva = useSalvaSoglieQuadratura();
  const s = soglie.data;
  // I campi ripartono dai valori salvati quando arrivano: `key` sulla sezione.
  return <QuadraturaModulo
    key={`${s?.attiva}-${s?.sua_pct}-${s?.sua_euro}`}
    tr={tr} soglie={s} salva={salva}
    bloccato={!puoModificare || soglie.isLoading || salva.isPending}
  />;
}

function QuadraturaModulo({ tr, soglie, salva, bloccato }: {
  tr: (s: string) => string;
  soglie: SoglieQuadratura | undefined;
  salva: ReturnType<typeof useSalvaSoglieQuadratura>;
  bloccato: boolean;
}) {
  const attiva = soglie?.attiva ?? true;
  const [pct, setPct] = useState(soglie?.sua_pct == null ? "" : String(soglie.sua_pct));
  const [euroSoglia, setEuroSoglia] = useState(soglie?.sua_euro == null ? "" : String(soglie.sua_euro));

  // Un numero fuori scala non si salva: si torna al valore di prima. Vuoto NON
  // è zero, è «vale quella di piattaforma».
  const leggi = (testo: string, massimo: number): number | null | undefined => {
    if (testo.trim() === "") return null;
    const n = Number(testo.replace(",", "."));
    return Number.isFinite(n) && n >= 0 && n <= massimo ? n : undefined;
  };
  const scrivi = (nuove: { attiva: boolean; pct: string; euro: string }) => {
    const p = leggi(nuove.pct, 100);
    const e = leggi(nuove.euro, 1_000_000);
    if (p === undefined || e === undefined) {
      setPct(soglie?.sua_pct == null ? "" : String(soglie.sua_pct));
      setEuroSoglia(soglie?.sua_euro == null ? "" : String(soglie.sua_euro));
      return;
    }
    if (nuove.attiva === attiva && p === (soglie?.sua_pct ?? null) && e === (soglie?.sua_euro ?? null)) return;
    salva.mutate({ attiva: nuove.attiva, pct: p, euro: e });
  };

  return (
    <SezioneImpostazione
      id="quadratura-scadenzario"
      titolo={tr("Quadratura dello scadenzario")}
      descrizione={tr("Ogni giorno le Ri.Ba. e i RID che risultano nello scadenzario si confrontano con quello che la banca ha davvero addebitato. Quando non torna, l'avviso arriva nel rapporto del mattino con la cifra.")}
    >
      <RigaInterruttore
        id="quadratura-avvisi"
        titolo={tr("Avvisami quando lo scadenzario non torna con la banca")}
        descrizione={attiva
          ? tr("Acceso: un avviso quando un addebito nuovo non quadra, e un promemoria al giorno finché resta così. Il confronto nella pagina dello scadenzario c'è comunque.")
          : tr("Spento: nessun avviso. Il confronto resta nella pagina dello scadenzario, ma bisogna andarlo a guardare — è così che una differenza di 24.671 € è passata inosservata per tre mesi.")}
        checked={attiva}
        disabled={bloccato}
        onCheckedChange={(v) => scrivi({ attiva: v, pct, euro: euroSoglia })}
      />
      {attiva && (<>
        <RigaImpostazione
          titolo={tr("Scarto minimo in percentuale")}
          descrizione={tr("Sotto questa quota è arrotondamento. Vuoto: vale quella di piattaforma.")}
          htmlFor="quadratura-pct"
          comando={
            <div className="flex items-center gap-1.5">
              <Input id="quadratura-pct" inputMode="decimal" className="h-8 w-16 text-right tabular-nums"
                placeholder={String(soglie?.scarto_pct ?? 1)} value={pct} disabled={bloccato}
                onChange={(e) => setPct(e.target.value)}
                onBlur={() => scrivi({ attiva, pct, euro: euroSoglia })}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
          }
        />
        <RigaImpostazione
          titolo={tr("Scarto minimo in euro")}
          descrizione={tr("Le due soglie valgono insieme: si avvisa solo se lo stesso addebito supera tutte e due. Vuoto: vale quella di piattaforma.")}
          htmlFor="quadratura-euro"
          comando={
            <div className="flex items-center gap-1.5">
              <Input id="quadratura-euro" inputMode="decimal" className="h-8 w-20 text-right tabular-nums"
                placeholder={String(soglie?.scarto_euro ?? 500)} value={euroSoglia} disabled={bloccato}
                onChange={(e) => setEuroSoglia(e.target.value)}
                onBlur={() => scrivi({ attiva, pct, euro: euroSoglia })}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
              <span className="text-xs text-muted-foreground">€</span>
            </div>
          }
        />
      </>)}
    </SezioneImpostazione>
  );
}

/**
 * Le fatture ricevute non ancora registrate a costo entrano nello scadenzario?
 * (30/11/2026.) Nasce spento, e il testo dice a cosa serve accenderlo: su chi
 * non registra i costi l'archivio importato diventerebbe debito aperto.
 */
function FattureNelloScadenzarioConfig({ puoModificare }: { puoModificare: boolean }) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const stato = useFattureNelloScadenzario(effectiveCompany?.id);
  const salva = useSalvaFattureNelloScadenzario();
  const attivo = stato.data === true;
  const bloccato = !puoModificare || salva.isPending || stato.isLoading;

  return (
    <SezioneImpostazione
      id="fatture-nello-scadenzario"
      titolo={tr("Fatture ricevute non ancora registrate")}
      descrizione={tr("Una fattura arrivata ma non ancora registrata a costo può entrare nello scadenzario da sé, con la sua scadenza o senza, così non si dimentica.")}
    >
      <RigaInterruttore
        id="fatture-scadenzario"
        titolo={tr("Fanno parte dello scadenzario")}
        descrizione={attivo
          ? tr("Acceso: ogni fattura ricevuta senza costo è una riga dello scadenzario — con la data vuota se non ne ha una, da correggere dalla fattura. Va acceso se il ciclo acquisti passa da qui.")
          : tr("Spento: solo i costi registrati e le loro rate. Tenerlo spento se le fatture arrivano da un archivio o da un altro programma: «non registrata» non vuol dire «non pagata», e si leggerebbe un debito che non esiste.")}
        checked={attivo}
        disabled={bloccato}
        onCheckedChange={(v) => salva.mutate(v)}
      />
    </SezioneImpostazione>
  );
}

/**
 * Bolla e fattura che non tornano (L5, 07/12/2026): le soglie di `ddt_discordanze` e
 * `ddt_arrivate_non_fatturate`. Stesso schema della quadratura: vuoto = vale quella di
 * piattaforma (2% / 5 € / 60 giorni), e una differenza si segnala solo se supera TUTTE e
 * due le soglie, così un centesimo su un prezzo da 0,30 € o 4 € su 20.000 restano zitti.
 */
function DiscordanzeBollaFatturaConfig({ puoModificare }: { puoModificare: boolean }) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const soglie = useSoglieDiscordanze(effectiveCompany?.id);
  const salva = useSalvaSoglieDiscordanze();
  const s = soglie.data;
  return <DiscordanzeModulo
    key={`${s?.sua_pct}-${s?.sua_euro}-${s?.sue_giorni}`}
    tr={tr} soglie={s} salva={salva}
    bloccato={!puoModificare || soglie.isLoading || salva.isPending}
  />;
}

function DiscordanzeModulo({ tr, soglie, salva, bloccato }: {
  tr: (s: string) => string;
  soglie: SoglieDiscordanze | undefined;
  salva: ReturnType<typeof useSalvaSoglieDiscordanze>;
  bloccato: boolean;
}) {
  const testo = (n: number | null | undefined) => (n == null ? "" : String(n));
  const [pct, setPct] = useState(testo(soglie?.sua_pct));
  const [euro, setEuro] = useState(testo(soglie?.sua_euro));
  const [giorni, setGiorni] = useState(testo(soglie?.sue_giorni));

  // Vuoto NON è zero: è «vale quella di piattaforma». Fuori scala: si torna a prima.
  const leggi = (t: string, minimo: number, massimo: number, intero = false): number | null | undefined => {
    if (t.trim() === "") return null;
    const n = Number(t.replace(",", "."));
    if (!Number.isFinite(n) || n < minimo || n > massimo || (intero && !Number.isInteger(n))) return undefined;
    return n;
  };
  const scrivi = () => {
    const p = leggi(pct, 0, 100);
    const e = leggi(euro, 0, 1_000_000);
    const g = leggi(giorni, 1, 730, true);
    if (p === undefined || e === undefined || g === undefined) {
      setPct(testo(soglie?.sua_pct));
      setEuro(testo(soglie?.sua_euro));
      setGiorni(testo(soglie?.sue_giorni));
      return;
    }
    if (p === (soglie?.sua_pct ?? null) && e === (soglie?.sua_euro ?? null) && g === (soglie?.sue_giorni ?? null)) return;
    salva.mutate({ pct: p, euro: e, giorni: g });
  };
  const invio = (ev: KeyboardEvent<HTMLInputElement>) => { if (ev.key === "Enter") ev.currentTarget.blur(); };

  return (
    <SezioneImpostazione
      id="bolla-fattura"
      titolo={tr("Bolla e fattura che non tornano")}
      descrizione={tr("Ogni fattura collegata a una bolla si confronta riga per riga: quantità consegnata contro fatturata, prezzo della fattura contro quello dell'ordine o della bolla. Le differenze si vedono nell'elenco delle bolle e nel rapporto del mattino.")}
    >
      <RigaImpostazione
        titolo={tr("Scarto minimo in percentuale")}
        descrizione={tr("Sotto questa quota una differenza è arrotondamento. Vuoto: vale quella di piattaforma.")}
        htmlFor="discordanze-pct"
        comando={
          <div className="flex items-center gap-1.5">
            <Input id="discordanze-pct" inputMode="decimal" className="h-8 w-16 text-right tabular-nums"
              placeholder={String(soglie?.scarto_pct ?? 2)} value={pct} disabled={bloccato}
              onChange={(e) => setPct(e.target.value)} onBlur={scrivi} onKeyDown={invio} />
            <span className="text-xs text-muted-foreground">%</span>
          </div>
        }
      />
      <RigaImpostazione
        titolo={tr("Scarto minimo in euro")}
        descrizione={tr("Le due soglie valgono insieme: una riga si segnala solo se le supera tutte e due. Vuoto: vale quella di piattaforma.")}
        htmlFor="discordanze-euro"
        comando={
          <div className="flex items-center gap-1.5">
            <Input id="discordanze-euro" inputMode="decimal" className="h-8 w-20 text-right tabular-nums"
              placeholder={String(soglie?.scarto_euro ?? 5)} value={euro} disabled={bloccato}
              onChange={(e) => setEuro(e.target.value)} onBlur={scrivi} onKeyDown={invio} />
            <span className="text-xs text-muted-foreground">€</span>
          </div>
        }
      />
      <RigaImpostazione
        titolo={tr("Bolla senza fattura da segnalare dopo")}
        descrizione={tr("Merce arrivata e nessuna fattura collegata: dopo questi giorni la bolla finisce fra le «mai fatturate». Vuoto: vale quella di piattaforma.")}
        htmlFor="discordanze-giorni"
        comando={
          <div className="flex items-center gap-1.5">
            <Input id="discordanze-giorni" inputMode="numeric" className="h-8 w-16 text-right tabular-nums"
              placeholder={String(soglie?.attesa_giorni ?? 60)} value={giorni} disabled={bloccato}
              onChange={(e) => setGiorni(e.target.value)} onBlur={scrivi} onKeyDown={invio} />
            <span className="text-xs text-muted-foreground">{tr("giorni")}</span>
          </div>
        }
      />
    </SezioneImpostazione>
  );
}
