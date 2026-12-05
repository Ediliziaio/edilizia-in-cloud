import PDFArray from "../objects/PDFArray.d.ts";
import PDFBool from "../objects/PDFBool.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFNumber from "../objects/PDFNumber.d.ts";
import PDFContext from "../PDFContext.d.ts";
export declare enum NonFullScreenPageMode {
    UseNone = "UseNone",
    UseOutlines = "UseOutlines",
    UseThumbs = "UseThumbs",
    UseOC = "UseOC"
}
export declare enum ReadingDirection {
    L2R = "L2R",
    R2L = "R2L"
}
export declare enum PrintScaling {
    None = "None",
    AppDefault = "AppDefault"
}
export declare enum Duplex {
    Simplex = "Simplex",
    DuplexFlipShortEdge = "DuplexFlipShortEdge",
    DuplexFlipLongEdge = "DuplexFlipLongEdge"
}
declare type BoolViewerPrefKey = 'HideToolbar' | 'HideMenubar' | 'HideWindowUI' | 'FitWindow' | 'CenterWindow' | 'DisplayDocTitle' | 'PickTrayByPDFSize';
declare type NameViewerPrefKey = 'NonFullScreenPageMode' | 'Direction' | 'PrintScaling' | 'Duplex';
interface PageRange {
    start: number;
    end: number;
}
declare class ViewerPreferences {
    readonly dict: PDFDict;
    static fromDict: (dict: PDFDict) => ViewerPreferences;
    static create: (context: PDFContext) => ViewerPreferences;
    protected constructor(dict: PDFDict);
    protected lookupBool(key: BoolViewerPrefKey): PDFBool | undefined;
    protected lookupName(key: NameViewerPrefKey): PDFName | undefined;
    HideToolbar(): PDFBool | undefined;
    HideMenubar(): PDFBool | undefined;
    HideWindowUI(): PDFBool | undefined;
    FitWindow(): PDFBool | undefined;
    CenterWindow(): PDFBool | undefined;
    DisplayDocTitle(): PDFBool | undefined;
    NonFullScreenPageMode(): PDFName | undefined;
    Direction(): PDFName | undefined;
    PrintScaling(): PDFName | undefined;
    Duplex(): PDFName | undefined;
    PickTrayByPDFSize(): PDFBool | undefined;
    PrintPageRange(): PDFArray | undefined;
    NumCopies(): PDFNumber | undefined;
    getHideToolbar(): boolean;
    getHideMenubar(): boolean;
    getHideWindowUI(): boolean;
    getFitWindow(): boolean;
    getCenterWindow(): boolean;
    getDisplayDocTitle(): boolean;
    getNonFullScreenPageMode(): NonFullScreenPageMode;
    getReadingDirection(): ReadingDirection;
    getPrintScaling(): PrintScaling;
    getDuplex(): Duplex | undefined;
    getPickTrayByPDFSize(): boolean | undefined;
    getPrintPageRange(): PageRange[];
    getNumCopies(): number;
    setHideToolbar(hideToolbar: boolean): void;
    setHideMenubar(hideMenubar: boolean): void;
    setHideWindowUI(hideWindowUI: boolean): void;
    setFitWindow(fitWindow: boolean): void;
    setCenterWindow(centerWindow: boolean): void;
    setDisplayDocTitle(displayTitle: boolean): void;
    setNonFullScreenPageMode(nonFullScreenPageMode: NonFullScreenPageMode): void;
    setReadingDirection(readingDirection: ReadingDirection): void;
    setPrintScaling(printScaling: PrintScaling): void;
    setDuplex(duplex: Duplex): void;
    setPickTrayByPDFSize(pickTrayByPDFSize: boolean): void;
    setPrintPageRange(printPageRange: PageRange[] | PageRange): void;
    setNumCopies(numCopies: number): void;
}
export default ViewerPreferences;
