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

  root.ZuhStoreReportPolicy = {deadline,canReport};
  if (typeof module === 'object' && module.exports) module.exports = root.ZuhStoreReportPolicy;
})(globalThis);
