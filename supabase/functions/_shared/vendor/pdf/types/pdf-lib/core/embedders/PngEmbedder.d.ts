import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
declare class PngEmbedder {
    static for(imageData: Uint8Array): Promise<PngEmbedder>;
    readonly bitsPerComponent: number;
    readonly height: number;
    readonly width: number;
    readonly colorSpace: 'DeviceRGB';
    private readonly image;
    private constructor();
    embedIntoContext(context: PDFContext, ref?: PDFRef): Promise<PDFRef>;
    private embedAlphaChannel;
}
export default PngEmbedder;
