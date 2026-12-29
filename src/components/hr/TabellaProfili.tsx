/**
 * L'elenco del personale a tabella (18/12/2026, richiesta di Florin: «come le colonne degli
 * ordini di acquisto»): una riga per persona, ordinamento dalla testa e colonne a scelta.
 * Di serie una riga sola per persona: chi è, mansione, squadra, se oggi c'è, scadenze, dati che mancano.
 * Le altre si accendono da «Colonne», e se non ci
 * stanno si scorre a destra col nome fermo.
 * Sul telefono resta l'elenco compatto di TabProfili.
 */
import type { ReactNode } from "react";
import { gestiRiga, LinkApribile } from "@/lib/nuovaScheda";
import { AlertTriangle, KeyRound } from "lucide-react";
import { AvatarPersona } from "@/components/hr/AvatarPersona";
import { statoBreve, type PersonaOggi } from "@/lib/personale/attesiOggi";
import { Badge } from "@/components/ui/badge";
import { OperationalTable } from "@/components/orders/OperationalTable";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { StatoAppOperaio, type AccessoOperaio } from "@/components/manodopera/AccessoAppOperaio";
import { StatoWhatsApp } from "@/components/hr/WhatsAppPersonaleElenco";
import type { PersonaWhatsApp } from "@/components/hr/LinkWhatsAppPersonale";
import { accessoPiattaforma, ETICHETTA_ACCESSO, type StatoAccesso, type UtenteDiAzienda } from "@/lib/hr/accessoPiattaforma";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DATI_CONSIGLIATI, datiMancanti } from "@/lib/personale/datiMancanti";
import { cn } from "@/lib/utils";
import type { HrProfilo } from "@/types/hr";

/** Verde entra, arancio c'è qualcosa da sistemare. */
const TONO_ACCESSO: Record<StatoAccesso, string> = {
  entra: "bg-emerald-100 text-emerald-700 border-emerald-200",
  da_collegare: "bg-orange-100 text-orange-700 border-orange-200",
  revocato: "bg-orange-100 text-orange-700 border-orange-200",
  nessuno: "bg-slate-100 text-slate-600 border-slate-200",
};

export interface DatiTabellaProfili {
  /** I dati che l'azienda vuole in ogni scheda. */
  richiesti?: readonly string[];
  scadenze?: Map<string, { scaduti: number; inScadenza: number }>;
  /** Chi ha il contratto che finisce entro il preavviso dell'azienda. */
  contratti?: ReadonlySet<string>;
  squadre?: Map<string, { nome: string; colore: string | null }[]>;
  oggi?: Map<string, PersonaOggi>;
  utenti: UtenteDiAzienda[] | null | undefined;
  app?: Record<string, AccessoOperaio>;
  /** undefined = chi guarda non può vedere i costi: la colonna non c'è. */
  costi?: { perPersona?: Map<string, number | null>; mancanti?: Set<string>; puoScrivere: boolean };
  /** undefined = riservata agli amministratori: la colonna non c'è. */
  whatsapp?: { perPersona?: Map<string, PersonaWhatsApp>; completo?: boolean; inCarico: boolean };
}

const giorno = (data: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};
const nomeDi = (p: HrProfilo) => `${p.nome ?? ""} ${p.cognome ?? ""}`.trim();

