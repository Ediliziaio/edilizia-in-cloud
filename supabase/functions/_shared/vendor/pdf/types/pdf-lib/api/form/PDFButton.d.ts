import PDFDocument from "../PDFDocument.d.ts";
import PDFPage from "../PDFPage.d.ts";
import PDFFont from "../PDFFont.d.ts";
import PDFImage from "../PDFImage.d.ts";
import { ImageAlignment } from "../image/alignment.d.ts";
import { AppearanceProviderFor } from "./appearances.d.ts";
import PDFField, { FieldAppearanceOptions } from "./PDFField.d.ts";
import { PDFRef, PDFAcroPushButton } from "../../core/index.d.ts";
export default class PDFButton extends PDFField {
    static of: (acroPushButton: PDFAcroPushButton, ref: PDFRef, doc: PDFDocument) => PDFButton;
    readonly acroField: PDFAcroPushButton;
    private constructor();
    setImage(image: PDFImage, alignment?: ImageAlignment): void;
    setFontSize(fontSize: number): void;
    addToPage(text: string, page: PDFPage, options?: FieldAppearanceOptions): void;
    needsAppearancesUpdate(): boolean;
    defaultUpdateAppearances(font: PDFFont): void;
    updateAppearances(font: PDFFont, provider?: AppearanceProviderFor<PDFButton>): void;
    private updateWidgetAppearance;
}
