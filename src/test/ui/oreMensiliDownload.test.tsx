import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OreMensiliDownload, type OreMensiliDownloadProps } from "@/components/personale/OreMensiliDownload";
import type { HrExportPackage } from "@/lib/personale/hrExportDocuments";

const state = vi.hoisted(() => ({ company: "a", user: "u", revision: 1, role: "company_admin", selectedRole: "company_admin", hr: true, sites: true, costs: true,
  save: vi.fn(), xlsx: vi.fn(), pdf: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({
  effectiveCompany: { id: state.company, name: "Demo" }, user: { id: state.user }, role: state.role,
  selectedMultiCompanyId: state.company, multiCompanyAccesses: [{ company_id: state.company, access_role: state.selectedRole }],
}) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  isLoading: false, actionPermissionsRevision: state.revision, canViewPersone: state.hr, canViewOrders: state.sites, canViewEmployees: state.sites, canViewGiornaleLavori: state.sites, canViewCosts: state.costs,
}) }));
vi.mock("@/components/orders/generali/vendita/scarica", () => ({ scaricaBlob: state.save }));
vi.mock("@/lib/personale/hrExportDocuments", () => ({ creaHrXlsx: state.xlsx, creaHrPdf: state.pdf }));
const pack: HrExportPackage = { companyName: "Demo", month: "2026-09", state: "Aperto", revision: null, generatedAt: "2026-12-02T09:00:00Z", recipient: "Ufficio", notes: [], tables: [] };
function props(overrides: Partial<OreMensiliDownloadProps> = {}): OreMensiliDownloadProps {
  return { mese: "2026-09", companyId: "a", source: "hr", label: "2 persone · filtri applicati", scopeKey: "tutti", prepara: vi.fn(() => pack), ...overrides };
}
async function avvia(formato: 'xlsx' | 'pdf' = 'xlsx') {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Scarica' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('menuitem', { name: formato === 'xlsx' ? 'Excel · ore del mese' : 'PDF · ore del mese' }));
}
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(ok => { resolve = ok; }); return { promise, resolve }; }
beforeEach(() => {
  vi.clearAllMocks(); Object.assign(state, { company: "a", user: "u", revision: 1, role: "company_admin", selectedRole: "company_admin", hr: true, sites: true, costs: true });
  state.xlsx.mockResolvedValue(new ArrayBuffer(8)); state.pdf.mockResolvedValue(new Uint8Array(8));
});
afterEach(cleanup);

