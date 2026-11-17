// Safe HTML sanitizer and plain-text / HTML conversion utilities for Rich Email Templates

const ALLOWED_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'span',
  'p',
  'div',
  'br',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'hr',
  'sub',
  'sup',
]);

const STRIP_COMPLETELY_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'svg',
  'math',
  'title',
  'xml',
]);

const ALLOWED_CSS_PROPS = new Set([
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
  'color',
  'background-color',
  'text-align',
  'line-height',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  'border',
  'border-collapse',
  'width',
  'vertical-align',
]);

const LEGACY_FONT_SIZE_TO_PT: Record<string, string> = {
  '1': '8pt',
  '2': '10pt',
  '3': '12pt',
  '4': '14pt',
  '5': '18pt',
  '6': '24pt',
  '7': '36pt',
};

export function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeInlineStyle(rawStyle: string | null): string {
  if (!rawStyle) return '';
  const cleanedDeclarations: string[] = [];
  const parts = rawStyle.split(';');
  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    let val = part.slice(colonIdx + 1).trim();
    if (!ALLOWED_CSS_PROPS.has(prop)) continue;
    if (!val) continue;
    const lowerVal = val.toLowerCase();
    if (
      lowerVal.includes('expression(') ||
      lowerVal.includes('javascript:') ||
      lowerVal.includes('vbscript:') ||
      lowerVal.includes('url(')
    ) {
      continue;
    }
    // Strip mso-* vendor extensions or quotes noise if any
    if (prop === 'font-family') {
      val = val.replace(/"/g, "'");
    }
    cleanedDeclarations.push(`${prop}: ${val}`);
  }
  return cleanedDeclarations.join('; ');
}

function sanitizeNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  // Handle Office namespace tags like <o:p>
  if (tag.includes(':')) {
    const frag = doc.createDocumentFragment();
    Array.from(el.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    });
    return frag;
  }

  if (STRIP_COMPLETELY_TAGS.has(tag)) {
    return null;
  }

  // Convert legacy <font face="..." size="..." color="..."> into <span style="...">
  if (tag === 'font') {
    const span = doc.createElement('span');
    const stylePieces: string[] = [];
    const face = el.getAttribute('face');
    const size = el.getAttribute('size');
    const color = el.getAttribute('color');
    const existingStyle = sanitizeInlineStyle(el.getAttribute('style'));
    if (face) stylePieces.push(`font-family: ${face.replace(/"/g, "'")}`);
    if (size && LEGACY_FONT_SIZE_TO_PT[size.trim()]) {
      stylePieces.push(`font-size: ${LEGACY_FONT_SIZE_TO_PT[size.trim()]}`);
    }
    if (color) stylePieces.push(`color: ${color}`);
    if (existingStyle) stylePieces.push(existingStyle);
    if (stylePieces.length > 0) {
      span.setAttribute('style', stylePieces.join('; '));
    }
    Array.from(el.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) span.appendChild(cleanChild);
    });
    return span;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    Array.from(el.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    });
    return frag;
  }

  const cleanEl = doc.createElement(tag);

  // Preserve safe inline styles
  const cleanStyle = sanitizeInlineStyle(el.getAttribute('style'));
  if (cleanStyle) {
    cleanEl.setAttribute('style', cleanStyle);
  } else if (tag === 'p' && el.className && el.className.toLowerCase().includes('msonormal')) {
    // Word/Outlook paragraphs use MsoNormal which has zero paragraph spacing by default
    cleanEl.setAttribute('style', 'margin: 0;');
  }

  if (tag === 'a') {
    const href = (el.getAttribute('href') || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      cleanEl.setAttribute('href', href);
      cleanEl.setAttribute('target', '_blank');
      cleanEl.setAttribute('rel', 'noopener noreferrer');
    }
  }

  if (tag === 'td' || tag === 'th') {
    const colspan = el.getAttribute('colspan');
    const rowspan = el.getAttribute('rowspan');
    if (colspan && /^\d+$/.test(colspan)) cleanEl.setAttribute('colspan', colspan);
    if (rowspan && /^\d+$/.test(rowspan)) cleanEl.setAttribute('rowspan', rowspan);
  }

  Array.from(el.childNodes).forEach((child) => {
    const cleanChild = sanitizeNode(child, doc);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  });

  return cleanEl;
}

export function sanitizeTemplateHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return rawHtml;
  }
  const parser = new DOMParser();
  const parsed = parser.parseFromString(rawHtml, 'text/html');
  const outDoc = document.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');

  Array.from(parsed.body.childNodes).forEach((child) => {
    const cleanChild = sanitizeNode(child, outDoc);
    if (cleanChild) container.appendChild(cleanChild);
  });

  return container.innerHTML;
}

export function plainTextToHtml(
  text: string,
  defaultFontFamily = 'Arial, sans-serif',
  defaultFontSize = '10pt'
): string {
  if (!text) return '';
  const escaped = escapeHtml(text).replace(/\r?\n/g, '<br>');
  return `<div style="font-family: ${defaultFontFamily}; font-size: ${defaultFontSize};">${escaped}</div>`;
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/g, '');
  }
  // Normalize block boundaries to newlines before parsing
  const prepared = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<\/td>/gi, '\t');
  const parser = new DOMParser();
  const doc = parser.parseFromString(prepared, 'text/html');
  return (doc.body.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function wrapEmailHtmlDocument(
  bodyHtml: string,
  defaultFontFamily = 'Arial, sans-serif',
  defaultFontSize = '10pt'
): string {
  const safeBody = sanitizeTemplateHtml(bodyHtml);
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<style>
  body { font-family: ${defaultFontFamily}; font-size: ${defaultFontSize}; color: #1e293b; margin: 12px; }
  p { margin: 0 0 6pt 0; }
</style>
</head>
<body style="font-family: ${defaultFontFamily}; font-size: ${defaultFontSize}; color: #1e293b;">
${safeBody}
</body>
</html>`;
}