/** Colonne, ordinamento e scelta: sta fuori dalla tabella perché il pulsante «Colonne» è nella barra. */
export function useColonneProfili(dati: DatiTabellaProfili, tutti: HrProfilo[]) {
  const t = useT();
  const perId = new Map(tutti.map((p) => [p.id, p]));
  const responsabile = (p: HrProfilo) => {
    const r = p.responsabile_id ? perId.get(p.responsabile_id) : undefined;
    return r ? nomeDi(r) : null;
  };
  const accesso = (p: HrProfilo) => p.lavora_in_cantiere
    ? dati.app?.[p.id]?.stato ?? null
    : accessoPiattaforma(p, dati.utenti)?.stato ?? null;
  const mancano = (p: HrProfilo) => datiMancanti(p, dati.richiesti ?? DATI_CONSIGLIATI);
  const siNo = (v: boolean) => (v ? t("Sì") : t("No"));
  const tabella = useTabellaAScelta<HrProfilo>("personale_profili", [
    { chiave: "nome", titolo: t("Persona"), prima: true, valore: (p) => `${p.cognome ?? ""} ${p.nome ?? ""}`, classe: "sticky left-0 z-20 bg-slate-50 shadow-[1px_0_0_#e2e8f0]" },
    { chiave: "mansione", titolo: t("Mansione"), valore: (p) => p.mansione },
    { chiave: "squadra", titolo: t("Squadra"), valore: (p) => dati.squadre?.get(p.id)?.[0]?.nome ?? null },
    { chiave: "oggi", titolo: t("Oggi"), valore: (p) => { const o = dati.oggi?.get(p.id); return o ? t(statoBreve(o)) : null; } },
    { chiave: "documenti", titolo: t("Scadenze"), aiuto: t("Documenti e contratto"), valore: (p) => { const s = dati.scadenze?.get(p.id), n = (s ? s.scaduti * 1000 + s.inScadenza : 0) + (dati.contratti?.has(p.id) ? 1 : 0); return n ? -n : null; } },
    { chiave: "mancano", titolo: t("Dati mancanti"), valore: (p) => -mancano(p).length || null },
    { chiave: "reparto", titolo: t("Reparto"), spenta: true, valore: (p) => p.reparto },
    { chiave: "contratto", titolo: t("Contratto"), spenta: true, valore: (p) => t(CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto) },
    ...(dati.costi ? [{ chiave: "costo", titolo: t("Costo orario"), destra: true, valore: (p: HrProfilo) => dati.costi?.perPersona?.get(p.id) || null }] : []),
    { chiave: "accesso", titolo: t("Accesso"), valore: accesso },
    ...(dati.whatsapp ? [{ chiave: "whatsapp", titolo: "WhatsApp", spenta: true, aiuto: t("WhatsApp operativo"), valore: (p: HrProfilo) => dati.whatsapp?.perPersona?.get(p.id)?.stato ?? null }] : []),
    { chiave: "telefono", titolo: t("Telefono"), valore: (p) => p.telefono },
    { chiave: "email", titolo: t("Email"), spenta: true, valore: (p) => p.email },
    { chiave: "assunzione", titolo: t("Data Assunzione"), spenta: true, valore: (p) => p.data_assunzione },
    { chiave: "matricola", titolo: t("Matricola"), spenta: true, valore: (p) => p.matricola },
    { chiave: "responsabile", titolo: t("Responsabile"), spenta: true, valore: responsabile },
    { chiave: "cantiere", titolo: t("In cantiere"), spenta: true, valore: (p) => siNo(!!p.lavora_in_cantiere) },
    { chiave: "timbra", titolo: t("Timbra dall'app"), spenta: true, valore: (p) => siNo(p.timbra_dall_app !== false) },
    { chiave: "cessazione", titolo: t("Data Cessazione"), spenta: true, valore: (p) => p.data_cessazione },
    { chiave: "fiscale", titolo: t("Codice Fiscale"), spenta: true, valore: (p) => p.codice_fiscale },
  ], { chiave: "nome", crescente: true });
  return { ...tabella, responsabile, siNo, mancano };
}

