/**
 * Il rapportino letto a blocchi: una scheda per ogni fase su cui si è lavorato, con i suoi materiali e le sue
 * foto, poi quello che non è legato a nessuna fase. Le stesse schede del PDF (stesso raggruppamento: vedi
 * `bloccoFasi` in genera-pdf-rapportino/model.ts), per chi lo apre dall'ufficio e per chi lo ha compilato.
 *
 * `compatto` = una riga per fase (nome, avanzamento, quanti materiali e quante foto), senza elenchi: per le
 * liste da telefono.
 */
import { useMemo } from "react";
import { ImgRiservata } from "@/components/common/ImgRiservata";
import { cn } from "@/lib/utils";
import { RilevazioniMezziRapportino } from "@/components/orders/RilevazioniMezziRapportino";
import { CampiModuloLettura, valoreDaLeggere } from "@/components/campo/CampiModuloLettura";
import { useTestoModulo } from "@/lib/campo/lingua/TestiModulo";
import { valoreInTesto, valoriDaStampare } from "../../../supabase/functions/_shared/moduliCantiere";
import { bloccoFasi, oreBrevi, type FaseBlocco, type MaterialeBlocco, type MaterialeNota, type SottofaseNota } from "../../../supabase/functions/genera-pdf-rapportino/model";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  report: { id?: string; company_id?: string; order_id?: string; fasi_lavorate?: unknown; materiali_usati?: unknown; foto_urls?: unknown; campi_extra?: unknown };
  /** Apre una foto a tutto schermo; riceve l'indirizzo com'è salvato nel rapportino. */
  onFoto?: (url: string) => void;
  compatto?: boolean;
  className?: string;
  /**
   * phase_id → nome attuale della fase. Serve ai rapportini scritti prima che il nome entrasse nella voce
   * (hanno solo phase_id e ore): senza, la scheda si chiamerebbe «Lavorazione non identificata».
   */
  nomiFasi?: ReadonlyMap<string, string>;
  /** Nome, unità e quantità a contratto delle voci del computo: senza, «6» resta un numero senza contratto. */
  nomiSottofasi?: ReadonlyMap<string, SottofaseNota>;
  /** Quanto prevede il computo di ogni materiale: senza, le quantità restano nude com'erano. */
  previstiMateriali?: ReadonlyMap<string, MaterialeNota>;
}

const NESSUN_NOME: ReadonlyMap<string, string> = new Map();
const NESSUN_PREVISTO: ReadonlyMap<string, MaterialeNota> = new Map();
const NESSUNA_VOCE: ReadonlyMap<string, SottofaseNota> = new Map();

const ETICHETTA = "text-xs font-semibold uppercase tracking-wide text-slate-500";

const conto = (t: ReturnType<typeof useT>, n: number, singolare: string, plurale: string) => t(n === 1 ? singolare : plurale, { n });

/**
 * Un materiale dichiarato, coi campi propri che l'azienda chiede sulla riga (lotto, scarto…).
 *
 * Fino all'08/12/2026 questa riga mostrava solo nome, quantità, unità e origine: il valore si
 * scriveva e non si rileggeva più. Il PDF lo stampava già (`nomeMateriale` in
 * `genera-pdf-rapportino/render.ts`) e l'export lo metteva nel foglio «Materiali»: era rimasta
 * indietro solo la lettura a schermo, cioè il posto dove chi ha scritto il rapportino va a
 * controllare quello che ha scritto.
 *
 * Il filtro `stampa` c'è anche qui, benché la scheda si apra solo dall'app: un campo `mai` non
 * deve comparire da nessuna parte, e il giorno che questo blocco finisse in una pagina per il
 * committente la regola sarebbe già al suo posto, non da ricordare.
 *
 * Etichette e risposte passano da `useTestoModulo`, come in `CampiModuloLettura`: chi legge il
 * rapportino nella sua lingua le vede tradotte anche qui.
 */
