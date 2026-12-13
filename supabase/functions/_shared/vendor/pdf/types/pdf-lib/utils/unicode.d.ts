export declare const utf8Encode: (input: string, byteOrderMark?: boolean) => Uint8Array;
export declare const utf16Encode: (input: string, byteOrderMark?: boolean) => Uint16Array;
export declare const isWithinBMP: (codePoint: number) => boolean;
export declare const hasSurrogates: (codePoint: number) => boolean;
export declare const highSurrogate: (codePoint: number) => number;
export declare const lowSurrogate: (codePoint: number) => number;
export declare const utf16Decode: (input: Uint8Array, byteOrderMark?: boolean) => string;
export declare const hasUtf16BOM: (bytes: Uint8Array) => boolean;
