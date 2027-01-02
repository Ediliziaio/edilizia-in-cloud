import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { archivioBozze, type BozzaSpesa } from "@/lib/costi/bozzeSpesa";
import { normalizzaSpesa } from "@/lib/costi/controlliSpese";
import type { VoceArchivio } from "@/lib/costi/speseRicevute";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, Camera, CarFront, HardHat, Loader2, X } from "lucide-react";
import { ScannerScontrino } from "@/components/campo/ScannerScontrino";
import { useScannerScontrino } from "@/lib/campo/useScannerScontrino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro, leggiImporto, TIPI_SPESA } from "@/lib/campo/spese";
import { nuovaSpesa, preparaSpesa, type SpesaRapida } from "@/lib/costi/speseRicevute";
import { salvaSpesaRapida, SpesaSimile } from "@/lib/costi/salvaSpesaRapida";

export type OpzioneSpesa = { id: string; nome: string };
export type EsitoSpesa = { id: string; personale: boolean; data: string; allegatoMancante: boolean };
type Props = {
  bozza?: BozzaSpesa;
  iniziata?: () => void;
  fornitori?: { id: string; name: string }[];
  storia?: VoceArchivio[];
  company: string;
  user: string;
  commesse: OpzioneSpesa[];
  mezzi: OpzioneSpesa[];
  allegati: boolean;
  personale: boolean;
  chiudi: () => void;
  salvata: (esito: EsitoSpesa) => void;
};

function Anteprima({ file }: { file: File }) {
  const [piccola, segnala] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const src = URL.createObjectURL(file);
    if (img.current) img.current.src = src;
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return (
    <>
      <img
        className="sr-foto"
        ref={img}
        alt={file.name}
        onLoad={(e) => segnala(Math.max(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight) < 900)}
      />
      {piccola && <p role="alert">Risoluzione bassa. Controlla le cifre o ripeti la foto.</p>}
    </>
  );
}

