import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const DIALOG = readFileSync(join(__dirname, "../../components/opportunities/OpportunityDetailDialog.tsx"), "utf8");
const ast = ts.createSourceFile("OpportunityDetailDialog.tsx", DIALOG, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function findSave(node: ts.Node): ts.ArrowFunction | undefined {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "salva" && node.initializer && ts.isArrowFunction(node.initializer)) return node.initializer;
  return ts.forEachChild(node, findSave);
}
const save = findSave(ast)!;
// Read the whole function: assigning/moving now has its own earlier mutate call.
const SALVA = save.getText(ast);
const lossStatements = (save.body as ts.Block).statements.filter(statement =>
  ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => ["motivoCategoria", "motivoDettaglio"].includes(declaration.name.getText(ast)))
  || ts.isIfStatement(statement) && statement.thenStatement.getText(ast).includes("setShowLostDialog(true)"));
const lossGuard = new Function("status", "motivoCategoriaAttuale", "motivoDettaglioAttuale", "setPendingLostStatus", "riprendiSalvataggio", "setShowLostDialog",
  "const setMotivoToccato = () => {};\n" + lossStatements.map(statement => statement.getText(ast)).join("\n") + '\nreturn "continue";');

describe("Opportunità persa: «Aggiorna» e il motivo", () => {
  it("senza motivo apre la finestra del motivo invece dell'errore", () => {
    expect(SALVA).toMatch(/\(status === "lost" \|\| status === "abandoned"\) && !motivoCategoria && !motivoDettaglio[\s\S]*?setShowLostDialog\(true\)/);
  });
  it.each(["lost", "abandoned"])("%s senza motivo richiede la finestra e interrompe il salvataggio", status => {
    expect(lossStatements).toHaveLength(3);
    const pending = vi.fn(), show = vi.fn(), resume = { current: false };
    expect(lossGuard(status, "", "", pending, resume, show)).toBeUndefined();
    expect(pending).toHaveBeenCalledExactlyOnceWith(status);
    expect(show).toHaveBeenCalledExactlyOnceWith(true);
    expect(resume.current).toBe(true);
  });
  it.each([["lost", "prezzo", ""], ["abandoned", "", "Rinviato"], ["open", "", ""]])("%s con motivo o stato non perso prosegue", (status, category, detail) => {
    const pending = vi.fn(), show = vi.fn(), resume = { current: false };
    expect(lossGuard(status, category, detail, pending, resume, show)).toBe("continue");
    expect(show).not.toHaveBeenCalled();
    expect(pending).not.toHaveBeenCalled();
    expect(resume.current).toBe(false);
  });

  it("il motivo già scritto (finestra o opportunità) viaggia nel salvataggio", () => {
    expect(SALVA).toMatch(/motivoCategoriaAttuale/);
    expect(DIALOG).toMatch(/motivoToccato \? lostCategory : \(opportunity\?\.lost_reason_category/);
    expect(DIALOG).toContain("delta.lost_reason_category = motivoCategoria;");
    expect(DIALOG).toContain("delta.lost_reason = motivoDettaglio;");
  });

  it("confermato il motivo, il salvataggio riparte da solo", () => {
    expect(DIALOG).toMatch(/if \(riprendiSalvataggio\.current\) \{[\s\S]*?void handleSave\(\);/);
  });

  it("il motivo non passa da un'opportunità all'altra né resuscita dopo averlo cancellato", () => {
    // Si azzera al cambio di opportunità e alla chiusura della finestra.
    expect(DIALOG).toMatch(/<SchedaOpportunita key=.*props.opportunity.id/);
    expect(DIALOG).toMatch(/if \(!o\) azzeraMotivoPerdita\(\)/);
    // La finestra parte da quello salvato su questa opportunità, non dallo stato rimasto in memoria.
    const apri = DIALOG.split("const apriMotivoPerdita = (statoPerdita: string) => {")[1].split("const handleStatusChange")[0];
    expect(apri).toMatch(/setLostCategory\(opportunity\.lost_reason_category \|\| ""\)/);
    expect(apri).not.toMatch(/lostCategory \|\||lostReason \|\||competitorWon \|\|/);
    // Nota svuotata = nota svuotata (nessun ritorno al valore vecchio).
    expect(DIALOG).toMatch(/motivoToccato \? lostReason :/);
  });
});
