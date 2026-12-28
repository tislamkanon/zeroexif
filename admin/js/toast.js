// Replaces the old toast: an icon that matches the message, a short title and the text.
(function () {
  const TITLE = { success: 'Done', error: 'Something went wrong', warning: 'Check this', info: 'Heads up' };
  const ICON = { success: 'check-circle', error: 'warning-circle', warning: 'warning', info: 'info' };
  // Success and info messages get an icon for what happened
  const BY_TEXT = [[/copied/i, 'copy'], [/reply|sent to user/i, 'chat-circle-text'], [/ticket/i, 'headset'], [/reset|email/i, 'envelope-simple'],
    [/delet|remov/i, 'trash'], [/code/i, 'ticket'], [/pric/i, 'tag'], [/task/i, 'briefcase'], [/post|draft|publish/i, 'article'], [/role|staff|account/i, 'user']];
  // Colour follows the action
  const COLOR = { trash: '#e5390f', ticket: '#16a34a', 'check-circle': '#16a34a', copy: '#7c3aed', 'chat-circle-text': '#0d9488', 'envelope-simple': '#2563eb',
    headset: '#0ea5e9', tag: '#2563eb', briefcase: '#d97706', article: '#db2777', user: '#4f46e5' };
  window.showToast = (message, type = 'info') => {
    const box = document.getElementById('toast-container');
    if (!box) return;
    const kind = ICON[type] ? type : 'info';
    const icon = (kind === 'success' || kind === 'info') && BY_TEXT.find(([r]) => r.test(message))?.[1] || ICON[kind];
    const el = document.createElement('div');
    el.className = `zx-toast ${kind}`;
    // Errors and warnings keep red and orange. Deleting and deactivating are red, creating is green.
    if (kind === 'success' || kind === 'info') {
      const color = /delet|remov|deactivat/i.test(message) ? '#e5390f' : /creat|added|resumed/i.test(message) ? '#16a34a' : /saved|updated/i.test(message) ? '#2563eb' : COLOR[icon];
      if (color) el.style.setProperty('--c', color, 'important');
    }
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.innerHTML = `<i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/${icon}.svg)"></i><div><b>${TITLE[kind]}</b><span></span></div>`;
    el.querySelector('span').textContent = message;
    box.append(el);
    setTimeout(() => el.remove(), 3500);
  };
})();