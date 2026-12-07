import PDFDict from "../objects/PDFDict.d.ts";
import PDFOperator from "../operators/PDFOperator.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFFlateStream from "./PDFFlateStream.d.ts";
declare class PDFContentStream extends PDFFlateStream {
    static of: (dict: PDFDict, operators: PDFOperator[], encode?: boolean) => PDFContentStream;
    private readonly operators;
    private constructor();
    push(...operators: PDFOperator[]): void;
    clone(context?: PDFContext): PDFContentStream;
    getContentsString(): string;
    getUnencodedContents(): Uint8Array;
    getUnencodedContentsSize(): number;
}
export default PDFContentStream;
