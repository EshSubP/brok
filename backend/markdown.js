// Turns a reply's markdown into HTML. Kept apart from the page so it can be tested without one.
(() => {
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function md(src) {
    const blocks = [], keep = h => '\u0000' + (blocks.push(h) - 1) + '\u0000';
    let s = String(src || '').replace(/\r/g, '');
    s = s.replace(/```([\w+-]*)\n?([\s\S]*?)(```|$)/g, (_, l, code) => keep(`<pre><button class="copy">Copy</button><code>${esc(code.replace(/\n$/, ''))}</code></pre>`));
    const inline = t => {
      const codes = []; t = t.replace(/`([^`\n]+)`/g, (_, c) => '\u0001' + (codes.push(c) - 1) + '\u0001');
      t = esc(t)
        .replace(/!\[([^\]]*)\]\((\S+?)\)/g, (_, alt, u) => `<img class="img" src="${u}" alt="${alt}">`)
        .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>')
        .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, '$1<a href="$2" target="_blank">$2</a>')
        .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
        .replace(/~~([^~]+)~~/g, '<s>$1</s>');
      return t.replace(/\u0001(\d+)\u0001/g, (_, i) => { const c = codes[i]; return /^(~|\/Users\/|\/tmp\/|\/private\/)\S+$/.test(c) || (/^[\w.@~-][\w./@~+-]*$/.test(c) && /\.[a-z0-9]{1,5}$/i.test(c) && (c.includes('/') || /\.(mp4|mov|webm|gif|png|jpe?g|webp|svg|pdf|md|txt|csv|json|html?|docx?|xlsx?|pptx?|mp3|wav|m4a|zip|mjs|js|ts|py)$/i.test(c))) ? `<code class="path" data-path="${esc(c)}">${esc(c)}</code>` : `<code>${esc(c)}</code>`; });
    };
    const lines = s.split('\n'), out = []; let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^\u0000\d+\u0000$/.test(l.trim())) { out.push(l.trim()); i++; continue; }
      if (!l.trim()) { i++; continue; }
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++; continue; }
      if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
      if (/^\|.*\|\s*$/.test(l) && /^\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const h = cells(l); i += 2; const body = [];
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(cells(lines[i++]));
        out.push(`<table><tr>${h.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`); continue;
      }
      if (/^>\s?/.test(l)) { const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`); continue; }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
        const ordered = /^\s*\d/.test(l), items = [];
        while (i < lines.length && (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          if (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '').replace(/^\[ \]\s/, '☐ ').replace(/^\[x\]\s/i, '☑ '));
          else items[items.length - 1] += ' ' + lines[i].trim();
          i++;
        }
        out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\s*([-*+]|\d+[.)])\s+|\u0000\d+\u0000$)/.test(lines[i]) && !/^\|.*\|\s*$/.test(lines[i])) para.push(lines[i++]);
      if (!para.length) { out.push(`<p>${inline(lines[i++])}</p>`); continue; }
      out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    }
    return out.join('').replace(/\u0000(\d+)\u0000/g, (_, n) => blocks[n]);
  }
  // Where a growing text can be split so that md(text) is md(before) + md(after): just after its last blank line
  // outside a code fence. A streaming reply only grows at its end, so the part before stays as it is.
  function cut(t) {
    const fence = /```[\w+-]*\n?[\s\S]*?(```|$)/g, closed = [];
    let end = t.length, m, at = 0;
    while ((m = fence.exec(t))) { if (!m[1]) { end = m.index; break; } closed.push([m.index, fence.lastIndex]); }
    const blank = /\n[^\S\n]*\n/g;
    for (let j = 0; (m = blank.exec(t)) && blank.lastIndex <= end;) {
      while (closed[j] && closed[j][1] <= m.index) j++;
      if (!closed[j] || closed[j][0] > m.index) at = blank.lastIndex;
    }
    return at;
  }
  window.BrokMarkdown = { md, cut };
})();
