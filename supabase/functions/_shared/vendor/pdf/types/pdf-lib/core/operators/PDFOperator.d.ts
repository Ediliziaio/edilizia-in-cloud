import PDFArray from "../objects/PDFArray.d.ts";
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFNumber from "../objects/PDFNumber.d.ts";
import PDFString from "../objects/PDFString.d.ts";
import PDFOperatorNames from "./PDFOperatorNames.d.ts";
import PDFContext from "../PDFContext.d.ts";
export declare type PDFOperatorArg = string | PDFName | PDFArray | PDFNumber | PDFString | PDFHexString;
declare class PDFOperator {
    static of: (name: PDFOperatorNames, args?: PDFOperatorArg[] | undefined) => PDFOperator;
    private readonly name;
    private readonly args;
    private constructor();
    clone(context?: PDFContext): PDFOperator;
    toString(): string;
    sizeInBytes(): number;
    copyBytesInto(buffer: Uint8Array, offset: number): number;
}
export default PDFOperator;
