import PDFDict, { DictMap } from "../objects/PDFDict.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFPageTree from "./PDFPageTree.d.ts";
import { PDFAcroForm } from "../acroform/index.d.ts";
import ViewerPreferences from '../interactive/ViewerPreferences.d.ts';
declare class PDFCatalog extends PDFDict {
    static withContextAndPages: (context: PDFContext, pages: PDFPageTree | PDFRef) => PDFCatalog;
    static fromMapWithContext: (map: DictMap, context: PDFContext) => PDFCatalog;
    Pages(): PDFPageTree;
    AcroForm(): PDFDict | undefined;
    getAcroForm(): PDFAcroForm | undefined;
    getOrCreateAcroForm(): PDFAcroForm;
    ViewerPreferences(): PDFDict | undefined;
    getViewerPreferences(): ViewerPreferences | undefined;
    getOrCreateViewerPreferences(): ViewerPreferences;
    insertLeafNode(leafRef: PDFRef, index: number): PDFRef;
    removeLeafNode(index: number): void;
}
export default PDFCatalog;
