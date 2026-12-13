import PDFDocument from "../PDFDocument.d.ts";
import PDFPage from "../PDFPage.d.ts";
import { AppearanceProviderFor } from "./appearances.d.ts";
import PDFField, { FieldAppearanceOptions } from "./PDFField.d.ts";
import { PDFRef, PDFAcroCheckBox } from "../../core/index.d.ts";
export default class PDFCheckBox extends PDFField {
    static of: (acroCheckBox: PDFAcroCheckBox, ref: PDFRef, doc: PDFDocument) => PDFCheckBox;
    readonly acroField: PDFAcroCheckBox;
    private constructor();
    check(): void;
    uncheck(): void;
    isChecked(): boolean;
    addToPage(page: PDFPage, options?: FieldAppearanceOptions): void;
    needsAppearancesUpdate(): boolean;
    defaultUpdateAppearances(): void;
    updateAppearances(provider?: AppearanceProviderFor<PDFCheckBox>): void;
    private updateWidgetAppearance;
}
