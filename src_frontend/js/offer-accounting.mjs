export function invoiceCollectionAmount(invoice) {
  if (invoice.offer) {
    return (invoice.offerPayments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  }
  return (invoice.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
}
