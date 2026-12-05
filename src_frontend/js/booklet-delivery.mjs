export function planBookletDelivery(data, changes, audit) {
  const updates = {};
  const stock = new Map();
  for (const { target, before, delivered } of changes) {
    const linked = target.kind === 'linked';
    const field = linked ? 'indivNotes' : 'items';
    const items = updates[field] ?? [...(data[field] || [])];
    const index = linked
      ? items.findIndex(item => item.noteId ? item.noteId === target.noteId : item.name === target.noteName)
      : target.itemIndex;
    const item = items[index];
    if (!linked && !item) throw new Error('الملزمة غير موجودة في الفاتورة.');
    if ((item?.delivered === true) !== before) {
      throw new Error('حالة التسليم اتغيرت من جهاز تاني. راجع ملف الطالب قبل الحفظ.');
    }
    const deferred = data.bookletStockDeducted === false || data.vipStockDeducted === false;
    const quantity = linked ? 1 : Math.max(1, Number(item?.quantity) || 1);
    const delta = delivered ? (deferred ? -quantity : 0) : Number(item?.deliveryStockQuantity ?? (deferred ? quantity : 0));
    const stockId = target.noteId || item?.id || item?.subscriptionId;
    if (delta && !stockId) throw new Error('معرّف مخزون الملزمة غير موجود.');
    if (delta) stock.set(stockId, (stock.get(stockId) || 0) + delta);
    const update = {
      ...item,
      ...(linked ? { noteId: target.noteId, name: target.noteName } : {}),
      delivered,
      ...(delivered ? { deliveredBy: audit.employeeName, deliveredAt: audit.date, deliveryStockQuantity: Math.abs(delta) } : {}),
      deliveryHistory: [...(item?.deliveryHistory || []), { ...audit, delivered, stockDelta: delta }]
    };
    if (index < 0) items.push(update);
    else items[index] = update;
    updates[field] = items;
  }
  return { updates, stock };
}
