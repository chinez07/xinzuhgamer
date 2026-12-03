(function () {
  'use strict';
  const query = document.getElementById('helpQuery');
  const form = document.getElementById('helpSearchForm');
  const topics = document.getElementById('helpTopics');
  const count = document.getElementById('helpResultCount');
  const empty = document.getElementById('helpNoResults');
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
  const articles = [...document.querySelectorAll('details[data-help-topic]')].map(element => ({
    element, text:normalize(element.textContent)
  }));
  let topic = '';

  function render() {
    const terms = normalize(query.value).trim().split(/\s+/).filter(Boolean);
    let results = 0;
    for (const {element,text} of articles) {
      const visible = (!topic || element.dataset.helpTopic === topic) && terms.every(term => text.includes(term));
      element.hidden = !visible;
      if (visible) results++;
    }
    empty.hidden = results !== 0;
    count.textContent = results + (results === 1 ? ' orientação' : ' orientações');
    for (const button of topics.querySelectorAll('[data-topic]')) {
      button.setAttribute('aria-pressed',String(button.dataset.topic === topic));
    }
  }

  function openLinkedArticle() {
    const target = articles.find(({element}) => '#' + element.id === location.hash)?.element;
    if (!target) return;
    if (target.hidden) {
      topic = '';
      query.value = '';
      render();
    }
    target.open = true;
  }

  topics.addEventListener('click', event => {
    const button = event.target.closest('[data-topic]');
    if (!button) return;
    topic = button.dataset.topic;
    render();
  });
  query.addEventListener('input',render);
  form.addEventListener('submit',event => event.preventDefault());
  document.getElementById('helpClear').onclick = () => {
    topic = '';
    query.value = '';
    render();
    query.focus();
  };
  window.addEventListener('hashchange',openLinkedArticle);
  topics.hidden = count.hidden = false;
  render();
  openLinkedArticle();
})();
