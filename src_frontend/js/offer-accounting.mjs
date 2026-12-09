export function invoiceCollectionAmount(invoice) {
  if (invoice.offer) {
    return (invoice.offerPayments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  }
  return (invoice.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
}

export function normalizeOfferInstallment(payment, offerPrice, installment) {
  if (payment !== '\u062a\u0642\u0633\u064a\u0637') return null;

  const total = Number(offerPrice);
  const enteredTotal = Number(installment?.total);
  const paid = Number(installment?.paid || 0);
  if (!Number.isFinite(total) || total < 0
      || !Number.isFinite(enteredTotal) || enteredTotal !== total
      || !Number.isFinite(paid) || paid < 0 || paid > total) {
    throw new Error('راجع إجمالي العرض والمبلغ المدفوع للتقسيط.');
  }

  const remaining = Number((total - paid).toFixed(2));
  return {
    total,
    paid,
    remaining,
    paidAll: remaining === 0,
    paymentStatus: remaining === 0 ? 'paid' : 'partial',
    payments: []
  };
}
