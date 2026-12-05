/**
 * Lightweight, XSS-safe Markdown & Table Renderer for Training Diary.
 *
 * Supports:
 * - Headings (#, ##, ###)
 * - GFM pipe tables (| Col 1 | Col 2 |)
 * - Unordered lists (- / *), Checklists (- [ ] / - [x]), Ordered lists (1.)
 * - Blockquotes (> ...)
 * - Horizontal rules (---)
 * - Inline: **bold**, *italic*, ++underline++, ~~strikethrough~~, `tag`
 */

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendHighlightedText(parent, text, query) {
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) {
    parent.appendChild(document.createTextNode(text));
    return;
  }
  const regex = new RegExp(`(${escapeRegExp(cleanQuery)})`, 'gi');
  const parts = text.split(regex);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      const mark = document.createElement('mark');
      mark.className = 'search-mark';
      mark.textContent = part;
      parent.appendChild(mark);
    } else {
      parent.appendChild(document.createTextNode(part));
    }
  }
}

/**
 * Render inline formatting safely into a parent DOM element.
 */
function appendInlineMarkdown(parent, text, query = '') {
  // Ordered token patterns: bold, underline, strike, inline code, italic
  const tokenRegex =
    /(\*\*[^*\n]+?\*\*|\+\+[^+\n]+?\+\+|~~[^~\n]+?~~|`[^`\n]+?`|\*[^*\n]+?\*)/g;

  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      appendHighlightedText(parent, text.slice(lastIndex, match.index), query);
    }

    const token = match[0];
    let node;
    let inner;

    if (token.startsWith('**') && token.endsWith('**')) {
      node = document.createElement('strong');
      inner = token.slice(2, -2);
    } else if (token.startsWith('++') && token.endsWith('++')) {
      node = document.createElement('u');
      inner = token.slice(2, -2);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      node = document.createElement('s');
      inner = token.slice(2, -2);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      node = document.createElement('span');
      node.className = 'md-inline-tag';
      inner = token.slice(1, -1);
      appendHighlightedText(node, inner, query);
      parent.appendChild(node);
      lastIndex = tokenRegex.lastIndex;
      continue;
    } else if (token.startsWith('*') && token.endsWith('*')) {
      node = document.createElement('em');
      inner = token.slice(1, -1);
    }

    if (node) {
      appendInlineMarkdown(node, inner, query);
      parent.appendChild(node);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    appendHighlightedText(parent, text.slice(lastIndex), query);
  }
}

function isTableSeparatorLine(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function isTableRowLine(line) {
  const trimmed = line.trim();
  return trimmed.includes('|') && splitTableRow(trimmed).length >= 1;
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

function parseAlignments(sepLine) {
  return splitTableRow(sepLine).map((cell) => {
    const t = cell.trim();
    if (t.startsWith(':') && t.endsWith(':')) return 'center';
    if (t.endsWith(':')) return 'right';
    return 'left';
  });
}

function isBlockStarter(lines, i) {
  const line = lines[i];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^#{1,3}\s+/.test(trimmed)) return true;
  if (/^([-*_])\1{2,}$/.test(trimmed)) return true;
  if (/^>\s?/.test(trimmed)) return true;
  if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) return true;
  if (/^[-*]\s+/.test(trimmed)) return true;
  if (/^\d+\.\s+/.test(trimmed)) return true;
  if (i + 1 < lines.length && isTableRowLine(line) && isTableSeparatorLine(lines[i + 1])) {
    return true;
  }
  return false;
}

/**
 * Render Markdown text safely into a container element.
 */
export function renderMarkdownToElement(container, markdownText, highlightQuery = '') {
  container.textContent = '';
  const raw = String(markdownText || '').replace(/\r\n?/g, '\n');
  if (!raw.trim()) return;

  const lines = raw.split('\n');
  const frag = document.createDocumentFragment();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      const hr = document.createElement('hr');
      hr.className = 'md-hr';
      frag.appendChild(hr);
      i++;
      continue;
    }

    // 2. Headings (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const h = document.createElement(`h${Math.min(level + 2, 5)}`);
      h.className = `md-h md-h${level}`;
      appendInlineMarkdown(h, headingMatch[2], highlightQuery);
      frag.appendChild(h);
      i++;
      continue;
    }

    // 3. Pipe Table
    if (i + 1 < lines.length && isTableRowLine(line) && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      const alignments = parseAlignments(lines[i + 1]);
      i += 2;

      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && isTableRowLine(lines[i])) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }

      const wrap = document.createElement('div');
      wrap.className = 'md-table-wrap';

      const table = document.createElement('table');
      table.className = 'md-table';

      const thead = document.createElement('thead');
      const headTr = document.createElement('tr');
      const colCount = Math.max(headers.length, ...bodyRows.map((r) => r.length));

      for (let c = 0; c < colCount; c++) {
        const th = document.createElement('th');
        if (alignments[c] && alignments[c] !== 'left') {
          th.style.textAlign = alignments[c];
        }
        appendInlineMarkdown(th, headers[c] || '', highlightQuery);
        headTr.appendChild(th);
      }
      thead.appendChild(headTr);
      table.appendChild(thead);

      if (bodyRows.length > 0) {
        const tbody = document.createElement('tbody');
        for (const row of bodyRows) {
          const tr = document.createElement('tr');
          for (let c = 0; c < colCount; c++) {
            const td = document.createElement('td');
            if (alignments[c] && alignments[c] !== 'left') {
              td.style.textAlign = alignments[c];
            }
            appendInlineMarkdown(td, row[c] || '', highlightQuery);
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
      }

      wrap.appendChild(table);
      frag.appendChild(wrap);
      continue;
    }

    // 4. Blockquote
    if (/^>\s?/.test(trimmed)) {
      const bq = document.createElement('blockquote');
      bq.className = 'md-quote';
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      quoteLines.forEach((ql, idx) => {
        if (idx > 0) bq.appendChild(document.createElement('br'));
        appendInlineMarkdown(bq, ql, highlightQuery);
      });
      frag.appendChild(bq);
      continue;
    }

    // 5. Checklist (- [ ] / - [x])
    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const ul = document.createElement('ul');
      ul.className = 'md-list md-checklist';
      while (i < lines.length && /^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trim())) {
        const m = lines[i].trim().match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
        const li = document.createElement('li');
        li.className = 'md-check-item';
        const checked = m[1].toLowerCase() === 'x';
        if (checked) li.classList.add('is-checked');

        const box = document.createElement('span');
        box.className = 'md-check-box';
        box.setAttribute('aria-hidden', 'true');
        box.textContent = checked ? '✓' : '';

        const textSpan = document.createElement('span');
        textSpan.className = 'md-check-text';
        appendInlineMarkdown(textSpan, m[2], highlightQuery);

        li.appendChild(box);
        li.appendChild(textSpan);
        ul.appendChild(li);
        i++;
      }
      frag.appendChild(ul);
      continue;
    }

    // 6. Unordered list (- / *)
    if (/^[-*]\s+/.test(trimmed)) {
      const ul = document.createElement('ul');
      ul.className = 'md-list';
      while (
        i < lines.length &&
        /^[-*]\s+/.test(lines[i].trim()) &&
        !/^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trim())
      ) {
        const li = document.createElement('li');
        appendInlineMarkdown(li, lines[i].trim().replace(/^[-*]\s+/, ''), highlightQuery);
        ul.appendChild(li);
        i++;
      }
      frag.appendChild(ul);
      continue;
    }

    // 7. Ordered list (1.)
    if (/^\d+\.\s+/.test(trimmed)) {
      const ol = document.createElement('ol');
      ol.className = 'md-list md-olist';
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const li = document.createElement('li');
        appendInlineMarkdown(li, lines[i].trim().replace(/^\d+\.\s+/, ''), highlightQuery);
        ol.appendChild(li);
        i++;
      }
      frag.appendChild(ol);
      continue;
    }

    // 8. Paragraph (preserve soft line breaks inside a paragraph)
    const p = document.createElement('p');
    p.className = 'md-p';
    const paraLines = [line];
    i++;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    paraLines.forEach((pl, idx) => {
      if (idx > 0) p.appendChild(document.createElement('br'));
      appendInlineMarkdown(p, pl, highlightQuery);
    });
    frag.appendChild(p);
  }

  container.appendChild(frag);
}

/**
 * Strip Markdown syntax cleanly for Compact mode 2-line previews.
 */
export function markdownToPlainExcerpt(markdownText) {
  const raw = String(markdownText || '').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const cleaned = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (/^([-*_])\1{2,}$/.test(trimmed)) continue;
    if (isTableSeparatorLine(trimmed)) continue;

    if (isTableRowLine(trimmed) && trimmed.includes('|')) {
      const cells = splitTableRow(trimmed).filter(Boolean);
      if (cells.length) cleaned.push(cells.join(' · '));
      continue;
    }

    let text = trimmed
      .replace(/^#{1,3}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^[-*]\s+\[[ xX]\]\s+/, '')
      .replace(/^[-*]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/\*\*([^*]+?)\*\*/g, '$1')
      .replace(/\+\+([^+]+?)\+\+/g, '$1')
      .replace(/~~([^~]+?)~~/g, '$1')
      .replace(/`([^`]+?)`/g, '$1')
      .replace(/\*([^*]+?)\*/g, '$1');

    if (text.trim()) cleaned.push(text.trim());
  }

  return cleaned.join(' — ');
}

/**
 * Detect whether a note contains a Markdown table.
 */
export function hasMarkdownTable(markdownText) {
  const lines = String(markdownText || '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    if (isTableRowLine(lines[i]) && isTableSeparatorLine(lines[i + 1])) {
      return true;
    }
  }
  return false;
}

/**
 * Build a clean GFM pipe table string from headers and rows.
 */
export function buildMarkdownTable(headers, rows) {
  const sanitize = (cell) => String(cell || '').replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim();
  const safeHeaders = headers.map((h, idx) => sanitize(h) || `Column ${idx + 1}`);
  const sep = safeHeaders.map(() => '---');

  const lines = [
    `| ${safeHeaders.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
  ];

  for (const row of rows) {
    const cells = safeHeaders.map((_, idx) => sanitize(row[idx] || ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }

  return lines.join('\n');
}
