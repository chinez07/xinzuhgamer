(function () {
  const auth = firebase.auth();
  let revision = 0;

  async function getAccess(user) {
    if (typeof bloxzuhMarketApi === 'function') return bloxzuhMarketApi('/market/staff/me');
    const response = await fetch('https://bloxzuh-pix.hskkaj48.workers.dev/market/staff/me', {
      headers: { Authorization: 'Bearer ' + await user.getIdToken() }
    });
    if (!response.ok) throw new Error('Acessos indisponíveis.');
    return response.json();
  }

  async function refresh() {
    const request = ++revision;
    const links = document.querySelectorAll('[data-staff-entry]');
    links.forEach(link => {link.hidden = true;});
    const user = auth.currentUser;
    if (!user || !links.length) return;

    try {
      const access = await getAccess(user);
      if (request !== revision || auth.currentUser?.uid !== user.uid) return;
      if (access.owner === true || access.support === true || access.moderation === true || access.identity === true || access.chatReview === true) {
        links.forEach(link => {link.hidden = false;});
      }
    } catch {
      // The shortcut stays hidden until the server confirms access.
    }
  }

  auth.onAuthStateChanged(refresh);
  window.refreshStaffAccessLink = refresh;
})();