export function TabellaProfili({ righe, dati, colonne, onApri, onCosto, onWhatsApp }: {
  righe: HrProfilo[];
  dati: DatiTabellaProfili;
  colonne: ReturnType<typeof useColonneProfili>;
  onApri: (p: HrProfilo) => void;
  onCosto: (p: HrProfilo) => void;
  onWhatsApp: (p: HrProfilo) => void;
}) {
  const t = useT();
  const testo = (valore: ReactNode, classe?: string) => (
    <td className={classe}>{valore || <span className="text-muted-foreground">—</span>}</td>
  );

  const cellaCosto = (p: HrProfilo) => {
    const importo = dati.costi?.perPersona?.get(p.id);
    const manca = !!dati.costi?.mancanti?.has(p.id);
    const scritta = importo ? formatCurrency(importo) : manca ? t("Da scrivere") : null;
    if (!scritta) return <td className="text-right text-muted-foreground">—</td>;
    const classe = importo ? "tabular-nums" : "font-medium text-orange-700 dark:text-orange-300";
    return (
      <td className="text-right" onClick={(e) => e.stopPropagation()}>
        {dati.costi?.puoScrivere
          ? <button type="button" onClick={() => onCosto(p)} className={cn(classe, "hover:underline")}
              aria-label={t("Costo orario di {nome}: {valore}", { nome: nomeDi(p), valore: scritta })}>{scritta}</button>
          : <span className={classe}>{scritta}</span>}
      </td>
    );
  };

  const cellaAccesso = (p: HrProfilo) => {
    if (p.lavora_in_cantiere) return <td><StatoAppOperaio accesso={dati.app?.[p.id]} /></td>;
    const esito = accessoPiattaforma(p, dati.utenti);
    // Senza l'elenco degli utenti non si sa: meglio niente di una risposta finta.
    if (!esito) return testo(null);
    return (
      <td>
        <Badge variant="outline" className={cn("gap-1", TONO_ACCESSO[esito.stato])}>
          <KeyRound className="h-3 w-3" aria-hidden="true" />{t(ETICHETTA_ACCESSO[esito.stato])}
        </Badge>
      </td>
    );
  };

  const cellaMancano = (p: HrProfilo) => {
    const nomi = colonne.mancano(p).map((d) => t(d.etichetta));
    if (!nomi.length) return testo(null);
    return <td className="text-xs font-medium text-orange-700 dark:text-orange-300" title={nomi.join(", ")}>{nomi[0]}{nomi.length > 1 && ` +${nomi.length - 1}`}</td>;
  };

  const cellaDocumenti = (p: HrProfilo) => {
    const s = dati.scadenze?.get(p.id);
    const contratto = dati.contratti?.has(p.id) ? giorno(p.data_cessazione) : null;
    if (!contratto && !s?.scaduti && !s?.inScadenza) return testo(null);
    return (
      <td>
        <span className="inline-flex items-center gap-2 text-xs font-medium">
          {!!s?.scaduti && <span className="inline-flex items-center gap-1 text-red-700"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{s.scaduti === 1 ? t("1 scaduto") : t("{n} scaduti", { n: s.scaduti })}</span>}
          {!!s?.inScadenza && <span className="text-orange-700 dark:text-orange-300">{t("{inScadenza} in scadenza", { inScadenza: String(s.inScadenza) })}</span>}
          {contratto && <span className="text-orange-700 dark:text-orange-300">{t("Contratto fino al {data}", { data: contratto })}</span>}
        </span>
      </td>
    );
  };

  const cellaOggi = (p: HrProfilo) => {
    const o = dati.oggi?.get(p.id);
    if (!o) return testo(null);
    return (
      <td className={cn("text-xs", o.gruppo === "manca" ? "font-semibold text-orange-700 dark:text-orange-300" : o.gruppo === "in_azienda" ? "font-medium text-emerald-700 dark:text-emerald-300" : undefined)}>
        {t(statoBreve(o))}{o.ora && o.gruppo !== "non_timbra" && <span className="ml-1 font-normal tabular-nums text-muted-foreground">{o.ora}</span>}
      </td>
    );
  };

  const cellaSquadra = (p: HrProfilo) => {
    const s = dati.squadre?.get(p.id);
    if (!s?.length) return testo(null);
    return (
      <td title={s.map((x) => x.nome).join(", ")}>
        <span className="inline-flex max-w-40 items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s[0].colore || "#94A3B8" }} />
          <span className="truncate">{s[0].nome}{s.length > 1 && ` +${s.length - 1}`}</span></span>
      </td>
    );
  };

  return (
    <OperationalTable label={t("Elenco del personale")} className="min-w-0 [&_td]:px-2 [&_th]:px-2">
      <thead><tr>{colonne.teste()}</tr></thead>
      <tbody>
        {righe.map((p) => (
          <tr key={p.id} className={cn("group cursor-pointer", !p.attivo && "text-muted-foreground")} {...gestiRiga(`/azienda/personale/persone/${p.id}`, () => onApri(p))}>
            {colonne.celle({
              nome: (
                <td className="sticky left-0 z-[1] bg-white shadow-[1px_0_0_#e2e8f0] group-hover:bg-slate-50">
                  <LinkApribile to={`/azienda/personale/persone/${p.id}`} apri={() => onApri(p)} className="flex items-center gap-2 text-left font-medium"
                    aria-label={t("Apri profilo di {nome} {cognome}", { nome: String(p.nome ?? ""), cognome: String(p.cognome ?? "") })}>
                    <AvatarPersona nome={p.nome} cognome={p.cognome} colore={p.colore_avatar} foto={p.foto_url} className="h-7 w-7" />
                    <span className="min-w-0 max-w-[200px]">
                      <span className="block truncate" title={nomeDi(p)}>{nomeDi(p)}</span>
                      {p.mansione && !colonne.vede("mansione") && <span className="block truncate text-xs font-normal text-muted-foreground" title={p.mansione}>{p.mansione}</span>}
                    </span>
                    {!p.attivo && <Badge variant="secondary" className="text-[10px]">{t("Cessato")}</Badge>}
                  </LinkApribile>
                </td>
              ),
              mansione: testo(p.mansione && <span className="block max-w-44 truncate" title={p.mansione}>{p.mansione}</span>),
              squadra: cellaSquadra(p),
              oggi: cellaOggi(p),
              reparto: testo(p.reparto),
              contratto: testo(t(CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto || "")),
              costo: cellaCosto(p),
              accesso: cellaAccesso(p),
              whatsapp: (
                <td onClick={(e) => e.stopPropagation()}>
                  <StatoWhatsApp persona={dati.whatsapp?.perPersona?.get(p.id)} inCarico={!!dati.whatsapp?.inCarico} completo={dati.whatsapp?.completo} nome={nomeDi(p)} onApri={() => onWhatsApp(p)} />
                </td>
              ),
              documenti: cellaDocumenti(p),
              mancano: cellaMancano(p),
              telefono: testo(p.telefono),
              email: testo(p.email),
              assunzione: testo(giorno(p.data_assunzione)),
              matricola: testo(p.matricola, "font-mono text-xs"),
              responsabile: testo(colonne.responsabile(p)),
              cantiere: testo(colonne.siNo(!!p.lavora_in_cantiere)),
              timbra: testo(colonne.siNo(p.timbra_dall_app !== false)),
              cessazione: testo(giorno(p.data_cessazione)),
              fiscale: testo(p.codice_fiscale, "font-mono text-xs"),
            })}
          </tr>
        ))}
      </tbody>
    </OperationalTable>
  );
}
