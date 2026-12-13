import PDFDocument from "../PDFDocument.d.ts";
import PDFPage from "../PDFPage.d.ts";
import PDFField, { FieldAppearanceOptions } from "./PDFField.d.ts";
import { AppearanceProviderFor } from "./appearances.d.ts";
import { PDFRef, PDFAcroRadioButton } from "../../core/index.d.ts";
export default class PDFRadioGroup extends PDFField {
    static of: (acroRadioButton: PDFAcroRadioButton, ref: PDFRef, doc: PDFDocument) => PDFRadioGroup;
    readonly acroField: PDFAcroRadioButton;
    private constructor();
    getOptions(): string[];
    getSelected(): string | undefined;
    select(option: string): void;
    clear(): void;
    isOffToggleable(): boolean;
    enableOffToggling(): void;
    disableOffToggling(): void;
    isMutuallyExclusive(): boolean;
    enableMutualExclusion(): void;
    disableMutualExclusion(): void;
    addOptionToPage(option: string, page: PDFPage, options?: FieldAppearanceOptions): void;
    needsAppearancesUpdate(): boolean;
    defaultUpdateAppearances(): void;
    updateAppearances(provider?: AppearanceProviderFor<PDFRadioGroup>): void;
    private updateWidgetAppearance;
}
