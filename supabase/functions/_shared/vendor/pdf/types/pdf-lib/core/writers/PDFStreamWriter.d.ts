import PDFHeader from "../document/PDFHeader.d.ts";
import PDFTrailer from "../document/PDFTrailer.d.ts";
import PDFObject from "../objects/PDFObject.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFWriter from "./PDFWriter.d.ts";
declare class PDFStreamWriter extends PDFWriter {
    static forContext: (context: PDFContext, objectsPerTick: number, encodeStreams?: boolean, objectsPerStream?: number) => PDFStreamWriter;
    private readonly encodeStreams;
    private readonly objectsPerStream;
    private constructor();
    protected computeBufferSize(): Promise<{
        size: number;
        header: PDFHeader;
        indirectObjects: [
            PDFRef,
            PDFObject
        ][];
        trailer: PDFTrailer;
    }>;
}
export default PDFStreamWriter;
