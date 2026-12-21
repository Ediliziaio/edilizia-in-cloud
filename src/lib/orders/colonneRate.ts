import type { Installment } from "../orderUtils";
import { indiceSaldoFinale } from "./saldoFinale";

/** Map installments array to legacy order columns for backward compatibility */
export function installmentsToLegacyColumns(installments: Installment[]) {
  const deposits = installments.filter(i => i.type === 'deposit').sort((a, b) => a.position - b.position);
  // Il saldo è l'ultima rata «balance»: le precedenti sono SAL intermedi (vedi saldoFinale.ts).
  const balance = installments[indiceSaldoFinale(installments)];
  const financing = installments.find(i => i.type === 'financing');

  return {
    deposit_amount: deposits[0]?.amount || 0,
    deposit_paid: deposits[0]?.is_paid || false,
    deposit_paid_date: deposits[0]?.paid_date || null,
    deposit_expected_date: deposits[0]?.expected_date || null,
    deposit_2_amount: deposits[1]?.amount || 0,
    deposit_2_paid: deposits[1]?.is_paid || false,
    deposit_2_paid_date: deposits[1]?.paid_date || null,
    deposit_2_expected_date: deposits[1]?.expected_date || null,
    balance_amount: balance?.amount || 0,
    balance_paid: balance?.is_paid || false,
    balance_paid_date: balance?.paid_date || null,
    balance_expected_date: balance?.expected_date || null,
    financing_amount: financing?.amount || 0,
    financing_paid: financing?.is_paid || false,
    financing_paid_date: financing?.paid_date || null,
    financing_expected_date: financing?.expected_date || null,
  };
}
