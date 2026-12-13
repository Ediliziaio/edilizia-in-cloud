import PDFObject from "./objects/PDFObject.d.ts";
import PDFContext from "./PDFContext.d.ts";
declare class PDFObjectCopier {
    static for: (src: PDFContext, dest: PDFContext) => PDFObjectCopier;
    private readonly src;
    private readonly dest;
    private readonly traversedObjects;
    private constructor();
    copy: <T extends PDFObject>(object: T) => T;
    private copyPDFPage;
    private copyPDFDict;
    private copyPDFArray;
    private copyPDFStream;
    private copyPDFIndirectObject;
}
export default PDFObjectCopier;
