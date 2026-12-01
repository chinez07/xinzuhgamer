(function () {
  const labels = new Map([
    ['owner', 'Proprietário'],
    ['support', 'Suporte'],
    ['moderation', 'Moderação de anúncios'],
    ['identity', 'Verificação de identidade'],
    ['chatReview', 'Moderação de chat']
  ]);

  window.renderStaffBadges = function (container, roles) {
    const badges = [];
    for (const role of new Set(Array.isArray(roles) ? roles : [])) {
      if (!labels.has(role)) continue;
      const badge = document.createElement('span');
      badge.className = 'staff-badge';
      if (role === 'owner') badge.classList.add('staff-badge-owner');
      badge.textContent = labels.get(role);
      badges.push(badge);
    }
    container.replaceChildren(...badges);
    container.hidden = badges.length === 0;
  };
})();
