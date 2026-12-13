import PDFDict from "../objects/PDFDict.d.ts";
import PDFStream from "../objects/PDFStream.d.ts";
import { Cache } from "../../utils/index.d.ts";
declare class PDFFlateStream extends PDFStream {
    protected readonly contentsCache: Cache<Uint8Array>;
    protected readonly encode: boolean;
    constructor(dict: PDFDict, encode: boolean);
    computeContents: () => Uint8Array;
    getContents(): Uint8Array;
    getContentsSize(): number;
    getUnencodedContents(): Uint8Array;
}
export default PDFFlateStream;
