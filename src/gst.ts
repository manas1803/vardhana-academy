// Prices include GST. Work in paise, with the percentage stored to two decimals.
function taxPaise(gross: number, rate: number) {
  const basisPoints = Math.round(rate * 100);
  return Math.round(gross * basisPoints / (10000 + basisPoints));
}

export function packageAmounts(fee: number, discount: number, rate: number) {
  const gross = Math.round(fee * 100) - Math.round(discount * 100);
  const tax = taxPaise(gross, rate);
  return {total: gross / 100, tax: tax / 100, subtotal: (gross - tax) / 100};
}

// Allocate the difference in cumulative tax to each payment. This avoids losing
// or gaining a paise when several installments settle a single receipt.
export function paymentAmounts(amount: number, alreadyPaid: number, rate: number) {
  const before = Math.round(alreadyPaid * 100);
  const paid = Math.round(amount * 100);
  const tax = taxPaise(before + paid, rate) - taxPaise(before, rate);
  return {tax: tax / 100, subtotal: (paid - tax) / 100};
}
