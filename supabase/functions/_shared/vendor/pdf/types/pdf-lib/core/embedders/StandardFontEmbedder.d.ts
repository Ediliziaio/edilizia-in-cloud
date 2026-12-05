import { Font, FontNames, EncodingType } from '../../../standard-fonts/index.d.ts';
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
export interface Glyph {
    code: number;
    name: string;
}
declare class StandardFontEmbedder {
    static for: (fontName: FontNames, customName?: string | undefined) => StandardFontEmbedder;
    readonly font: Font;
    readonly encoding: EncodingType;
    readonly fontName: string;
    readonly customName: string | undefined;
    private constructor();
    encodeText(text: string): PDFHexString;
    widthOfTextAtSize(text: string, size: number): number;
    heightOfFontAtSize(size: number, options?: {
        descender?: boolean;
    }): number;
    sizeOfFontAtHeight(height: number): number;
    embedIntoContext(context: PDFContext, ref?: PDFRef): PDFRef;
    private widthOfGlyph;
    private encodeTextAsGlyphs;
}
export default StandardFontEmbedder;
