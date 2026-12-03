(function (root) {
  'use strict';

  function pendingLabel(ad, now = Date.now()) {
    const active = [ad.moderationAutoProgress, ad.moderationManualProgress].some(progress =>
      progress && progress.revision === (ad.moderationRevision || '') && Number(progress.untilMs) > now);
    return active ? 'Em revisão' : 'Em fila';
  }

  const api = {pendingLabel};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZuhAdReviewStatus = api;
})(globalThis);
