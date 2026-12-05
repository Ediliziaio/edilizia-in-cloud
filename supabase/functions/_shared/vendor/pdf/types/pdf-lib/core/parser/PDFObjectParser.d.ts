import { Position } from "../errors.d.ts";
import PDFArray from "../objects/PDFArray.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFNumber from "../objects/PDFNumber.d.ts";
import PDFObject from "../objects/PDFObject.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFStream from "../objects/PDFStream.d.ts";
import PDFString from "../objects/PDFString.d.ts";
import BaseParser from "./BaseParser.d.ts";
import ByteStream from "./ByteStream.d.ts";
import PDFContext from "../PDFContext.d.ts";
declare class PDFObjectParser extends BaseParser {
    static forBytes: (bytes: Uint8Array, context: PDFContext, capNumbers?: boolean | undefined) => PDFObjectParser;
    static forByteStream: (byteStream: ByteStream, context: PDFContext, capNumbers?: boolean) => PDFObjectParser;
    protected readonly context: PDFContext;
    constructor(byteStream: ByteStream, context: PDFContext, capNumbers?: boolean);
    parseObject(): PDFObject;
    protected parseNumberOrRef(): PDFNumber | PDFRef;
    protected parseHexString(): PDFHexString;
    protected parseString(): PDFString;
    protected parseName(): PDFName;
    protected parseArray(): PDFArray;
    protected parseDict(): PDFDict;
    protected parseDictOrStream(): PDFDict | PDFStream;
    protected findEndOfStreamFallback(startPos: Position): number;
}
export default PDFObjectParser;
