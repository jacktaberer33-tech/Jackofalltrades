// Turns whatever is typed or pasted (Word, Google Docs, Medium, a website) into the few tags the blog uses.
// The database refuses anything outside this list, so keep it in step with blog_admin_save.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s: string) => esc(s).replace(/"/g, '&quot;');
const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|FIGURE|IMG|HR|PRE|TABLE|SECTION|ARTICLE|HEADER|FOOTER|MAIN)$/;
const SKIP = /^(SCRIPT|STYLE|HEAD|META|LINK|TITLE|TEMPLATE|IFRAME|NOSCRIPT|SVG|BUTTON|INPUT|TEXTAREA|SELECT)$/i;

const isBlock = (n: Node) => n instanceof HTMLElement && BLOCK.test(n.tagName);
const hasBlock = (n: Node): boolean => [...n.childNodes].some((c) => isBlock(c) || hasBlock(c));

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return esc((node.textContent ?? '').replace(/[\s\u00a0]+/g, ' '));
  if (!(node instanceof HTMLElement) || SKIP.test(node.tagName)) return '';
  if (node.tagName === 'BR') return '<br>';
  const inner = [...node.childNodes].map(inline).join('');
  if (!inner.replace(/<br>/g, '').trim()) return inner;
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    return /^(https?:\/\/|mailto:)/i.test(href) ? `<a href="${attr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
  }
  // Google Docs wraps everything in a <b> that isn't bold, and marks real bold with styles.
  const weight = node.style.fontWeight;
  const heavy = weight === 'bold' || Number(weight) >= 600;
  const bold = weight ? heavy : /^(B|STRONG)$/.test(node.tagName);
  const italic = node.style.fontStyle ? node.style.fontStyle === 'italic' : /^(I|EM)$/.test(node.tagName);
  let out = inner;
  if (italic && !node.parentElement?.closest('em, i')) out = `<em>${out}</em>`;
  if (bold && !node.parentElement?.closest('strong, h1, h2, h3, h4, h5, h6')) out = `<strong>${out}</strong>`;
  return out;
}

const wrap = (tag: string, html: string) => {
  const t = html.replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
  return t ? `<${tag}>${t}</${tag}>` : '';
};

function picture(img: HTMLElement): string {
  const src = img.getAttribute('src') ?? '';
  return /^https:\/\//i.test(src) ? `<img src="${attr(src)}" alt="${attr(img.getAttribute('alt') ?? '')}" loading="lazy">` : '';
}

function blocks(parent: Node): string {
  let out = '';
  let run = '';
  const flush = () => {
    // Two line breaks in a row is a new paragraph.
    out += run.split(/(?:\s*<br>\s*){2,}/).map((r) => wrap('p', r)).join('');
    run = '';
  };
  for (const n of parent.childNodes) {
    if (!(n instanceof HTMLElement)) { run += inline(n); continue; }
    if (SKIP.test(n.tagName)) continue;
    if (!isBlock(n)) {
      if (hasBlock(n)) { flush(); out += blocks(n); } else run += inline(n);
      continue;
    }
    flush();
    const t = n.tagName;
    if (t === 'HR') out += '<hr>';
    else if (t === 'IMG') { const pic = picture(n); if (pic) out += `<figure>${pic}</figure>`; }
    else if (t === 'FIGURE') {
      const img = n.querySelector('img');
      const pic = img ? picture(img) : '';
      const cap = n.querySelector('figcaption');
      out += pic ? `<figure>${pic}${cap ? wrap('figcaption', inline(cap)) : ''}</figure>` : img ? '' : blocks(n);
    } else if (t === 'UL' || t === 'OL') {
      const items = [...n.querySelectorAll('li')].map((li) => {
        const own = [...li.childNodes].filter((c) => !(c instanceof HTMLElement && /^(UL|OL)$/.test(c.tagName)));
        return wrap('li', own.map(inline).join(''));
      }).join('');
      if (items) out += `<${t.toLowerCase()}>${items}</${t.toLowerCase()}>`;
    } else if (/^H[1-6]$/.test(t)) out += wrap(t === 'H1' || t === 'H2' ? 'h2' : 'h3', inline(n));
    else if (t === 'BLOCKQUOTE') out += wrap('blockquote', hasBlock(n) ? blocks(n) : inline(n));
    else if (t === 'PRE') { const s = (n.textContent ?? '').trim(); if (s) out += `<pre>${esc(s)}</pre>`; }
    else if (hasBlock(n)) out += blocks(n);
    else run += inline(n);
    flush();
  }
  flush();
  return out;
}

export const tidy = (root: Node) => blocks(root).replace(/^(<hr>)+|(<hr>)+$/g, '');
export const tidyHtml = (html: string) => tidy(new DOMParser().parseFromString(html, 'text/html').body);
export const tidyText = (text: string) =>
  text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => wrap('p', esc(p.trim()).replace(/\n/g, '<br>'))).join('');

const upTo = (text: string, max: number) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.\-\u2013\u2014\s]+$/, '')}\u2026`;
};

/** The card text, the email intro and the word count, worked out from the post itself. */
export function summarise(html: string) {
  const body = new DOMParser().parseFromString(html.replace(/<br>/g, ' ').replace(/<\/(p|h2|h3|li|blockquote|figcaption)>/g, ' $&'), 'text/html').body;
  const flat = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const lead = [...body.querySelectorAll('p')].map(flat).filter((t) => t.length > 1)
    .map((t) => (/[.!?\u2026:;,"'\u2019\u201d)\u2014-]$/.test(t) ? t : `${t}.`)).join(' ');
  return { excerpt: upTo(lead, 220), intro: upTo(lead, 480), words: flat(body).split(' ').filter(Boolean).length };
}

/** Shrinks a photo before upload. Redrawing it also drops hidden details such as where it was taken. */
export async function shrinkPicture(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No picture'))), 'image/jpeg', 0.85));
}