export function NuovaSpesaRapida({
  bozza,
  iniziata,
  fornitori = [],
  storia = [],
  company,
  user,
  commesse,
  mezzi,
  allegati,
  personale,
  chiudi,
  salvata,
}: Props) {
  const t = useT();
  const oggi = format(new Date(), "yyyy-MM-dd");
  const [f, cambia] = useState(() => bozza?.form ?? nuovaSpesa(oggi));
  const [idBozza] = useState(() => bozza?.id ?? crypto.randomUUID());
  const [fornitore, indica] = useState(bozza?.fornitore ?? "");
  const [locale, scrittura] = useState(false);
  const archivio = archivioBozze(company, user);
  const manuali = useRef(new Set<keyof SpesaRapida>(bozza?.form ? ["nome", "tipo", "data", "totale"] : []));
  function scrivi<K extends keyof SpesaRapida>(k: K, v: SpesaRapida[K]) {
    if (k === "nome") indica("");
    iniziata?.();
    manuali.current.add(k);
    cambia((old) => ({ ...old, [k]: v }));
  }
  const scanner = useScannerScontrino(oggi, (dati) => {
    const m = manuali.current;
    cambia((old) => ({
      ...old,
      nome: m.has("nome") ? old.nome : (dati?.esercente ?? ""),
      data: m.has("data") ? old.data : (dati?.giorno ?? oggi),
      tipo: m.has("tipo") ? old.tipo : (dati?.tipo ?? ""),
      totale: m.has("totale") ? old.totale : dati?.importo ? dati.importo.toFixed(2).replace(".", ",") : "",
    }));
  });
  const { foto, lettura } = scanner;
  const avvio = useRef(scanner.scegli);
  useEffect(() => {
    if (bozza?.foto) void avvio.current(bozza.foto, undefined, !bozza.form);
  }, [bozza]);
  useEffect(() => {
    if (foto || f.destinazione || f.pagamento || fornitore) iniziata?.();
  }, [foto, f.destinazione, f.pagamento, fornitore, iniziata]);
  const esercente = normalizzaSpesa(f.nome);
  const suggeriti = esercente.length >= 3 ? fornitori.filter((x) => normalizzaSpesa(x.name) === esercente) : [];
  const frequenti = [
    ...new Set(
      storia
        .filter((r) => esercente.length >= 3 && normalizzaSpesa(r.name) === esercente)
        .map((r) => r.order_id)
        .filter(Boolean),
    ),
  ];
  const proposta = frequenti.length === 1 ? commesse.find((c) => c.id === frequenti[0]) : undefined;
  const chiaveForm = JSON.stringify([f, fornitore]);
  const tentativo = useRef<{ id: string; chiave: string; foto: File | null } | null>(null);
  const [simile, segnaSimile] = useState<{ chiave: string; foto: File | null } | null>(null);
  const conferma = simile?.chiave === chiaveForm && simile.foto === foto;
  const [errore, avvisa] = useState("");
  const invio = useMutation({
    // Evita che TanStack metta in coda una registrazione automatica alla riconnessione.
    networkMode: "always",
    mutationFn: async () => {
      const chiave = chiaveForm;
      if (!tentativo.current || tentativo.current.chiave !== chiave || tentativo.current.foto !== foto)
        tentativo.current = {
          id:
            bozza?.tentativo &&
            JSON.stringify([bozza.form, bozza.fornitore ?? ""]) === chiave &&
            foto === bozza.foto
              ? bozza.tentativo
              : crypto.randomUUID(),
          chiave,
          foto,
        };
      const { id } = tentativo.current;
      const spesa = preparaSpesa(f, oggi, company, user, id);
      if ((spesa.tipo === "richiesta" && !personale) || (foto && !allegati && spesa.tipo === "costo"))
        throw Error("Permessi insufficienti per questa operazione");
      if (f.destinazione === "commessa" && !commesse.some((c) => c.id === f.ordine))
        throw Error("Commessa non disponibile");
      if (f.destinazione === "mezzo" && !mezzi.some((m) => m.id === f.mezzo)) throw Error("Mezzo non disponibile");
      if (spesa.tipo === "costo" && fornitore) {
        if (!fornitori.some((x) => x.id === fornitore)) throw Error("Controlla il fornitore");
        spesa.riga.supplier_id = fornitore;
      }
      try {
        await archivio.salva({ id: idBozza, form: f, foto, fornitore, tentativo: id });
      } catch {
        if (!navigator.onLine) throw Error("Bozza non salvata. Controlla lo spazio disponibile.");
        toast.warning("Bozza locale non disponibile. Controlla l’archivio se la connessione si interrompe.");
      }
      if (!navigator.onLine) throw Error("Sei offline. Riprendi la bozza quando torni online.");
      return {
        id,
        data: f.data,
        personale: spesa.tipo === "richiesta",
        ...(await salvaSpesaRapida(spesa, foto, conferma)),
      };
    },
    onSuccess: async (esito) => {
      try {
        await archivio.elimina(idBozza);
      } catch {
        toast.warning("Spesa salvata. Elimina la bozza locale senza inviarla di nuovo.");
      }
      salvata(esito);
    },
    onError: (e) => {
      if (e instanceof SpesaSimile) segnaSimile({ chiave: chiaveForm, foto });
      else avvisa(t(e.message));
    },
  });
  const importo = leggiImporto(f.totale);
  const personaleScelto = f.pagamento === "personale";
  const scelte = f.destinazione === "commessa" ? commesse : mezzi;
  const target = f.destinazione === "commessa" ? "ordine" : "mezzo";
  const stato = {
    no: "",
    leggo: "Leggo lo scontrino…",
    letto: "Totale letto. Controlla i dati.",
    non_letto: "Inserisci il totale a mano. La foto resta allegata.",
  };
  return (
    <div className="sr-scheda">
      <div className="sr-testa">
        <h2>{t("Nuova spesa")}</h2>
        <button type="button" disabled={invio.isPending || locale} onClick={chiudi} className="sr-btn">
          <X size={16} />
          {t("Annulla")}
        </button>
      </div>
      <p>{t("Solo spese già pagate senza fattura. Per una bolla usa Bolle / DDT.")}</p>
      <fieldset disabled={invio.isPending || locale} className="sr-modulo">
        <div className="sr-col">
          {allegati || personaleScelto ? (
            <>
              {foto ? (
                <>
                  <Anteprima file={foto} />
                  <button className="sr-btn" onClick={scanner.rimuovi}>
                    {t("Togli la foto")}
                  </button>
                </>
              ) : (
                <label className="sr-scatta">
                  <Camera size={27} />
                  {t("Scatta foto")}
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void scanner.scegli(file);
                    }}
                  />
                </label>
              )}
              <ScannerScontrino scanner={scanner} disabled={invio.isPending} />
              {foto && (lettura === "no" || lettura === "non_letto") && (
                <button className="sr-btn" onClick={() => void scanner.scegli(foto)}>
                  Riprova lettura
                </button>
              )}
              {lettura !== "no" && <p role="status">{t(stato[lettura])}</p>}
            </>
          ) : (
            <p>
              {t(
                "Inserimento manuale. Per allegare ricevute aziendali serve l’accesso agli allegati di fatturazione.",
              )}
            </p>
          )}
        </div>
        <div className="sr-col">
          <div className="sr-coppia">
            <label>
              {t("Totale €")}
              <input
                className="sr-importo"
                placeholder="0,00"
                inputMode="decimal"
                value={f.totale}
                onChange={(e) => scrivi("totale", e.target.value)}
              />
            </label>
            <label>
              {t("Data")}
              <input type="date" max={oggi} value={f.data} onChange={(e) => scrivi("data", e.target.value)} />
            </label>
          </div>
          <label>
            {t("Esercente o descrizione")}
            <input maxLength={200} value={f.nome} onChange={(e) => scrivi("nome", e.target.value)} />
          </label>
          <label>
            {t("Categoria")}
            <select value={f.tipo} onChange={(e) => scrivi("tipo", e.target.value as SpesaRapida["tipo"])}>
              <option value="">{t("Scegli categoria")}</option>
              {TIPI_SPESA.map((x) => (
                <option key={x.value} value={x.value}>
                  {t(x.label)}
                </option>
              ))}
            </select>
          </label>
          {foto && lettura === "letto" && (!f.tipo || !f.nome) && (
            <p role="alert">Completa i dati che lo scanner non ha riconosciuto.</p>
          )}
          {!personaleScelto && !!fornitori.length && (
            <label>
              Fornitore
              <select value={fornitore} onChange={(e) => indica(e.target.value)}>
                <option value="">Nessun collegamento</option>
                {fornitori.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!personaleScelto && !fornitore && suggeriti.length === 1 && (
            <button className="sr-btn" onClick={() => indica(suggeriti[0].id)}>
              Collega {suggeriti[0].name}
            </button>
          )}
          {proposta && !f.destinazione && (
            <button
              className="sr-btn"
              onClick={() => cambia({ ...f, destinazione: "commessa", ordine: proposta.id })}
            >
              Come in precedenza · {proposta.nome}
            </button>
          )}
          <fieldset>
            <legend>{t("Dove va la spesa?")}</legend>
            <div className="sr-gruppo">
              {(
                [
                  ["generale", "Spese generali", Building2],
                  ["commessa", "Commessa", HardHat],
                  ["mezzo", "Automezzo", CarFront],
                ] as const
              ).map(([v, nome, Icona]) => (
                <button
                  key={v}
                  className="sr-btn"
                  aria-pressed={f.destinazione === v}
                  disabled={(v === "commessa" && !commesse.length) || (v === "mezzo" && !mezzi.length)}
                  onClick={() =>
                    cambia((old) => ({
                      ...old,
                      destinazione: v,
                      ordine: "",
                      mezzo: "",
                      pagamento: v === "mezzo" && old.pagamento === "personale" ? "" : old.pagamento,
                    }))
                  }
                >
                  <Icona size={17} />
                  {t(nome)}
                </button>
              ))}
            </div>
          </fieldset>
          {(f.destinazione === "commessa" || f.destinazione === "mezzo") && (
            <label>
              {t(target === "ordine" ? "Seleziona la commessa" : "Seleziona il mezzo")}
              <select value={f[target]} onChange={(e) => scrivi(target, e.target.value)}>
                <option value="">{t("Seleziona")}</option>
                {scelte.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset>
            <legend>{t("Chi ha pagato?")}</legend>
            <div className="sr-gruppo">
              {(
                [
                  ["carta", "Carta aziendale"],
                  ["contanti", "Contanti aziendali"],
                  ["personale", "Ho anticipato io"],
                ] as const
              ).map(([v, nome]) =>
                v === "personale" && (!personale || f.destinazione === "mezzo") ? null : (
                  <button
                    className="sr-btn"
                    key={v}
                    aria-pressed={f.pagamento === v}
                    onClick={() => scrivi("pagamento", v)}
                  >
                    {t(nome)}
                  </button>
                ),
              )}
            </div>
          </fieldset>
          {f.destinazione === "mezzo" && <p>{t("Per i mezzi sono disponibili solo pagamenti aziendali.")}</p>}
          {f.pagamento && (
            <p className="sr-avviso">
              {t(
                personaleScelto
                  ? "L’ufficio deve approvare l’anticipo prima del rimborso."
                  : "Costo già pagato dall’azienda. Nessun rimborso personale.",
              )}
            </p>
          )}
          <button
            className="sr-btn"
            disabled={lettura === "leggo"}
            onClick={async () => {
              scrittura(true);
              try {
                const ultimo = tentativo.current;
                await archivio.salva({
                  id: idBozza,
                  form: f,
                  fornitore,
                  foto,
                  tentativo: ultimo?.chiave === chiaveForm && ultimo.foto === foto ? ultimo.id : undefined,
                });
                toast.success("Bozza salvata sul dispositivo");
                chiudi();
              } catch {
                avvisa("Bozza non salvata. Controlla lo spazio disponibile.");
              } finally {
                scrittura(false);
              }
            }}
          >
            Salva bozza sul dispositivo
          </button>
          {conferma && (
            <p role="alert">
              {t(
                "Esiste già una spesa con la stessa data, descrizione e importo. Conferma solo se è un altro acquisto.",
              )}
            </p>
          )}
          {errore && <p role="alert">{errore}</p>}
          <button
            type="button"
            disabled={invio.isPending || lettura === "leggo"}
            className={"sr-btn sr-primario "+BOTTONE_NUOVO}
            onClick={() => {
              avvisa("");
              invio.mutate();
            }}
          >
            {invio.isPending && <Loader2 className="animate-spin" size={16} />}
            {t(
              conferma ? "Conferma altro acquisto" : personaleScelto ? "Richiedi rimborso" : "Registra spesa",
            )}{" "}
            {importo ? euro(importo) : ""}
          </button>
        </div>
      </fieldset>
    </div>
  );
}
