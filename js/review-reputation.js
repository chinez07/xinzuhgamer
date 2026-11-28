(function (root) {
  function sentiment(review) {
    const stars = Number(review.stars);
    if (stars === 4 || stars === 5) return 'positive';
    if (stars === 1 || stars === 2) return 'negative';
    if (stars === 3) return 'neutral';
    return '';
  }

  function summarize(reviews) {
    const counts = {positive: 0, negative: 0, neutral: 0};
    for (const review of reviews) {
      const vote = sentiment(review);
      if (vote) counts[vote]++;
    }
    const total = counts.positive + counts.negative + counts.neutral;
    const votes = counts.positive + counts.negative;
    return {...counts, total, percentage: votes ? Math.round(100 * counts.positive / votes) : null};
  }

  function badge(review) {
    switch (sentiment(review)) {
      case 'positive': return '<span class="review-vote review-vote-positive">👍 Positiva</span>';
      case 'negative': return '<span class="review-vote review-vote-negative">👎 Negativa</span>';
      case 'neutral': return '<span class="review-vote">Neutra</span>';
      default: return '';
    }
  }

  function notification(reviewNotification) {
    if (reviewNotification.title !== 'Nova avaliação') return reviewNotification.body;
    const match = /^([1-5]) estrelas$/.exec(reviewNotification.body);
    if (!match) return reviewNotification.body;
    switch (sentiment({stars: match[1]})) {
      case 'positive': return '👍 Avaliação positiva';
      case 'negative': return '👎 Avaliação negativa';
      case 'neutral': return 'Avaliação neutra';
    }
  }

  const reputation = {sentiment, summarize, badge, notification};
  if (typeof module === 'object' && module.exports) module.exports = reputation;
  else root.ReviewReputation = reputation;
})(globalThis);
