import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFPageLeaf from "../structures/PDFPageLeaf.d.ts";
import { TransformationMatrix } from "../../types/matrix.d.ts";
export interface PageBoundingBox {
    left: number;
    bottom: number;
    right: number;
    top: number;
}
declare class PDFPageEmbedder {
    static for(page: PDFPageLeaf, boundingBox?: PageBoundingBox, transformationMatrix?: TransformationMatrix): Promise<PDFPageEmbedder>;
    readonly width: number;
    readonly height: number;
    readonly boundingBox: PageBoundingBox;
    readonly transformationMatrix: TransformationMatrix;
    private readonly page;
    private constructor();
    embedIntoContext(context: PDFContext, ref?: PDFRef): Promise<PDFRef>;
    private decodeContents;
}
export default PDFPageEmbedder;
