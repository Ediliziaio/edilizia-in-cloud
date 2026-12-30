import { writeFileSync } from "node:fs";
const base = process.cwd() + "/shared/authorization/";
const { decideAction } = await import(base + "policy.ts");
const { AUTHORIZATION_ACTIONS: catalog } = await import(base + "catalog.ts");
const rows = [
  "profilo;utente;azienda attiva;risorsa;azienda risorsa;azione;regola;atteso;osservato;motivo",
];
let count = 0,
  errors = 0;
for (const [resource, steps] of Object.entries({
  "Ordini e Commesse": [1, 3, 0, "can_delete_orders.1"],
  "Ticket Assistenza": [1, 3, 0, 0],
  Fatturazione: [1, 3, 9, 8],
  Preventivi: [1, 3, "can_export_clients.4", 0],
  "Documenti collegati": [1, 4, 2, 5],
  "Foto operative": [0, -1, 0, 0],
  "Ore rapportini": [
    "can_view_giornale_lavori.5",
    "can_view_giornale_lavori.3",
    0,
    0,
  ],
  "Paghe (documenti individuali)": [
    "can_view_persone.4",
    "can_view_persone.5",
    0,
    0,
  ],
  "Portale cliente": [0, 0, 0, 0],
})) {
  for (const [i, num] of steps.entries()) {
    const action =
      typeof num === "string"
        ? catalog.find((x) => x.id === num)
        : num === -1
          ? catalog.find((x) => x.label === "Aggiungere foto operative")
          : catalog.find(
              (x) => x.resource === resource && x.id.endsWith("." + num),
            );
    if (num && !action) throw Error("Azione non presente nel catalogo");
    for (const [role, id, company, kind] of [
      ["company_admin", "a", "A", "consenso"],
      ["company_admin", "b", "B", "consenso"],
      ["company_staff", "multi", "A", "lettura"],
      ["company_staff", "multi", "B", "consenso"],
      ["company_staff", "multi", "B", "revocato"],
      ["company_staff", "multi", "A", "bloccato"],
    ]) {
      for (const dst of ["A", "B"]) {
        const row = [
          role,
          id,
          company,
          resource,
          dst,
          ["accesso", "modifica", "export o download", "cancellazione"][i],
        ];
        if (!action) {
          rows.push(
            [
              ...row,
              kind,
              "da definire",
              "NON VERIFICATO",
              "nessuna equivalenza assunta",
            ].join(";"),
          );
          continue;
        }
        const allow =
          kind === "consenso" ||
          kind === "bloccato" ||
          (kind === "lettura" && i === 0);
        const subject = {
          userId: id,
          role,
          companyId: company,
          blocked: kind === "bloccato",
          readOnly: kind === "lettura",
          legacyAllowed: false,
        };
        const result = decideAction(
          action.id,
          {
            version: 1,
            actions: {
              [action.id]: {
                decision: allow ? "allow" : "deny",
                scope: "company",
              },
            },
          },
          subject,
          { companyId: dst, domainAllowed: true, legacyScopeAllowed: true },
        );
        const expected =
          dst === company &&
          (kind === "consenso" || (kind === "lettura" && i === 0));
        if (expected !== result.allowed) errors++;
        count++;
        rows.push(
          [
            ...row,
            kind,
            expected,
            result.allowed,
            result.reason + " " + action.label,
          ].join(";"),
        );
      }
    }
  }
}
writeFileSync(process.env.P + "/ruoli-estesi.csv", rows.join("\n") + "\n");
console.log({ count, errors, nonVerificati: rows.length - 1 - count });
if (errors) process.exitCode = 1;
