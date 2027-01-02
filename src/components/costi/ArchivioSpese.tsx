import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Columns3, Download } from "lucide-react";
import { MiniaturaSpesa, type InfoArchivio } from "./MiniaturaSpesa";
import { esportaSpese } from "@/lib/costi/esportaSpese";
import { toast } from "sonner";
import type { PersonaSpesa } from "@/lib/costi/personeSpese";
import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "@/lib/campo/spese";
import { centesimiSpesa, type VoceArchivio } from "@/lib/costi/speseRicevute";

const colonne = [
  "Data",
  "Descrizione",
  "Persona",
  "Categoria",
  "Destinazione",
  "Pagamento",
  "Imponibile",
  "IVA",
  "Totale",
  "Stato",
  "Rimborso",
  "Fornitore",
  "Origine",
];
const giorno = (r: VoceArchivio) => r.documento_data || r.due_date;
const data = (iso: string) => iso.split("-").reverse().join("/");
const iva = (r: VoceArchivio) => centesimiSpesa(r) - Math.round(r.amount * 100);

export function ArchivioSpese({
  posto,
  righe,
  limite,
  dove,
  aperto,
  espandi,
  persone,
  foto,
  dettagli,
  chiave = "",
  infoRiga,
}: {
  posto?: HTMLDivElement | null;
  righe: VoceArchivio[];
  infoRiga?: (r: VoceArchivio) => InfoArchivio;
  chiave?: string;
  limite: number;
  dove: (r: VoceArchivio) => string;
  aperto?: string;
  espandi: (id?: string) => void;
  persone?: Record<string, PersonaSpesa>;
  foto?: (r: VoceArchivio) => ReactNode;
  dettagli: (r: VoceArchivio) => ReactNode;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const origine = useRef<HTMLButtonElement | null>(null);
  const [ordine, ordina] = useState({ indice: 0, verso: -1 });
  const [selezione, seleziona] = useState<string[]>([]);
  const [config, configura] = useState<{ nascoste: number[]; larghezze: Record<number, number> }>(() => {
    try {
      return (
        JSON.parse(localStorage.getItem("colonne-spese-" + chiave) ?? "null") ?? {
          nascoste: [11, 12],
          larghezze: {},
        }
      );
    } catch {
      return { nascoste: [11, 12], larghezze: {} };
    }
  });
  const salva = (v: typeof config) => {
    configura(v);
    try {
      localStorage.setItem("colonne-spese-" + chiave, JSON.stringify(v));
    } catch {
      /* preferenze di sessione */
    }
  };
  const visibile = (i: number) => i === 1 || !config.nascoste.includes(i);
  const categoria = (r: VoceArchivio) =>
    r.category === "spese_cantiere" ? t("Dal personale") : r.category || t("Altro");
  const persona = (r: VoceArchivio) => persone?.[r.id]?.dipendente || persone?.[r.id]?.registrataDa || "—";
  const ruolo = (r: VoceArchivio) => (persone?.[r.id]?.dipendente ? t("Presentata da") : t("Registrata da"));
  const metodo = (r: VoceArchivio) =>
    persone?.[r.id]?.pagamento === "soldi_miei"
      ? t("Anticipo personale")
      : persone?.[r.id]?.pagamento === "carta_aziendale"
        ? t("Carta aziendale")
        : r.payment_method === "carta"
          ? t("Carta aziendale")
          : r.payment_method === "contanti"
            ? t("Contanti aziendali")
            : r.payment_method?.replaceAll("_", " ") || "—";
  const stato = (r: VoceArchivio) => t(r.is_paid ? "Pagata" : "Da pagare");
  const valori = (r: VoceArchivio) => [
    giorno(r),
    r.name,
    persona(r),
    categoria(r),
    dove(r),
    metodo(r),
    Number(r.amount),
    iva(r) / 100,
    centesimiSpesa(r) / 100,
    stato(r),
    infoRiga?.(r).rimborso || "—",
    infoRiga?.(r).fornitore || "—",
    infoRiga?.(r).origine || "—",
  ];
  const tutte = righe
    .map((r) => ({ r, chiave: valori(r)[ordine.indice] }))
    .sort(
      (a, b) =>
        ordine.verso *
        (typeof a.chiave === "number" && typeof b.chiave === "number"
          ? a.chiave - b.chiave
          : String(a.chiave).localeCompare(String(b.chiave), "it", { numeric: true })),
    );
  const ordinate = tutte.slice(0, limite);
  const pos = tutte.findIndex((x) => x.r.id === aperto);
  const scelte = tutte.filter((x) => selezione.includes(x.r.id));
  const esporta = async (tipo: "Excel" | "PDF") => {
    try {
      await esportaSpese(
        tipo,
        colonne.map((x) => t(x)),
        (scelte.length ? scelte : tutte).map(({ r }) => valori(r)),
      );
    } catch {
      toast.error(t("Esportazione non riuscita"));
    }
  };
  const scelta = righe.find((r) => r.id === aperto);
  const badge = (r: VoceArchivio) => (
    <span className="sr-stato" data-pagata={r.is_paid}>
      {stato(r)}
    </span>
  );
  function apri(r: VoceArchivio, pulsante: HTMLButtonElement | null) {
    origine.current = pulsante;
    espandi(r.id);
  }
  const info = scelta && persone?.[scelta.id];
  const azioni = (
    <div className="sr-toolbar">
      {!mobile && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs">
              <Columns3 className="size-3.5" />
              {t("Colonne")}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 max-h-[65dvh] overflow-auto">
            <div className="sr-config">
              {colonne.map((nome, i) => (
                <div key={nome}>
                  <label>
                    <input
                      type="checkbox"
                      checked={visibile(i)}
                      disabled={i === 1}
                      onChange={() =>
                        salva({
                          ...config,
                          nascoste: visibile(i) ? [...config.nascoste, i] : config.nascoste.filter((n) => n !== i),
                        })
                      }
                    />
                    {t(nome)}
                  </label>
                  <input
                    aria-label={"Larghezza " + nome}
                    type="range"
                    min="90"
                    max="420"
                    value={config.larghezze[i] ?? 150}
                    onChange={(e) =>
                      salva({ ...config, larghezze: { ...config.larghezze, [i]: Number(e.target.value) } })
                    }
                  />
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 px-2.5 text-xs"
        onClick={() => void esporta("Excel")}
      >
        <Download className="size-3.5" />
        Excel
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 px-2.5 text-xs"
        onClick={() => void esporta("PDF")}
      >
        <Download className="size-3.5" />
        PDF
      </Button>
    </div>
  );
  return (
    <>
      <div className="sr-conteggio">
        <span>
          {scelte.length ? scelte.length + " selezionate" : t("Archivio del mese") + " · " + tutte.length}{" "}
          <b>{euro((scelte.length ? scelte : tutte).reduce((n, x) => n + centesimiSpesa(x.r), 0) / 100)}</b>
        </span>
        {!mobile && posto ? createPortal(azioni, posto) : azioni}
      </div>
      {mobile ? (
        ordinate.map(({ r }) => (
          <div key={r.id} className="sr-riga">
            <button aria-haspopup="dialog" onClick={(e) => apri(r, e.currentTarget)}>
              <span>
                <b>{r.name}</b>
                <small>
                  {data(giorno(r))} · {categoria(r)}
                </small>
              </span>
              <span className="sr-dove">
                {dove(r)}
                {persona(r) !== "—" && (
                  <small>
                    {ruolo(r)} · {persona(r)}
                  </small>
                )}
              </span>
              <span className="sr-somma">
                <b>{euro(centesimiSpesa(r) / 100)}</b>
                <small>{stato(r)}</small>
                {infoRiga?.(r).rimborso && <small>{infoRiga(r).rimborso}</small>}
              </span>
            </button>
          </div>
        ))
      ) : (
        <Table
          className="sr-tabella"
          wrapperClassName="max-h-[60vh] rounded-xl border bg-card"
          aria-label={t("Archivio del mese")}
        >
          <TableHeader>
            <TableRow>
              <TableHead>
                <input
                  type="checkbox"
                  aria-label="Seleziona tutte le spese filtrate"
                  checked={scelte.length === righe.length}
                  onChange={(e) => seleziona(e.target.checked ? righe.map((r) => r.id) : [])}
                />
              </TableHead>
              {colonne.map((nome, i) => {
                if (!visibile(i)) return null;
                const Icona = ordine.indice !== i ? ArrowUpDown : ordine.verso === 1 ? ArrowUp : ArrowDown;
                return (
                  <TableHead
                    key={nome}
                    className={i >= 6 && i <= 8 ? "sr-num" : ""}
                    style={{ minWidth: config.larghezze[i] }}
                    scope="col"
                    aria-sort={ordine.indice === i ? (ordine.verso === 1 ? "ascending" : "descending") : undefined}
                  >
                    <button onClick={() => ordina({ indice: i, verso: ordine.indice === i ? -ordine.verso : 1 })}>
                      {t(nome)}
                      <Icona size={13} />
                    </button>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordinate.map(({ r }) => (
              <TableRow key={r.id} onClick={(e) => apri(r, e.currentTarget.querySelector("button"))}>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={"Seleziona " + r.name}
                    checked={selezione.includes(r.id)}
                    onChange={(e) =>
                      seleziona(e.target.checked ? [...selezione, r.id] : selezione.filter((id) => id !== r.id))
                    }
                  />
                </TableCell>
                {valori(r).map((v, i) =>
                  !visibile(i) ? null : (
                    <TableCell
                      key={i}
                      style={{ maxWidth: config.larghezze[i] }}
                      className={i >= 6 && i <= 8 ? "sr-num" : ""}
                      title={i === 2 ? ruolo(r) + " · " + persona(r) : String(v)}
                    >
                      {i === 0 ? (
                        data(giorno(r))
                      ) : i === 1 ? (
                        <button aria-haspopup="dialog" style={{ maxWidth: config.larghezze[i] }} title={r.name}>
                          {infoRiga?.(r).foto && <MiniaturaSpesa chiave={chiave} foto={infoRiga(r).foto!} />}
                          {infoRiga?.(r).doppia && <span title="Possibile doppione">⚠ </span>}
                          {r.name}
                        </button>
                      ) : i === 2 && v !== "—" ? (
                        <>
                          <span className="sr-avatar" aria-hidden>
                            {String(v)
                              .split(" ")
                              .slice(0, 2)
                              .map((x) => x[0])
                              .join("")}
                          </span>
                          {v}
                        </>
                      ) : i === 9 ? (
                        badge(r)
                      ) : i === 8 ? (
                        <strong>{euro(Number(v))}</strong>
                      ) : typeof v === "number" ? (
                        euro(v)
                      ) : (
                        v
                      )}
                    </TableCell>
                  ),
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Dialog
        open={!!scelta}
        onOpenChange={(v) => {
          if (!v) espandi();
        }}
      >
        {scelta && (
          <DialogContent
            ampiezza="spazio"
            struttura="scorrevole"
            onCloseAutoFocus={(e) => {
              if (origine.current?.isConnected) {
                e.preventDefault();
                origine.current.focus({ preventScroll: true });
              }
            }}
          >
            <DialogHeader>
              <div className="sr-popup-testa">
                <div className="min-w-0">
                  <DialogTitle className="break-words">{scelta.name}</DialogTitle>
                  <DialogDescription>
                    {data(giorno(scelta))} · {categoria(scelta)}
                  </DialogDescription>
                </div>
                {tutte.length > 1 && (
                  <div className="sr-nav">
                    <button disabled={pos <= 0} onClick={() => espandi(tutte[pos - 1].r.id)}>
                      ← Precedente
                    </button>
                    <span>
                      {pos + 1} / {tutte.length}
                    </span>
                    <button disabled={pos >= tutte.length - 1} onClick={() => espandi(tutte[pos + 1].r.id)}>
                      Successiva →
                    </button>
                  </div>
                )}
              </div>
            </DialogHeader>
            <div className="sr-finestra">
              {foto?.(scelta)}
              <div className="sr-dettaglio">
                <div className="sr-lordo">
                  <strong>{euro(centesimiSpesa(scelta) / 100)}</strong>
                  {badge(scelta)}
                </div>
                {infoRiga?.(scelta).doppia && (
                  <p className="sr-avviso">Possibile doppione per data, importo e descrizione.</p>
                )}
                <dl>
                  {[
                    ...(infoRiga?.(scelta).rimborso ? [[t("Rimborso"), infoRiga(scelta).rimborso]] : []),
                    ...(infoRiga?.(scelta).fornitore ? [[t("Fornitore"), infoRiga(scelta).fornitore]] : []),
                    ...(info?.dipendente ? [[t("Presentata da"), info.dipendente]] : []),
                    ...(info?.registrataDa ? [[t("Registrata da"), info.registrataDa]] : []),
                    ...(info?.approvataIl ? [[t("Approvata il"), data(info.approvataIl.slice(0, 10))]] : []),
                    [t("Destinazione"), dove(scelta)],
                    [t("Pagamento"), metodo(scelta)],
                    [t("Data documento"), scelta.documento_data ? data(scelta.documento_data) : "—"],
                    [t("Scadenza"), data(scelta.due_date)],
                    [t("Imponibile"), euro(Number(scelta.amount))],
                    [
                      t("IVA"),
                      euro(iva(scelta) / 100) + (scelta.vat_rate != null ? " (" + scelta.vat_rate + "%)" : ""),
                    ],
                    ...(scelta.documento_riferimento ? [[t("Riferimento"), scelta.documento_riferimento]] : []),
                    ...(scelta.is_paid && scelta.paid_date ? [[t("Data pagamento"), data(scelta.paid_date)]] : []),
                  ].map(([nome, valore]) => (
                    <div key={nome}>
                      <dt>{nome}</dt>
                      <dd>{valore}</dd>
                    </div>
                  ))}
                </dl>
                {scelta.notes && (
                  <div className="whitespace-pre-wrap break-words">
                    <strong>{t("Note")}</strong>
                    <p>{scelta.notes}</p>
                  </div>
                )}
                {info?.notaUfficio && (
                  <div className="whitespace-pre-wrap break-words">
                    <strong>{t("Nota ufficio")}</strong>
                    <p>{info.notaUfficio}</p>
                  </div>
                )}
                {dettagli(scelta)}
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
