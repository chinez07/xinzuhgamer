(function (root) {
  const reportPeriodMs = 30 * 86400000;

  function deadline(order) {
    if (Number.isSafeInteger(order?.completedAtMs) && order.completedAtMs > 0) return order.completedAtMs + reportPeriodMs;
    return order?.status === 'concluido' ? 0 : null;
  }

  function canReport(order, now = Date.now()) {
    const end = deadline(order);
    return !!order && (end === null || now < end);
  }

  function mediationOpensAt(order) {
    if (!Number.isSafeInteger(order?.paidAtMs) || order.paidAtMs <= 0) return null;
    return order.paidAtMs + (order.vipPlan === 'priority' ? 10 : 24) * 3600000;
  }

  function visibleOrderStatus(order, now = Date.now()) {
    const expiresAt = Number(order?.paymentExpiresAtMs);
    return order?.status === 'aguardando_pagamento' && order.mpPaymentId &&
      Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt <= now ? 'expirado' : order?.status;
  }

  function deliveryHours(value) {
    return [1, 24, 72].includes(value) ? value : null;
  }

  function priorityFeeCents(subtotalCents) {
    return Math.min(490, Math.max(1, Math.round(subtotalCents * 199 / 10000)));
  }

  function deliveryLate(order, now = Date.now()) {
    return order?.paymentVerified === true && ['pago','em_entrega'].includes(order.status) &&
      Number.isSafeInteger(order.deliveryDueAtMs) && order.deliveryDueAtMs > 0 && now >= order.deliveryDueAtMs;
  }

  function sellerRelease(order, wallet, now = Date.now()) {
    const item=wallet?.securePendingItems?.find(entry=>(entry.orderId||entry.code)===order.code);
    const releaseAt=item?.releaseAtMs||order.releaseEarliestAtMs||(order.paidAtMs?order.paidAtMs+10*86400000:0);
    const awaitingReceipt=order.status!=='concluido';
    let status='updating';
    if (order.supportOpenId||wallet?.supportHoldTickets?.length||wallet?.securityHold) status='review';
    else if (item?.released) status='released';
    else if (awaitingReceipt) status='receipt';
    else if (releaseAt>now) status='protection';
    return {status,releaseAt};
  }

  root.ZuhStoreReportPolicy = {deadline,canReport,mediationOpensAt,visibleOrderStatus,deliveryHours,priorityFeeCents,deliveryLate,sellerRelease};
  if (typeof module === 'object' && module.exports) module.exports = root.ZuhStoreReportPolicy;
})(globalThis);
