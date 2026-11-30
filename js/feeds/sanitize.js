// Feed show notes are untrusted HTML. This turns them into a safe DocumentFragment
// using an allowlist: unknown tags are unwrapped, dangerous ones dropped, and only
// http(s)/mailto links survive. Never use innerHTML with feed content.

const ALLOWED = new Set(['P', 'BR', 'A', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'CODE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'SPAN', 'DIV']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON',
  'TEXTAREA', 'SELECT', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'LINK', 'META', 'IMG', 'VIDEO', 'AUDIO', 'SOURCE']);

function clean(node, out) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) { out.append(document.createTextNode(child.textContent)); continue; }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.tagName.toUpperCase();
    if (DROP.has(tag)) continue;
    if (!ALLOWED.has(tag)) { clean(child, out); continue; }
    const el = document.createElement(tag === 'H1' || tag === 'H2' ? 'H4' : tag);
    if (tag === 'A') {
      const href = child.getAttribute('href') || '';
      if (/^(https?:|mailto:)/i.test(href.trim())) {
        el.setAttribute('href', href.trim());
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer nofollow');
      }
    }
    clean(child, el);
    out.append(el);
  }
}

export function sanitizeHtml(html) {
  const frag = document.createDocumentFragment();
  if (!html) return frag;
  // If it's plain text, keep line breaks readable.
  // Real show notes have a closing tag or a <br>/<hr>/<img>; text like "a<b and b>c" has neither.
  const looksHtml = /<\/[a-z][a-z0-9]*\s*>|<(br|hr|img)\b[^<>]*>/i.test(html);
  const src = looksHtml ? html : html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  const doc = new DOMParser().parseFromString(src, 'text/html'); // inert: scripts never run here
  clean(doc.body, frag);
  return frag;
}

export function plainText(html, max = 200) {
  if (!html) return '';
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  body.querySelectorAll('script, style, noscript, template').forEach((n) => n.remove());
  const t = body.textContent.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
