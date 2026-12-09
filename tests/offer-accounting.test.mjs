import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceCollectionAmount, normalizeOfferInstallment } from '../src_frontend/js/offer-accounting.mjs';

test('offer cash collection only includes recorded new payments', () => {
  assert.equal(invoiceCollectionAmount({
    offer: { price: 750, previousPaid: 600 },
    items: [{ price: 600 }, { price: 300 }],
    offerPayments: [{ amount: 150 }]
  }), 150);
});

test('paired offer invoices count the offer payment once', () => {
  const invoices = [
    { offer: { price: 500 }, offerPayments: [{ amount: 500 }] },
    { offer: { price: 500 }, offerPayments: [] }
  ];
  assert.equal(invoices.reduce((sum, invoice) => sum + invoiceCollectionAmount(invoice), 0), 500);
});

test('legacy non-offer closing keeps the existing item totals', () => {
  assert.equal(invoiceCollectionAmount({ items: [{ price: 600 }, { price: '300' }] }), 900);
});

test('offer with no recorded payment has no collection', () => {
  assert.equal(invoiceCollectionAmount({ offer: { price: 750 }, items: [{ price: 750 }] }), 0);
});

test('offer installment is normalized from the offer price', () => {
  assert.deepEqual(normalizeOfferInstallment('\u062a\u0642\u0633\u064a\u0637', 750, {
    total: '750',
    paid: '200',
    remaining: '550'
  }), {
    total: 750,
    paid: 200,
    remaining: 550,
    paidAll: false,
    paymentStatus: 'partial',
    payments: []
  });
});

test('offer installment rejects paid amount above the offer price', () => {
  assert.throws(
    () => normalizeOfferInstallment('\u062a\u0642\u0633\u064a\u0637', 750, { total: '750', paid: '800' }),
    /راجع/
  );
});
