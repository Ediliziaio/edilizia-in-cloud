import PDFCrossRefSection from "../document/PDFCrossRefSection.d.ts";
import PDFHeader from "../document/PDFHeader.d.ts";
import PDFTrailer from "../document/PDFTrailer.d.ts";
import PDFTrailerDict from "../document/PDFTrailerDict.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFObject from "../objects/PDFObject.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
export interface SerializationInfo {
    size: number;
    header: PDFHeader;
    indirectObjects: [
        PDFRef,
        PDFObject
    ][];
    xref?: PDFCrossRefSection;
    trailerDict?: PDFTrailerDict;
    trailer: PDFTrailer;
}
declare class PDFWriter {
    static forContext: (context: PDFContext, objectsPerTick: number) => PDFWriter;
    protected readonly context: PDFContext;
    protected readonly objectsPerTick: number;
    private parsedObjects;
    protected constructor(context: PDFContext, objectsPerTick: number);
    serializeToBuffer(): Promise<Uint8Array>;
    protected computeIndirectObjectSize([ref, object]: [
        PDFRef,
        PDFObject
    ]): number;
    protected createTrailerDict(): PDFDict;
    protected computeBufferSize(): Promise<SerializationInfo>;
    protected shouldWaitForTick: (n: number) => boolean;
}
export default PDFWriter;
