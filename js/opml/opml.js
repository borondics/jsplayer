// OPML import/export (the standard way to move subscriptions between podcast apps)
// plus full JSON backup of the user state.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function exportOpml(subs) {
  const lines = subs.map((s) => `    <outline type="rss" text="${esc(s.t)}" title="${esc(s.t)}" xmlUrl="${esc(s.u)}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>jsplayer subscriptions</title><dateCreated>${new Date().toUTCString()}</dateCreated></head>
  <body>
${lines.join('\n')}
  </body>
</opml>
`;
}

export function importOpml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Not a valid OPML file.');
  return Array.from(doc.getElementsByTagName('outline'))
    .map((o) => ({ u: o.getAttribute('xmlUrl') || o.getAttribute('xmlurl'), t: o.getAttribute('title') || o.getAttribute('text') || '' }))
    .filter((o) => o.u && /^https?:/i.test(o.u));
}

export function exportBackup(state) {
  return JSON.stringify({ app: 'jsplayer', exportedAt: new Date().toISOString(), state }, null, 2);
}

export function importBackup(text) {
  const data = JSON.parse(text);
  // 'podplayer' is this app's former name: backups made before the rename still restore.
  if (!['jsplayer', 'podplayer'].includes(data?.app) || !data.state) throw new Error('Not a jsplayer backup file.');
  return data.state;
}
