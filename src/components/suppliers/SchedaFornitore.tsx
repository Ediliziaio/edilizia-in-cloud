import { CompanyWhatsappContactAction } from "@/components/whatsapp-locale/CompanyWhatsappContactAction";
import { CreditCard, MapPin, Phone, StickyNote, Truck, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { etichettaPagamentoFornitore } from "@/lib/impostazioni/pagamentiFornitori";
import { formatCurrency } from "@/lib/formatters";
import { categorieFornitore } from "@/lib/fornitori/categorieFornitore";
import {
  etichettaRuoloReferente,
  referentiDi,
  sitoFornitore,
  terminiPagamentoTesto,
  type Supplier,
} from "@/lib/suppliers/anagraficaFornitore";
import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Voce = { nome: string; valore?: ReactNode };

function Pannello({ titolo, icona: Icona, children, className }: {
  titolo: string;
  icona: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0 space-y-3 rounded-xl border bg-card p-4", className)}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)]">
        <Icona className="h-4 w-4 text-orange-600 dark:text-orange-400" strokeWidth={1.75} aria-hidden="true" />
        {titolo}
      </h3>
      {children}
    </section>
  );
}

/** Mostra solo i dati che ci sono: quelli mancanti stanno in una riga sola in fondo alla scheda. */
function Dati({ voci, className }: { voci: Voce[]; className?: string }) {
  const piene = voci.filter((v) => v.valore);
  if (piene.length === 0) return <p className="text-sm text-muted-foreground">Nessun dato inserito.</p>;
  return (
    <dl className={cn("grid gap-x-4 gap-y-2.5", className)}>
      {piene.map((v) => (
        <div key={v.nome} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{v.nome}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium">{v.valore}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Solo ciò che serve per ordinare, ricevere fatture e pagare: il resto è facoltativo e non si reclama. */
function cosaManca(s: Supplier): string[] {
  const manca: [string, boolean][] = [
    ["P.IVA o codice fiscale", !s.vat_number && !s.fiscal_code],
    ["indirizzo", !s.address && !s.city],
    ["telefono", !s.phone && !s.contact_phone],
    ["email per gli ordini", !s.email_ordini && !s.email && !s.contact_email],
    ["PEC o codice SDI", !s.is_foreign && !s.pec && !s.codice_sdi],
    ["IBAN", !s.iban],
    ["termini di pagamento", !terminiPagamentoTesto(s)],
  ];
  return manca.filter(([, vuoto]) => vuoto).map(([nome]) => nome);
}

const collegamento = "break-all text-primary hover:underline max-sm:-my-2 max-sm:inline-block max-sm:py-2.5";
const posta = (email?: string | null) =>
  email && <a className={collegamento} href={`mailto:${encodeURIComponent(email)}`}>{email}</a>;
const telefono = (numero?: string | null) =>
  numero && <a className={collegamento} href={`tel:${numero.replace(/[^\d+]/g, "")}`}>{numero}</a>;

export function SchedaFornitore({
  supplier: s,
  onModifica,
}: {
  supplier: Supplier;
  onModifica?: () => void;
}) {
  const t = useT();
  const sito = sitoFornitore(s.website);
  const ritiro = !!(s.ritiro_indirizzo || s.ritiro_citta || s.ritiro_note);
  const altri = referentiDi(s.altri_referenti);
  const mancano = cosaManca(s);
  const vociReferente: Voce[] = [
    { nome: t("Nome e cognome"), valore: s.contact_name },
    { nome: t("Ruolo / reparto"), valore: s.contact_role },
    { nome: "Email", valore: posta(s.contact_email) },
    { nome: t("Telefono"), valore: telefono(s.contact_phone) },
  ];
  const vociContatti: Voce[] = [
    { nome: "Email", valore: posta(s.email) },
    { nome: t("Telefono"), valore: telefono(s.phone) },
    { nome: t("Email per gli ordini"), valore: posta(s.email_ordini) },
    {
      nome: t("Sito web"),
      valore: sito
        ? <a className={collegamento} href={sito} target="_blank" rel="noreferrer">{s.website}</a>
        : s.website,
    },
  ];
  const vociSede: Voce[] = [
    {
      nome: t("Indirizzo"),
      valore: [s.address, s.postal_code, s.city, s.province, s.country].filter(Boolean).join(", "),
    },
    { nome: "P.IVA", valore: s.vat_number },
    { nome: t("Codice fiscale"), valore: s.fiscal_code },
    { nome: "PEC", valore: s.pec },
    { nome: t("Codice destinatario SDI"), valore: s.codice_sdi },
    { nome: t("Aliquota IVA"), valore: s.vat_rate == null ? undefined : `${s.vat_rate}%` },
    { nome: t("Categorie merceologiche"), valore: categorieFornitore(s).join(" · ") },
    ...(s.inversione_contabile ? [{ nome: t("Reverse charge"), valore: t("Sì, sui nuovi ordini") }] : []),
  ];
  const vociPagamenti: Voce[] = [
    { nome: t("Modalità di pagamento"), valore: s.payment_method ? etichettaPagamentoFornitore(s.payment_method) : undefined },
    { nome: "IBAN", valore: s.iban && <span className="break-all font-mono text-xs">{s.iban}</span> },
    { nome: t("Banca"), valore: s.bank_name },
    { nome: t("Termini di pagamento"), valore: terminiPagamentoTesto(s) ?? undefined },
    { nome: t("Il nostro codice cliente"), valore: s.codice_cliente },
    {
      nome: t("Sconto concordato"),
      valore: s.sconto_percentuale == null ? undefined : `${String(s.sconto_percentuale).replace(".", ",")}%`,
    },
    {
      nome: t("Consegna indicativa"),
      valore: !s.lead_time_days
        ? undefined
        : t(s.lead_time_days === 1 ? "{n} giorno" : "{n} giorni", { n: s.lead_time_days }),
    },
    { nome: t("Ordine minimo"), valore: !s.min_order_amount ? undefined : formatCurrency(s.min_order_amount) },
    { nome: t("Fido concordato"), valore: s.credit_limit == null ? undefined : formatCurrency(s.credit_limit) },
  ];
  return (
    <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Pannello titolo={t("Referente / responsabile")} icona={UserRound}>
        <Dati
          voci={vociReferente}
        />
        {s.is_active && <CompanyWhatsappContactAction companyId={s.company_id} context={{type:"supplier",id:s.id}} recipientLabel={s.contact_name || s.name} recipientPhone={s.contact_phone || s.phone} canSend={!!onModifica} compact />}
        {!s.contact_name && onModifica && (
          <Button size="sm" variant="outline" onClick={onModifica}>
            {t("Aggiungi referente")}
          </Button>
        )}
        {altri.length > 0 && (
          <div className="space-y-3 border-t pt-3">
            {altri.map((r, i) => (
              <div key={i} className="min-w-0 space-y-0.5 text-sm">
                <p className="text-xs text-muted-foreground">{etichettaRuoloReferente(r.ruolo)}</p>
                {r.nome && <p className="font-medium">{r.nome}</p>}
                {r.email && <p>{posta(r.email)}</p>}
                {r.telefono && <p>{telefono(r.telefono)}</p>}
              </div>
            ))}
          </div>
        )}
      </Pannello>
      <Pannello titolo={t("Contatti")} icona={Phone}>
        <Dati
          voci={vociContatti}
        />
      </Pannello>
      <Pannello titolo={t("Sede e dati fiscali")} icona={MapPin} className="md:max-xl:col-span-2">
        <Dati
          className="grid-cols-2"
          voci={vociSede}
        />
      </Pannello>
      <Pannello titolo={t("Pagamenti e condizioni d’acquisto")} icona={CreditCard} className={cn("md:col-span-2", !s.notes && !ritiro && "xl:col-span-3")}>
        <Dati
          className="grid-cols-2 lg:grid-cols-3"
          voci={vociPagamenti}
        />
      </Pannello>
      {ritiro && (
        <Pannello titolo={t("Ritiro merce / magazzino")} icona={Truck}>
          <Dati
            voci={[
              { nome: t("Indirizzo"), valore: [s.ritiro_indirizzo, s.ritiro_citta].filter(Boolean).join(", ") },
              { nome: t("Orari e note"), valore: s.ritiro_note },
            ]}
          />
        </Pannello>
      )}
      {s.notes && (
        <Pannello titolo={t("Note")} icona={StickyNote} className="md:max-xl:col-span-2">
          <p className="whitespace-pre-wrap break-words text-sm">{s.notes}</p>
        </Pannello>
      )}
      {mancano.length > 0 && (
        <p className="px-1 text-xs text-muted-foreground md:col-span-2 xl:col-span-3">
          <span className="font-medium text-foreground/80">Da completare:</span> {mancano.join(", ")}
        </p>
      )}
      <EntityCustomFieldsSection entityType="supplier" entityId={s.id} disabled={!onModifica} soloSeConfigurati className="rounded-xl border bg-card p-5 md:col-span-2 xl:col-span-3" />
    </div>
  );
}