function RigaMateriale({ m }: { m: MaterialeBlocco }) {
  const testo = useTestoModulo();
  const campi = valoriDaStampare(m.campi ?? [], "interno");
  return (
    <li className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
      <span className="min-w-0 break-words text-slate-900">
        {m.nome}
        {campi.length > 0 && (
          <span className="mt-0.5 block text-xs text-slate-500">
            {campi.map((v) => `${testo(v.etichetta)}: ${valoreInTesto(valoreDaLeggere(v, testo))}`).join(" · ")}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right tabular-nums text-slate-700">
        {/* «20 di 300 sacchi»: la stessa lingua delle lavorazioni e del verbale SAL. Senza il previsto
            accanto, il numero dichiarato non dice se si è a metà o se si è già sforato. */}
        <span className="font-semibold">{m.quantita}</span>
        {m.su ? <span className="text-slate-500"> {m.su}</span> : null} {m.unita !== "-" ? m.unita : ""}
        <span className="block text-xs text-slate-500">{m.origine}</span>
      </span>
    </li>
  );
}

function GrigliaFoto({ foto, alt, onFoto }: { foto: string[]; alt: string; onFoto?: (url: string) => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-2">
      {foto.map((url, i) => (
        <button key={`${url}-${i}`} type="button" onClick={() => onFoto?.(url)} aria-label={t("Apri {cosa} {n}", { cosa: alt, n: i + 1 })}
          className="overflow-hidden rounded-lg border focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <ImgRiservata width={88} height={88} loading="lazy" src={url} alt={`${alt} ${i + 1}`}
            className="h-[88px] w-[88px] object-cover transition-opacity hover:opacity-80" />
        </button>
      ))}
    </div>
  );
}

function SchedaFase({ fase, compatto, onFoto }: { fase: FaseBlocco; compatto: boolean; onFoto?: (url: string) => void }) {
  const t = useT();
  const completata = fase.percentuale === 100;
  const stato = completata ? t("Completata") : fase.percentuale !== null ? `${fase.percentuale.toLocaleString(intlCampo())}%` : t("Lavorata");
  const pill = (
    <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
      completata ? "bg-emerald-100 text-emerald-800" : fase.percentuale !== null ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-700")}>
      {stato}
    </span>
  );
  if (compatto) {
    const dettagli = [
      fase.sottofasi.length ? conto(t, fase.sottofasi.length, "{n} voce", "{n} voci") : "",
      fase.materiali.length ? conto(t, fase.materiali.length, "{n} materiale", "{n} materiali") : "",
      fase.foto.length ? conto(t, fase.foto.length, "{n} foto", "{n} foto") : "",
    ].filter(Boolean).join(" · ");
    return (
      <li className="flex items-center justify-between gap-2 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{fase.nome}</p>
          {dettagli && <p className="text-xs text-muted-foreground">{dettagli}</p>}
        </div>
        {pill}
      </li>
    );
  }
  return (
    <section className="overflow-hidden rounded-xl border bg-white">
      <header className="border-b bg-orange-50/70 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="min-w-0 break-words text-sm font-semibold text-slate-900">{fase.nome}</h4>
          {pill}
        </div>
        {fase.percentuale !== null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={t("Avanzamento {n}%", { n: fase.percentuale })}>
            <div className={cn("h-full rounded-full", completata ? "bg-emerald-600" : "bg-orange-500")} style={{ width: `${Math.min(100, fase.percentuale)}%` }} />
          </div>
        )}
        {fase.ore !== null && <p className="mt-1.5 text-xs text-slate-600">{t("{ore} dichiarate su questa lavorazione", { ore: oreBrevi(fase.ore) })}</p>}
      </header>
      {fase.sottofasi.length > 0 && (
        <div>
          <p className={cn(ETICHETTA, "px-3 pt-2")}>{t("Cosa è stato fatto")}</p>
          <ul className="divide-y">
            {fase.sottofasi.map((s, i) => (
              <li key={i} className="flex items-start justify-between gap-3 px-3 py-1.5">
                <span className="min-w-0 break-words text-sm text-slate-800">{s.nome}</span>
                <span className={cn("shrink-0 whitespace-nowrap text-xs font-medium tabular-nums",
                  s.fatta ? "text-emerald-700" : "text-slate-600")}>{s.esito}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {fase.materiali.length > 0 && (
        <div>
          <p className={cn(ETICHETTA, "px-3 pt-2")}>{t("Materiali usati")}</p>
          <ul className="divide-y">{fase.materiali.map((m, i) => <RigaMateriale key={i} m={m} />)}</ul>
        </div>
      )}
      {fase.foto.length > 0 && (
        <div className="px-3 pb-3 pt-2">
          <p className={cn(ETICHETTA, "mb-1.5")}>{t("Foto della lavorazione ({n})", { n: fase.foto.length })}</p>
          <GrigliaFoto foto={fase.foto} alt={t("Foto di {nome}", { nome: fase.nome })} onFoto={onFoto} />
        </div>
      )}
      {fase.campi.length > 0 && (
        <div className="px-3 pb-3 pt-2">
          <CampiModuloLettura titolo="Dati della lavorazione" valori={fase.campi.map(c => ({ ...c, fase_nome: undefined as string | undefined }))} />
        </div>
      )}
      {fase.materiali.length === 0 && fase.foto.length === 0 && fase.campi.length === 0 && fase.sottofasi.length === 0 && (
        <p className="px-3 py-2 text-xs text-slate-500">{t("Nessun materiale né foto legati a questa lavorazione.")}</p>
      )}
    </section>
  );
}

export function RapportinoBlocchi({ report, onFoto, compatto = false, className, nomiFasi = NESSUN_NOME, nomiSottofasi = NESSUNA_VOCE, previstiMateriali = NESSUN_PREVISTO }: Props) {
  const b = useMemo(
    () => bloccoFasi({ fasi_lavorate: report.fasi_lavorate, materiali_usati: report.materiali_usati, foto_urls: report.foto_urls, campi_extra: report.campi_extra }, nomiFasi, nomiSottofasi, previstiMateriali),
    [report.fasi_lavorate, report.materiali_usati, report.foto_urls, report.campi_extra, nomiFasi, nomiSottofasi, previstiMateriali],
  );
  const t = useT();
  const conFasi = b.fasi.length > 0;
  if (compatto) {
    // Da telefono, nella lista: una riga per fase e i totali di quello che non è legato a nessuna.
    const altro = [
      b.altriMateriali.length ? conto(t, b.altriMateriali.length, "{n} materiale generale", "{n} materiali generali") : "",
      b.altreFoto.length ? conto(t, b.altreFoto.length, conFasi ? "{n} altra foto" : "{n} foto", conFasi ? "{n} altre foto" : "{n} foto") : "",
    ].filter(Boolean).join(" · ");
    if (!conFasi) return null;
    return (
      <div className={className}>
        <ul className="divide-y">{b.fasi.map(f => <SchedaFase key={f.id} fase={f} compatto onFoto={onFoto} />)}</ul>
        {altro && <p className="pt-1.5 text-xs text-muted-foreground">{t("Inoltre: {altro}", { altro })}</p>}
      </div>
    );
  }
  const rilevazioniMezzi = report.id && report.company_id && report.order_id
    ? <RilevazioniMezziRapportino reportId={report.id} companyId={report.company_id} orderId={report.order_id} />
    : null;
  if (!conFasi && !b.altriMateriali.length && !b.altreFoto.length && !b.altriCampi.length) return rilevazioniMezzi;
  return (
    <div className={cn("space-y-4", className)}>
      {conFasi && (
        <div>
          <p className={ETICHETTA}>{b.fasi.length === 1 ? t("Lavorazione") : t("Lavorazioni")}</p>
          <div className="mt-1.5 space-y-2.5">
            {b.fasi.map(f => <SchedaFase key={f.id} fase={f} compatto={false} onFoto={onFoto} />)}
          </div>
        </div>
      )}
      <CampiModuloLettura valori={b.altriCampi} />
      {rilevazioniMezzi}
      {b.altriMateriali.length > 0 && (
        <div>
          <p className={ETICHETTA}>{conFasi ? t("Altri materiali ({n})", { n: b.altriMateriali.length }) : t("Materiali usati ({n})", { n: b.altriMateriali.length })}</p>
          <ul className="mt-1.5 divide-y overflow-hidden rounded-xl border bg-white">
            {b.altriMateriali.map((m, i) => <RigaMateriale key={i} m={m} />)}
          </ul>
        </div>
      )}
      {b.altreFoto.length > 0 && (
        <div>
          <p className={ETICHETTA}>{b.fasi.some(f => f.foto.length) ? t("Altre foto del cantiere ({n})", { n: b.altreFoto.length }) : t("Foto ({n})", { n: b.altreFoto.length })}</p>
          <div className="mt-1.5"><GrigliaFoto foto={b.altreFoto} alt={t("Foto")} onFoto={onFoto} /></div>
        </div>
      )}
    </div>
  );
}
