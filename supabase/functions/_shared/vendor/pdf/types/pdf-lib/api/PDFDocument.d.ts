import PDFEmbeddedPage from "./PDFEmbeddedPage.d.ts";
import PDFFont from "./PDFFont.d.ts";
import PDFImage from "./PDFImage.d.ts";
import PDFPage from "./PDFPage.d.ts";
import PDFForm from "./form/PDFForm.d.ts";
import { StandardFonts } from "./StandardFonts.d.ts";
import { PageBoundingBox, PDFCatalog, PDFContext } from "../core/index.d.ts";
import { AttachmentOptions, SaveOptions, Base64SaveOptions, LoadOptions, CreateOptions, EmbedFontOptions, SetTitleOptions } from "./PDFDocumentOptions.d.ts";
import PDFRef from "../core/objects/PDFRef.d.ts";
import { Fontkit } from "../types/fontkit.d.ts";
import { TransformationMatrix } from "../types/matrix.d.ts";
export default class PDFDocument {
    static load(pdf: string | Uint8Array | ArrayBuffer, options?: LoadOptions): Promise<PDFDocument>;
    static create(options?: CreateOptions): Promise<PDFDocument>;
    readonly context: PDFContext;
    readonly catalog: PDFCatalog;
    readonly isEncrypted: boolean;
    defaultWordBreaks: string[];
    private fontkit?;
    private pageCount;
    private readonly pageCache;
    private readonly pageMap;
    private readonly formCache;
    private readonly fonts;
    private readonly images;
    private readonly embeddedPages;
    private readonly embeddedFiles;
    private readonly javaScripts;
    private constructor();
    registerFontkit(fontkit: Fontkit): void;
    getForm(): PDFForm;
    getTitle(): string | undefined;
    getAuthor(): string | undefined;
    getSubject(): string | undefined;
    getKeywords(): string | undefined;
    getCreator(): string | undefined;
    getProducer(): string | undefined;
    getCreationDate(): Date | undefined;
    getModificationDate(): Date | undefined;
    setTitle(title: string, options?: SetTitleOptions): void;
    setAuthor(author: string): void;
    setSubject(subject: string): void;
    setKeywords(keywords: string[]): void;
    setCreator(creator: string): void;
    setProducer(producer: string): void;
    setLanguage(language: string): void;
    setCreationDate(creationDate: Date): void;
    setModificationDate(modificationDate: Date): void;
    getPageCount(): number;
    getPages(): PDFPage[];
    getPage(index: number): PDFPage;
    getPageIndices(): number[];
    removePage(index: number): void;
    addPage(page?: PDFPage | [
        number,
        number
    ]): PDFPage;
    insertPage(index: number, page?: PDFPage | [
        number,
        number
    ]): PDFPage;
    copyPages(srcDoc: PDFDocument, indices: number[]): Promise<PDFPage[]>;
    copy(): Promise<PDFDocument>;
    addJavaScript(name: string, script: string): void;
    attach(attachment: string | Uint8Array | ArrayBuffer, name: string, options?: AttachmentOptions): Promise<void>;
    embedFont(font: StandardFonts | string | Uint8Array | ArrayBuffer, options?: EmbedFontOptions): Promise<PDFFont>;
    embedStandardFont(font: StandardFonts, customName?: string): PDFFont;
    embedJpg(jpg: string | Uint8Array | ArrayBuffer): Promise<PDFImage>;
    embedPng(png: string | Uint8Array | ArrayBuffer): Promise<PDFImage>;
    embedPdf(pdf: string | Uint8Array | ArrayBuffer | PDFDocument, indices?: number[]): Promise<PDFEmbeddedPage[]>;
    embedPage(page: PDFPage, boundingBox?: PageBoundingBox, transformationMatrix?: TransformationMatrix): Promise<PDFEmbeddedPage>;
    embedPages(pages: PDFPage[], boundingBoxes?: (PageBoundingBox | undefined)[], transformationMatrices?: (TransformationMatrix | undefined)[]): Promise<PDFEmbeddedPage[]>;
    flush(): Promise<void>;
    save(options?: SaveOptions): Promise<Uint8Array>;
    saveAsBase64(options?: Base64SaveOptions): Promise<string>;
    findPageForAnnotationRef(ref: PDFRef): PDFPage | undefined;
    private embedAll;
    private updateInfoDict;
    private getInfoDict;
    private assertFontkit;
    private computePages;
    private getOrCreateForm;
}
