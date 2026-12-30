import { useIsMobile } from "@/hooks/use-mobile";
import { ElencoTelefono, RigaElenco, StatoRiga, note, type TonoStato } from "@/components/shared/ElencoTelefono";
import "./TabellaDocumentiCantiere.css";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ArrowUpRight, Download, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  linkGiornale,
  nomeCantiereGiornale,
  type DocumentoCantiere,
} from "@/lib/orders/documentiCantiere";
import {
  clienteCommessa,
  codiceAccanto,
  commessaInColonna,
  nomeCantiere,
  oreDi,
  personeDi,
  statoDi,
  type RapportinoRiga,
} from "@/lib/orders/rapportiniMese";
import { statoGiornale } from "@/lib/campo/statoGiornale";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { EtichettaRitardo } from "@/components/orders/EtichettaRitardo";
import { ritardoInserimento } from "@/lib/orders/centroArretrati";
import { IconaStato } from "@/components/orders/IconaStato";
import { ColonneInBarra } from "@/components/orders/BarraElenco";

const STATI: Record<string, { label: string; classe: string }> = {
  inviato: {
    label: "Da approvare",
    classe: "border-amber-300 bg-amber-50 text-amber-700",
  },
  ricontrollo: {
    label: "Da ricontrollare",
    classe: "border-orange-300 bg-orange-50 text-orange-800",
  },
  approvato: {
    label: "Approvato",
    classe: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  rifiutato: {
    label: "Rifiutato",
    classe: "border-red-200 bg-red-50 text-red-700",
  },
  bozza: {
    label: "Bozza",
    classe: "border-slate-200 bg-slate-50 text-slate-600",
  },
  firmata: {
    label: "Firmata",
    classe: "border-blue-200 bg-blue-50 text-blue-700",
  },
};

const TONO: Record<string, TonoStato> = { inviato: "arancio", ricontrollo: "arancio", approvato: "verde", rifiutato: "rosso", bozza: "grigio", firmata: "blu" };

const chiaveStato = (d: DocumentoCantiere) =>
  d.tipo === "giornale" ? statoGiornale(d.riga) : d.riga.da_ricontrollare ? "ricontrollo" : statoDi(d.riga);
const statoDocumento = (d: DocumentoCantiere) => STATI[chiaveStato(d)];
const cantiereDi = (d: DocumentoCantiere) =>
  [d.tipo === "giornale" ? nomeCantiereGiornale(d.riga) : nomeCantiere(d.riga), codiceAccanto(d.riga.order)]
    .filter(Boolean)
    .join(" · ");
/** Solo i rapportini dicono quando sono stati inseriti. */
const ritardoDi = (d: DocumentoCantiere) => (d.tipo === "rapportino" ? ritardoInserimento(d.data, (d.riga as { created_at?: string | null }).created_at) : null);
const descrizioneDi = (d: DocumentoCantiere) =>
  (d.tipo === "giornale" ? d.riga.lavorazioni_eseguite : d.riga.descrizione_lavori)?.trim() ?? "";
const fotoDi = (d: DocumentoCantiere) =>
  (d.tipo === "giornale" ? d.riga.giornale_foto?.length : d.riga.foto_urls?.length) ?? 0;

export function TabellaDocumentiCantiere({
  righe,
  onApri,
  onPdf,
  pdfInCorso,
  giornoLungo,
  selezione,
  azioniRiga,
  postoColonne,
}: {
  /** Il posto del pulsante «Colonne» nella barra della pagina; senza, resta sopra la tabella. */
  postoColonne?: HTMLElement | null;
  righe: DocumentoCantiere[];
  onApri: (id: string) => void;
  onPdf: (r: RapportinoRiga) => void;
  pdfInCorso: string | null;
  giornoLungo: (giorno: string) => string;
  /** Approvazione a lotti: le caselle compaiono solo sulle righe che si possono scegliere. */
  selezione?: {
    scelti: ReadonlySet<string>;
    selezionabile: (r: RapportinoRiga) => boolean;
    onAlterna: (id: string) => void;
    /** La casella in testa sceglie le righe della pagina che si ha davanti, mai quelle che non si vedono. */
    onPagina: (ids: string[]) => void;
    quanti: number;
  };
  /** Azioni secondarie sulla riga (es. «Elimina»), accanto al PDF. */
  azioniRiga?: (r: RapportinoRiga) => ReactNode;
}) {
  const t = useT();
  /* La colonna «Tipo» distingue rapportino e pagina di giornale. Dove arrivano solo rapportini
     — l'elenco di Commesse → Rapportini, dal 30/11/2026 — direbbe sempre la stessa parola:
     si toglie, invece di sprecare larghezza in una tabella già fitta. */
  const telefono = useIsMobile();
  const conTipo = righe.some((d) => d.tipo === "giornale");
  const [pagina, setPagina] = useState(0);
  const pagine = Math.max(1, Math.ceil(righe.length / 50));
  const attuale = Math.min(pagina, pagine - 1);
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026, «continua con le altre
  // tabelle»). Si ordina tutto l'elenco, poi si sfoglia a pagine di 50.
  const tab = useTabellaAScelta<DocumentoCantiere>("documenti_cantiere", [
    { chiave: "data", titolo: t("Data"), prima: true, valore: (d) => d.data, classe: "w-[6.5rem] px-3 py-2 font-medium" },
    { chiave: "stato", titolo: t("Stato"), valore: (d) => t(statoDocumento(d).label), classe: "w-[9.5rem] px-3 py-2 font-medium" },
    ...(conTipo ? [{ chiave: "tipo", titolo: t("Tipo"), valore: (d: DocumentoCantiere) => d.tipo, classe: "w-32 px-3 py-2 font-medium" }] : []),
    { chiave: "cantiere", titolo: t("Cantiere"), valore: (d) => commessaInColonna(d.riga.order), classe: "w-40 px-3 py-2 font-medium" },
    { chiave: "cliente", titolo: t("Cliente"), valore: (d) => clienteCommessa(d.riga.order) || null, classe: "w-48 px-3 py-2 font-medium" },
    { chiave: "descrizione_commessa", titolo: t("Descrizione commessa"), spenta: true, valore: (d) => d.riga.order?.description?.trim() || null, classe: "w-44 px-3 py-2 font-medium" },
    { chiave: "indirizzo", titolo: t("Indirizzo"), spenta: true, valore: (d) => (d.riga.order as RapportinoRiga["order"])?.work_address?.trim() || null, classe: "w-40 px-3 py-2 font-medium" },
    { chiave: "lavori", titolo: t("Lavori eseguiti"), valore: (d) => descrizioneDi(d), classe: "px-3 py-2 font-medium" },
    { chiave: "persone", titolo: t("Persone / presenze"), valore: (d) => (d.tipo === "giornale" ? d.riga.personale_presente ?? null : personeDi(d.riga).length), classe: "w-60 px-3 py-2 font-medium" },
    { chiave: "ore", titolo: t("Ore"), destra: true, valore: (d) => (d.tipo === "giornale" ? null : oreDi(d.riga)), classe: "w-16 px-3 py-2 font-medium" },
    { chiave: "foto", titolo: t("Foto"), destra: true, valore: (d) => fotoDi(d) || null, classe: "w-14 px-3 py-2 font-medium" },
    { chiave: "azioni", titolo: t("Azioni"), ultima: true, classe: cn(azioniRiga ? "w-[7.25rem]" : "w-20", "px-3 py-2 font-medium") },
  ]);
  const ordinate = tab.ordina(righe);
  const inPagina = ordinate.slice(attuale * 50, (attuale + 1) * 50);
  const idPagina = selezione ? inPagina.flatMap((d) => (d.tipo === "rapportino" && selezione.selezionabile(d.riga) ? [d.riga.id] : [])) : [];
  const sceltiPagina = idPagina.filter((id) => selezione!.scelti.has(id)).length;
  const statoPagina = idPagina.length > 0 && sceltiPagina === idPagina.length ? true : sceltiPagina > 0 ? "indeterminate" as const : false;
  const etichettaTutti = pagine > 1 ? t("Seleziona i rapportini da approvare di questa pagina") : t("Seleziona tutti i rapportini da approvare");
  const vistaTelefono = () => (
    <>
      {selezione && selezione.quanti > 0 && (
        <label className="flex min-h-10 items-center gap-3 border-b px-3 text-xs text-muted-foreground">
          <Checkbox aria-label={etichettaTutti} disabled={idPagina.length === 0} checked={statoPagina} onCheckedChange={() => selezione.onPagina(idPagina)} />
          {etichettaTutti}
        </label>
      )}
      <ElencoTelefono etichetta={t("Elenco rapportini")}>
        {inPagina.map((d) => {
          const giornale = d.tipo === "giornale";
          const stato = chiaveStato(d);
          const presenti = giornale
            ? d.riga.personale_presente != null && t("{n} presenze", { n: d.riga.personale_presente })
            : personeDi(d.riga).map((p) => p.nome).join(", ");
          const scelta = selezione && !giornale && selezione.selezionabile(d.riga);
          const foto = fotoDi(d);
          return (
            <RigaElenco
              key={d.chiave}
              segno={scelta && (
                <Checkbox aria-label={t("Seleziona il rapportino: {cantiere}, {data}", { cantiere: cantiereDi(d), data: d.data })}
                  checked={selezione.scelti.has(d.riga.id)} onCheckedChange={() => selezione.onAlterna(d.riga.id)} />
              )}
              scelta={!!scelta && selezione.scelti.has(d.riga.id)}
              titolo={commessaInColonna(d.riga.order) || (giornale ? nomeCantiereGiornale(d.riga) : nomeCantiere(d.riga))}
              nota={note(format(parseISO(d.data), "dd/MM/yyyy"), giornale && t("Giornale lavori"), clienteCommessa(d.riga.order))}
              altraNota={<>{!!ritardoDi(d) && <span className="mr-1.5"><EtichettaRitardo giorni={ritardoDi(d)!} /></span>}{note(presenti, descrizioneDi(d) || t("Nessuna descrizione"), foto > 0 && t("{n} foto", { n: foto }))}</>}
              valore={giornale ? null : `${oreDi(d.riga).toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`}
              stato={<StatoRiga tono={TONO[stato]}>{t(STATI[stato].label)}</StatoRiga>}
              etichetta={t(giornale ? "Apri giornale lavori: {cantiere}, {data}" : "Apri rapportino: {cantiere}, {data}", { cantiere: cantiereDi(d), data: d.data })}
              {...(giornale ? { href: linkGiornale(d.riga) } : { onApri: () => onApri(d.riga.id) })}
            />
          );
        })}
      </ElencoTelefono>
    </>
  );
  return (
    <>
      {telefono ? vistaTelefono() : <>
      <ColonneInBarra conEtichetta colonne={tab.scelta} posto={postoColonne} />
      <div className="documenti-cantiere overflow-x-auto">
        <table
          aria-label={t("Elenco rapportini")}
          className="w-full table-fixed border-collapse text-sm"
          // «Lavori eseguiti» prende lo spazio che resta: ogni colonna accesa allarga la tabella, o sparirebbe.
          // Una riga sola per rapportino (24/12/2026): se lo schermo è stretto la tabella scorre, non va a capo.
          style={{ "--colonne-accese": `${(tab.vede("descrizione_commessa") ? 180 : 0) + (tab.vede("indirizzo") ? 160 : 0) + (conTipo ? 90 : 0)}px` } as CSSProperties}
        >
          <thead className="border-b bg-slate-50 text-xs text-slate-500">
            <tr>
              {selezione && (
                <th scope="col" data-colonna="scelta" className="w-10 px-3 py-2">
                  <Checkbox
                    aria-label={etichettaTutti}
                    disabled={idPagina.length === 0}
                    checked={statoPagina}
                    onCheckedChange={() => selezione.onPagina(idPagina)}
                  />
                </th>
              )}
              {tab.teste("truncate px-3 py-2 font-medium")}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {inPagina.map((d) => {
              const r = d.riga;
              const nome =
                d.tipo === "giornale"
                  ? nomeCantiereGiornale(d.riga)
                  : nomeCantiere(d.riga);
              const cantiere = cantiereDi(d);
              const commessa = d.riga.order as RapportinoRiga["order"];
              const interoCantiere = [...new Set([commessaInColonna(commessa), clienteCommessa(commessa), commessa?.description?.trim()])].filter(Boolean).join(" · ");
              const vistaCantiere = <span className="block truncate">{commessaInColonna(commessa)}</span>;
              const testoBreve = (voce: string, testo: string | null | undefined) => (
                <td data-voce={voce} className={cn("px-3 text-slate-600", !testo && "vuota")} title={testo || undefined}>
                  <span className="testo-documento block truncate">{testo || "—"}</span>
                </td>
              );
              const descrizione = descrizioneDi(d) || t("Nessuna descrizione");
              const persone =
                d.tipo === "giornale"
                  ? d.riga.personale_presente == null
                    ? "—"
                    : t("{n} presenze", { n: d.riga.personale_presente })
                  : personeDi(d.riga)
                      .map((p) => p.nome)
                      .join(", ");
              const stato = statoDocumento(d);
              const etichetta = t(d.tipo === "giornale" ? "Apri giornale lavori: {cantiere}, {data}" : "Apri rapportino: {cantiere}, {data}", { cantiere, data: d.data });
              return (
                <tr
                  key={d.chiave}
                  className="h-11 whitespace-nowrap hover:bg-slate-50"
                  onClick={
                    d.tipo === "rapportino"
                      ? () => onApri(d.riga.id)
                      : undefined
                  }
                >
                  {selezione && (
                    <td className="px-3" onClick={(e) => e.stopPropagation()}>
                      {d.tipo === "rapportino" && selezione.selezionabile(d.riga) && (
                        <Checkbox
                          aria-label={t("Seleziona il rapportino: {cantiere}, {data}", { cantiere, data: d.data })}
                          checked={selezione.scelti.has(d.riga.id)}
                          onCheckedChange={() => selezione.onAlterna(d.riga.id)}
                        />
                      )}
                    </td>
                  )}
                  {tab.celle({
                    data: (
                      <td className="truncate px-3" title={giornoLungo(d.data)}>
                        {format(parseISO(d.data), "dd/MM/yyyy")}
                      </td>
                    ),
                    stato: (
                      <td className="px-3">
                        <Badge
                          variant="outline"
                          className={`whitespace-nowrap py-0 text-[11px] font-medium ${stato.classe}`}
                        >
                          <IconaStato stato={chiaveStato(d)} />{t(stato.label)}
                        </Badge>
                      </td>
                    ),
                    tipo: (
                      <td
                        className="truncate px-3 text-xs"
                        title={d.tipo === "giornale" ? t("Giornale lavori") : t("Rapportino")}
                      >
                        {d.tipo === "giornale" ? t("Giornale lavori") : t("Rapportino")}
                      </td>
                    ),
                    cantiere: (
                      <td data-voce="cantiere" className="min-w-0 px-3">
                        {d.tipo === "giornale" ? (
                          <Link
                            className="block py-2 font-medium text-slate-900 hover:underline"
                            title={interoCantiere}
                            aria-label={etichetta}
                            to={linkGiornale(d.riga)}
                          >
                            {vistaCantiere}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="block w-full py-2 text-left font-medium text-slate-900 hover:underline"
                            title={interoCantiere}
                            aria-label={etichetta}
                            onClick={(e) => {
                              e.stopPropagation();
                              onApri(d.riga.id);
                            }}
                          >
                            {vistaCantiere}
                          </button>
                        )}
                      </td>
                    ),
                    cliente: testoBreve("cliente", clienteCommessa(commessa)),
                    descrizione_commessa: testoBreve("descrizione_commessa", commessa?.description?.trim()),
                    indirizzo: testoBreve("indirizzo", commessa?.work_address?.trim()),
                    lavori: (
                      <td data-voce="lavori" className="px-3 text-slate-700">
                        <span className="testo-documento block truncate" title={descrizione}>{!!ritardoDi(d) && <span className="mr-1.5"><EtichettaRitardo giorni={ritardoDi(d)!} /></span>}{descrizione}</span>
                      </td>
                    ),
                    persone: (
                      <td data-voce="persone" className="px-3 text-xs text-slate-600" title={persone}>
                        <span className="testo-documento block truncate">{persone}</span>
                      </td>
                    ),
                    ore: (
                      <td
                        className="px-3 text-right tabular-nums"
                        title={
                          d.tipo === "giornale"
                            ? t("Ore conteggiate nei rapportini, senza duplicarle nel giornale")
                            : undefined
                        }
                      >
                        {d.tipo === "giornale"
                          ? "—"
                          : `${oreDi(d.riga).toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`}
                      </td>
                    ),
                    foto: <td className="px-3 text-right tabular-nums"><span className="etichetta-foto">{t("Foto")} </span>{fotoDi(d) || "—"}</td>,
                    azioni: (
                      <td data-voce="azioni" className="px-1" onClick={azioniRiga ? (e) => e.stopPropagation() : undefined}>
                        {d.tipo === "giornale" ? (
                          <Button
                            asChild
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9"
                          >
                            <Link
                              to={linkGiornale(d.riga)}
                              aria-label={t("Apri il giornale: {nome}, {data}", { nome, data: giornoLungo(d.data) })}
                              title={t("Apri il giornale")}
                            >
                              <ArrowUpRight className="h-4 w-4" />
                            </Link>
                          </Button>
                        ) : (
                          <div className="flex items-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9"
                            disabled={pdfInCorso === r.id}
                            aria-label={t("Scarica il PDF: {nome}, {data}", { nome, data: giornoLungo(d.data) })}
                            title={t("Scarica PDF")}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (d.tipo === "rapportino") onPdf(d.riga);
                            }}
                          >
                            {pdfInCorso === r.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                          </Button>
                          {azioniRiga?.(d.riga)}
                          </div>
                        )}
                      </td>
                    ),
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-slate-500">
        <span>
          {t("{da}–{a} di {totale} documenti", { da: attuale * 50 + 1, a: Math.min((attuale + 1) * 50, righe.length), totale: righe.length })}
        </span>
        {pagine > 1 && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={attuale === 0}
              onClick={() => setPagina(attuale - 1)}
            >
              {t("Precedenti")}
            </Button>
            <span>
              {t("Pagina {n} di {totale}", { n: attuale + 1, totale: pagine })}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={attuale + 1 === pagine}
              onClick={() => setPagina(attuale + 1)}
            >
              {t("Successivi")}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
