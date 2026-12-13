declare const compressedJsonForFontName: {
    'Courier': string;
    'Courier-Bold': string;
    'Courier-Oblique': string;
    'Courier-BoldOblique': string;
    'Helvetica': string;
    'Helvetica-Bold': string;
    'Helvetica-Oblique': string;
    'Helvetica-BoldOblique': string;
    'Times-Roman': string;
    'Times-Bold': string;
    'Times-Italic': string;
    'Times-BoldItalic': string;
    'Symbol': string;
    'ZapfDingbats': string;
};
export declare enum FontNames {
    Courier = "Courier",
    CourierBold = "Courier-Bold",
    CourierOblique = "Courier-Oblique",
    CourierBoldOblique = "Courier-BoldOblique",
    Helvetica = "Helvetica",
    HelveticaBold = "Helvetica-Bold",
    HelveticaOblique = "Helvetica-Oblique",
    HelveticaBoldOblique = "Helvetica-BoldOblique",
    TimesRoman = "Times-Roman",
    TimesRomanBold = "Times-Bold",
    TimesRomanItalic = "Times-Italic",
    TimesRomanBoldItalic = "Times-BoldItalic",
    Symbol = "Symbol",
    ZapfDingbats = "ZapfDingbats"
}
export declare type IFontNames = FontNames | keyof typeof compressedJsonForFontName;
export interface ICharMetrics {
    WX: number;
    N: string;
}
export declare type IKernPair = [
    string,
    string,
    number
];
export declare class Font {
    static load: (fontName: IFontNames) => Font;
    Comment: string;
    FontName: string;
    FullName: string;
    FamilyName: string;
    Weight: string;
    CharacterSet: string;
    Version: string;
    Notice: string;
    EncodingScheme: string;
    ItalicAngle: number;
    UnderlinePosition: number;
    UnderlineThickness: number;
    CapHeight: number | void;
    XHeight: number | void;
    Ascender: number | void;
    Descender: number | void;
    StdHW: number;
    StdVW: number;
    IsFixedPitch: boolean;
    FontBBox: [
        number,
        number,
        number,
        number
    ];
    CharMetrics: ICharMetrics[];
    KernPairs: IKernPair[];
    private CharWidths;
    private KernPairXAmounts;
    private constructor();
    getWidthOfGlyph: (glyphName: string) => number | void;
    getXAxisKerningForPair: (leftGlyphName: string, rightGlyphName: string) => number | void;
}
export {};