it("lo stesso menu conserva i CSV anche se la matrice HR è temporaneamente indisponibile", async () => {
  const csv = vi.fn();
  render(<OreMensiliDownload {...props({ disabled: true, azioniAggiuntive: [{ id: "csv-site", label: "CSV cantiere", ambito: "cantieri", onSelect: csv }] })} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Scarica" }), { key: "ArrowDown" });
  expect(await screen.findByRole("menuitem", { name: "Excel · ore del mese" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(screen.getByRole("menuitem", { name: "CSV cantiere" }));
  expect(csv).toHaveBeenCalledOnce(); expect(state.xlsx).not.toHaveBeenCalled();
  expect(screen.getAllByRole("button", { name: "Scarica" })).toHaveLength(1);
});

it("nasconde i CSV dei costi senza permesso e tutti i CSV cantiere dopo revoca", async () => {
  state.costs = false;
  const csv = vi.fn();
  const p = props({ azioniAggiuntive: [
    { id: "site", ambito: "cantieri", label: "CSV cantiere", onSelect: csv },
    { id: "cost", ambito: "costi", label: "CSV titolare", onSelect: csv },
  ] });
  const view = render(<OreMensiliDownload {...p} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Scarica" }), { key: "ArrowDown" });
  await screen.findByRole("menuitem", { name: "CSV cantiere" });
  expect(screen.queryByRole("menuitem", { name: "CSV titolare" })).toBeNull();
  state.sites = false; view.rerender(<OreMensiliDownload {...p} />);
  expect(screen.queryByRole("menuitem", { name: "CSV cantiere" })).toBeNull();
  expect(csv).not.toHaveBeenCalled();
});

it("un CSV riuscito cancella l'errore del precedente PDF senza richiamare il renderer", async () => {
  const csv = vi.fn(); state.pdf.mockRejectedValueOnce(new Error("PDF non disponibile"));
  render(<OreMensiliDownload {...props({ azioniAggiuntive: [{ id: "csv", label: "CSV consulente", onSelect: csv }] })} />);
  await avvia("pdf"); await screen.findByText("PDF non disponibile");
  fireEvent.keyDown(screen.getByRole("button", { name: "Scarica" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV consulente" }));
  expect(csv).toHaveBeenCalledOnce(); expect(screen.queryByRole("alert")).toBeNull();
  expect(state.pdf).toHaveBeenCalledOnce();
});

it("non esporta un CSV rimasto aperto nel menu quando cambia l'azienda", async () => {
  const csv = vi.fn(); const p = props({ azioniAggiuntive: [{ id: "csv", label: "CSV consulente", onSelect: csv }] });
  const view = render(<OreMensiliDownload {...p} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Scarica" }), { key: "ArrowDown" });
  const item = await screen.findByRole("menuitem", { name: "CSV consulente" });
  state.company = "b"; view.rerender(<OreMensiliDownload {...p} />);
  fireEvent.click(item); expect(csv).not.toHaveBeenCalled();
});

it.each(["xlsx", "pdf"] as const)("scarica direttamente %s senza modale o letture aggiuntive, con mese e fonte espliciti", async formato => {
  const p = props(); render(<OreMensiliDownload {...p} />);
  await avvia(formato);
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(p.prepara).toHaveBeenCalledExactlyOnceWith(formato, "Demo");
  expect(state.save.mock.calls[0][1]).toBe(`ore-mese-2026-09-hr.${formato}`);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it.each(["company", "user", "role", "filter", "month", "permissions", "revision", "source", "selectedRole"])("annulla il file ancora in preparazione dopo cambio %s", async campo => {
  const pending = deferred<ArrayBuffer>(); state.xlsx.mockReturnValue(pending.promise);
  const p = props(); const view = render(<OreMensiliDownload {...p} />);
  await avvia();
  await waitFor(() => expect(state.xlsx).toHaveBeenCalledOnce());
  const next = { ...p };
  if (campo === "company") state.company = "b";
  if (campo === "user") state.user = "v";
  if (campo === "role") state.role = "company_staff";
  if (campo === "selectedRole") state.selectedRole = "company_staff";
  if (campo === "filter") next.scopeKey = "solo-anna";
  if (campo === "month") next.mese = "2026-10";
  if (campo === "revision") state.revision++;
  if (campo === "permissions") state.hr = false;
  if (campo === "source") next.source = "cantieri";
  view.rerender(<OreMensiliDownload {...next} />);
  await act(async () => pending.resolve(new ArrayBuffer(8)));
  expect(state.save).not.toHaveBeenCalled();
});

it("un aggiornamento dello snapshot annulla il vecchio file e permette subito un nuovo download", async () => {
  const pending = deferred<ArrayBuffer>(); state.xlsx.mockReturnValueOnce(pending.promise);
  const p = props({ versioneDati: { rev: 1 } }); const view = render(<OreMensiliDownload {...p} />);
  await avvia();
  await waitFor(() => expect(state.xlsx).toHaveBeenCalledOnce());
  view.rerender(<OreMensiliDownload {...p} versioneDati={{ rev: 2 }} />);
  const button = screen.getByRole("button", { name: "Scarica" }); expect(button).toBeEnabled();
  await avvia();
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  await act(async () => pending.resolve(new ArrayBuffer(8)));
  expect(state.save).toHaveBeenCalledOnce();
});

it("non scarica dopo smontaggio e impedisce doppio click concorrente", async () => {
  const pending = deferred<ArrayBuffer>(); state.xlsx.mockReturnValue(pending.promise);
  const view = render(<OreMensiliDownload {...props()} />);
  const button = screen.getByRole("button", { name: "Scarica" }); await avvia(); fireEvent.click(button);
  await waitFor(() => expect(state.xlsx).toHaveBeenCalledOnce()); view.unmount();
  await act(async () => pending.resolve(new ArrayBuffer(8)));
  expect(state.save).not.toHaveBeenCalled();
});

it("tornare al filtro originale durante un vecchio download non lascia i pulsanti bloccati", async () => {
  const pending = deferred<ArrayBuffer>(); state.xlsx.mockReturnValueOnce(pending.promise);
  const p = props({ versioneDati: { rev: 1 } }); const view = render(<OreMensiliDownload {...p} />);
  await avvia();
  await waitFor(() => expect(state.xlsx).toHaveBeenCalledOnce());
  view.rerender(<OreMensiliDownload {...p} scopeKey="solo-anna" />);
  view.rerender(<OreMensiliDownload {...p} />);
  const button = screen.getByRole("button", { name: "Scarica" }); expect(button).toBeEnabled();
  await act(async () => pending.resolve(new ArrayBuffer(8))); expect(state.save).not.toHaveBeenCalled();
  await avvia(); await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
});

it("rifiuta dati di un'altra azienda e mesi non validi", () => {
  const view = render(<OreMensiliDownload {...props({ companyId: "altra" })} />);
  expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
  view.rerender(<OreMensiliDownload {...props({ mese: "2026-13" })} />);
  expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
});

it("rifiuta un pacchetto con periodo diverso e permette di riprovare un errore del renderer", async () => {
  const p = props({ prepara: () => ({ ...pack, month: "2026-10" }) }); const view = render(<OreMensiliDownload {...p} />);
  await avvia();
  await screen.findByRole("alert"); expect(state.xlsx).not.toHaveBeenCalled();
  view.rerender(<OreMensiliDownload {...props()} />); state.xlsx.mockRejectedValueOnce(new Error("File non disponibile"));
  await avvia();
  await screen.findByText("File non disponibile");
  await avvia();
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
});
