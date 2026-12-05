import assert from 'node:assert/strict';
import test from 'node:test';
import { planBookletDelivery } from '../src_frontend/js/booklet-delivery.mjs';

const audit = { employeeId: 'employee', employeeName: 'أحمد', date: new Date(), reason: '' };

test('keeps all changes to the same invoice and combines stock quantities', () => {
  const data = { bookletStockDeducted: false, items: [{ id: 'booklet' }, { id: 'booklet', quantity: 2 }] };
  const changes = [0, 1].map(itemIndex => ({ target: { kind: 'item', itemIndex }, before: false, delivered: true }));
  const result = planBookletDelivery(data, changes, audit);
  assert.equal(result.stock.get('booklet'), -3);
  assert.deepEqual(result.updates.items.map(item => item.deliveredBy), ['أحمد', 'أحمد']);
  assert.equal(data.items[0].delivered, undefined);
});

test('leaves existing inventory alone when stock was already deducted', () => {
  const result = planBookletDelivery({}, [{
    target: { kind: 'linked', noteId: 'booklet', noteName: 'ملزمة' }, before: false, delivered: true
  }], audit);
  assert.equal(result.stock.size, 0);
  assert.equal(result.updates.indivNotes[0].deliveryStockQuantity, 0);
});

test('a reversal restores the recorded amount and keeps the prior audit history', () => {
  const item = { id: 'booklet', delivered: true, deliveryStockQuantity: 2, deliveryHistory: [audit] };
  const result = planBookletDelivery({ items: [item] }, [{
    target: { kind: 'item', itemIndex: 0 }, before: true, delivered: false
  }], { ...audit, reason: 'تصحيح' });
  assert.equal(result.stock.get('booklet'), 2);
  assert.equal(result.updates.items[0].deliveryHistory[1].reason, 'تصحيح');
});

test('rejects a selection that conflicts with a newer delivery', () => {
  assert.throws(() => planBookletDelivery({ items: [{ delivered: true }] }, [{
    target: { kind: 'item', itemIndex: 0 }, before: false, delivered: true
  }], audit), /اتغيرت/);
});
