// Self Pay Estimate fill engine. Works in browser (window.JSZip) and Node (require('jszip')).
// Fills a SERVPRO estimate template (.docx or .dotx) by cloning its own Word XML.
(function (root) {
  // also strip control characters that Word can't open (pasted from Word/Excel or odd PDF text)
  const esc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // money rounding: work in cents and nudge by a tiny amount so half cents always round up (e.g. 69.695 -> 69.70)
  const round2 = n => { const x = Number(n) || 0; return Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-6) / 100; };
  const money = n => { const v = round2(n); return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  // style 'pre': discount line under Subtotal, tax on discounted amount (Water template)
  // style 'post': full Subtotal/Tax/Total, then Self-Pay Discount and Discounted Total (newer templates)
  function calc(data, style) {
    const subtotal = round2((data.sections || []).reduce((a, s) => a + round2(String(s.cost == null ? '' : s.cost).replace(/[$,\s]/g, '')), 0));
    const d = data.discount || {};
    const rate = data.taxRate == null || data.taxRate === '' ? 6.625 : Number(data.taxRate);
    const pct = d.type === 'percent' ? Math.max(0, Number(d.value) || 0) : 0;
    // Use Xactimate's own tax when the sections still add up to the Xactimate pre-tax total (matches it to the penny)
    const xt = data.xact && Math.abs(subtotal - Number(data.xact.pre)) < 0.005 && Math.abs(rate - 6.625) < 1e-9 ? Number(data.xact.tax) : null;
    if (style === 'post') {
      const tax = xt != null ? xt : round2(subtotal * rate / 100), total = round2(subtotal + tax);
      let discount = total <= 0 ? 0 : pct > 0 ? round2(total * pct / 100) : (d.type === 'amount' ? round2(d.value) : 0);
      if (discount > total) discount = Math.max(0, total);
      return { style, subtotal, rate, tax, total, discount, discountedTotal: round2(total - discount), final: round2(total - discount) };
    }
    let discount = 0;
    if (Number(d.value) > 0) discount = d.type === 'percent' ? round2(subtotal * Number(d.value) / 100) : round2(d.value);
    if (discount > subtotal) discount = subtotal;
    const taxable = round2(subtotal - discount);
    const tax = (xt != null && discount === 0) ? xt : round2(taxable * rate / 100);
    const total = round2(taxable + tax);
    return { style: 'pre', subtotal, discount, taxable, rate, tax, total, final: total };
  }
  async function detectStyle(templateBuf, JSZipLib) {
    const JSZip = JSZipLib || root.JSZip; const zip = await JSZip.loadAsync(templateBuf);
    const doc = await zip.file('word/document.xml').async('string');
    return /Discounted Total/i.test(textOf(doc)) ? 'post' : 'pre';
  }

  // ---------- XML helpers ----------
  // Find the end of an element that starts at `start` with tag name `tag`, handling nesting.
  function elemEnd(xml, start, tag) {
    const gt0 = xml.indexOf('>', start);
    if (xml[gt0 - 1] === '/') return gt0 + 1; // self-closing element, e.g. <w:p .../>
    const open = new RegExp('<' + tag + '(?=[\\s>/])', 'g');
    const close = '</' + tag + '>';
    let depth = 0, i = start;
    while (i < xml.length) {
      open.lastIndex = i;
      const o = open.exec(xml);
      const c = xml.indexOf(close, i);
      if (c < 0) return -1;
      if (o && o.index < c) {
        // self-closing?
        const gt = xml.indexOf('>', o.index);
        if (xml[gt - 1] !== '/') depth++;
        i = gt + 1;
      } else {
        depth--;
        i = c + close.length;
        if (depth === 0) return i;
      }
    }
    return -1;
  }
  // List top-level children of a given tag inside `xml` (from..to).
  function children(xml, tag, from, to) {
    const out = [];
    const re = new RegExp('<' + tag + '(?=[\\s>])', 'g');
    re.lastIndex = from || 0;
    let m;
    while ((m = re.exec(xml)) && (to == null || m.index < to)) {
      const e = elemEnd(xml, m.index, tag);
      if (e < 0) break;
      out.push({ s: m.index, e, x: xml.slice(m.index, e) });
      re.lastIndex = e;
    }
    return out;
  }
  const textOf = x => (x.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const stripIds = x => x.replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g, '');
  const runs = p => children(p, 'w:r', 0);
  const rPrOf = r => { const m = r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/); return m ? m[0].replace(/<w:noProof\/>/g, '') : ''; };
  const mkRun = (rPr, text) => '<w:r>' + rPr + '<w:t xml:space="preserve">' + esc(text) + '</w:t></w:r>';

  // Replace all text in a paragraph with `text`, keeping paragraph props and the first text run's formatting.
  function setParaText(p, text) {
    const pPr = (p.match(/^<w:p[^>]*>/) || ['<w:p>'])[0];
    const props = (p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0];
    const rs = runs(p).filter(r => /<w:t[\s>]/.test(r.x));
    let rPr = rs.length ? rPrOf(rs[0].x) : '';
    if (!rPr) { const m = props.match(/<w:rPr>[\s\S]*?<\/w:rPr>/); rPr = m ? m[0] : ''; }
    // keep non-text runs (drawings etc.)
    const keep = runs(p).filter(r => !/<w:t[\s>]/.test(r.x)).map(r => r.x).join('');
    return pPr + props + keep + (text === '' ? '' : mkRun(rPr, text)) + '</w:p>';
  }
  // Keep runs through the one containing `label`; replace label text and everything after with value run.
  function setLabelValue(p, labelTest, newLabel, value) {
    const rs = runs(p);
    const idx = rs.findIndex(r => labelTest(textOf(r.x)));
    if (idx < 0) return null;
    const lab = rs[idx];
    const labRun = lab.x.replace(/(<w:t(?:\s[^>]*)?>)[^<]*(<\/w:t>)/, (m, a, b) => '<w:t xml:space="preserve">' + esc(newLabel) + b);
    let tail = p.slice(lab.e);
    // drop later text runs (keeping their formatting for the new value), keep anything else
    const later = runs(tail).filter(r => /<w:t[\s>]/.test(r.x) && textOf(r.x).trim());
    const valRpr = rPrOf(later.length ? later[later.length - 1].x : lab.x);
    const allText = runs(tail).filter(r => /<w:t[\s>]/.test(r.x));
    for (let i = allText.length - 1; i >= 0; i--) tail = tail.slice(0, allText[i].s) + tail.slice(allText[i].e);
    const close = tail.lastIndexOf('</w:p>');
    tail = tail.slice(0, close) + mkRun(valRpr, value) + tail.slice(close);
    return p.slice(0, lab.s) + labRun + tail;
  }

  // ---------- main ----------
  // North office (Waldwick): swap the top-right company block and the IICRC company name
  const NW = {
    franchise1: 'SERVPRO of Northwest Bergen #12184',
    franchise2: 'SERVPRO of NW Rockland #12185',
    street: '151 Crescent Ave.,',
    city: 'Waldwick, NJ 07463',
    phone: '201-236-2400',
    email: 'officeNW@servproteamfox.com',
    iicrc: 'SERVPRO of NW Bergen',
    cardFee: '2.5%',
    njHic: 'NJ HIC# 13VH13269900',
    nyHic: 'NY HIC# H-24-250',
  };
  function officeNW(doc) {
    const rt = (from, to) => { doc = doc.split('>' + from + '<').join('>' + to + '<'); };
    rt('SERVPRO of Freehold #10594', NW.franchise1);
    rt('SERVPRO of Middletown #10595', NW.franchise2);
    rt('306 Monmouth Road,', NW.street);
    rt('Millstone, NJ 08510', NW.city);
    rt('732-431-4440', NW.phone);
    rt('office@servproteamfox.com', NW.email);
    doc = doc.split('SERVPRO of Freehold/Middletown/Jersey City &amp; Bayonne').join(NW.iicrc);
    // credit card fee: 2.5% at the north office, 3% at Freehold (the templates)
    doc = doc.split('will include a 3% fee for credit card charges').join('will include a ' + NW.cardFee + ' fee for credit card charges');
    // licenses: north office shows only its NJ HIC and NY HIC
    doc = doc.split('NJ HIC# 13VH09154600').join(NW.njHic);
    rt('NY HIC# 2104368-DCA', NW.nyHic);
    doc = doc.replace(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*?>PA HIC#<(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, '');
    // signature-page license line: drop the Freehold LLC name and PA/NY numbers, keep NY + NJ HIC
    doc = doc.replace(/>V<\/w:t>((?:(?!<\/w:p>)[\s\S]){0,800}?)>(?:ASPRO|aspro)<\/w:t>((?:(?!<\/w:p>)[\s\S]){0,800}?)> LLC PA# 149364, NY #2014-368 DCA\. </g, '></w:t>$1></w:t>$2>' + NW.nyHic + '. <');
    doc = doc.replace(/>(?:VASPRO|Vaspro) LLC PA# 149364, NY #2014-368 DCA\. </g, '>' + NW.nyHic + '. <');
    // the third franchise line (S. Jersey City/Bayonne) has no north-office match: drop that paragraph
    doc = doc.replace(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*?>SERVPRO of S\. Jersey City\/Bayonne #10596<(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, '');
    return doc;
  }

  // North office wording: no Kaivac there, so any Kaivac cleaning bullet reads "Pressure washing of floor area"
  function officeBullet(text, office) {
    return office === 'nw' && /kaivac/i.test(text) ? 'Pressure washing of floor area' : text;
  }
  function officeData(data) {
    if (data.office !== 'nw') return data;
    return Object.assign({}, data, { sections: (data.sections || []).map(sec => Object.assign({}, sec, { items: [...new Set((sec.items || []).map(b => officeBullet(b, 'nw')))] })) });
  }

  // Timeline line "We estimate that we will continue to work for ___ days": estimator's work days n -> "(n-1)-(n+3)"
  function workDaysRange(n) { n = Math.round(Number(n)); if (!(n >= 1)) return ''; if (n > 99) n = 99; return Math.max(1, n - 1) + '-' + (n + 3); }
  function setWorkDays(doc, range) {
    if (!range) return doc;
    return doc.replace(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*?continue to work for(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, p => {
      const rs = [...p.matchAll(/<w:r[ >](?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g)];
      const tx = r => (r[0].match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('');
      const li = rs.findIndex(r => /continue to work for\s*$/.test(tx(r)));
      if (li < 0) return p;
      let k = li + 1; const blanks = [];
      while (k < rs.length && !/^\s*days/i.test(tx(rs[k]))) { if (/<w:t[\s>]/.test(rs[k][0])) blanks.push(rs[k]); k++; if (blanks.length > 6) return p; }
      if (k >= rs.length || !blanks.length) return p;
      let out = p;
      blanks.slice().reverse().forEach((r, i) => {
        const first = i === blanks.length - 1;
        const nr = first ? r[0].replace(/(<w:t)[^>]*>[^<]*(<\/w:t>)/, '$1 xml:space="preserve">' + range + ' $2').replace(/(<w:t[^>]*>[^<]*<\/w:t>)(?:<w:t[^>]*>[^<]*<\/w:t>)+/, '$1') : r[0].replace(/<w:t[^>]*>[^<]*<\/w:t>/g, '');
        out = out.slice(0, r.index) + nr + out.slice(r.index + r[0].length);
      });
      // the run that starts with "days" keeps its text; drop a leading space so it reads "2-6 days"
      return out.replace(/(<w:t[^>]*>)\s+(days)/, '$1$2').replace(/(>days) \./, '$1.');
    });
  }

  async function fill(templateBuf, data, JSZipLib) {
    data = officeData(data);
    const JSZip = JSZipLib || root.JSZip;
    const zip = await JSZip.loadAsync(templateBuf);
    const warnings = [];
    // .dotx -> .docx
    let ct = await zip.file('[Content_Types].xml').async('string');
    ct = ct.replace('application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml');
    zip.file('[Content_Types].xml', ct);
    let doc = await zip.file('word/document.xml').async('string');
    if (data.office === 'nw') doc = officeNW(doc); // template letterhead only; customer text is added after this
    const bodyStart = doc.indexOf('<w:body>') + 8;
    const style = /Discounted Total/i.test(textOf(doc)) ? 'post' : 'pre';
    const t = calc(data, style);
    const c = data.customer || {};

    // Work on a list of top-level body blocks (paragraphs + tables)
    const bodyEnd = doc.lastIndexOf('</w:body>');
    let blocks = [];
    {
      const re = /<(w:p|w:tbl|w:sdt|w:sectPr)(?=[\s>])/g; re.lastIndex = bodyStart; let m;
      while ((m = re.exec(doc)) && m.index < bodyEnd) {
        const e = elemEnd(doc, m.index, m[1]);
        blocks.push({ tag: m[1], x: doc.slice(m.index, e) });
        re.lastIndex = e;
      }
    }
    const head = doc.slice(0, bodyStart), foot = doc.slice(bodyEnd);
    const find = (pred, from) => { for (let i = from || 0; i < blocks.length; i++) if (pred(blocks[i])) return i; return -1; };
    const isP = b => b.tag === 'w:p';

    // Customer block
    const pf = find(b => isP(b) && /^\s*Prepared For\s*$/i.test(textOf(b.x)));
    if (pf < 0) warnings.push('Could not find "Prepared For" in this template.');
    else {
      const lines = [c.name || '', c.address1 || '', c.address2 || ''];
      for (let k = 0; k < 3; k++) {
        const i = pf + 1 + k;
        if (blocks[i] && isP(blocks[i])) blocks[i].x = setParaText(blocks[i].x, lines[k]);
      }
    }
    const pn = find(b => isP(b) && /^\s*Project\s*#\s*$/i.test(textOf(b.x)));
    if (pn < 0) warnings.push('Could not find "Project #" in this template.');
    else if (blocks[pn + 1] && isP(blocks[pn + 1])) blocks[pn + 1].x = setParaText(blocks[pn + 1].x, data.projectNumber || '');
    const pt = find(b => isP(b) && /Project Type:/i.test(textOf(b.x)));
    if (pt < 0) warnings.push('Could not find "Project Type:" in this template.');
    else blocks[pt].x = setLabelValue(blocks[pt].x, s => /Project Type:/i.test(s), 'Project Type:', ' ' + (data.projectType || '')) || blocks[pt].x;

    // Cost table
    const ti = find(b => b.tag === 'w:tbl');
    if (ti < 0) warnings.push('Could not find the cost table in this template.');
    else {
      const tbl = blocks[ti].x;
      const rows = children(tbl, 'w:tr', 0);
      const rowsStart = rows[0].s, rowsEnd = rows[rows.length - 1].e;
      const rt = rows.map(r => textOf(r.x).trim());
      const iRoomHdr = rt.findIndex(s => /^(Room Scopes?|Recommended Add)/i.test(s));
      const wtdTpl = /^Work to Date/i.test(rt[1] || '');
      const H = iRoomHdr;
      // Template roles. Work to Date template: [hdr][WTD title][WTD items][Recommended hdr][gen title][gen items][room title][room items]
      const R = wtdTpl ? {
        header: rows[0], wtdTitle: rows[1], wtdItems: rows[2],
        roomHdr: H >= 0 ? rows[H] : null,
        genTitle: rows[H + 1] || rows[1], genItems: rows[H + 2] || rows[2],
        roomTitle: rows[H + 3] || rows[H + 1] || rows[1], roomItems: rows[H + 4] || rows[H + 2] || rows[2]
      } : {
        header: rows[0],
        genTitle: rows[1], genItems: rows[2],
        roomHdr: H >= 0 ? rows[H] : null,
        roomTitle: H >= 0 ? rows[H + 1] : rows[1],
        roomItems: H >= 0 ? rows[H + 2] : rows[2]
      };
      const titleRow = (tpl, title, cost) => {
        let x = stripIds(tpl.x);
        const cells = children(x, 'w:tc', 0);
        // left
        let left = cells[0].x, right = cells[1] ? cells[1].x : null;
        const lp = children(left, 'w:p', 0)[0];
        left = left.slice(0, lp.s) + setParaText(lp.x, title) + left.slice(lp.e);
        if (right) {
          const rp = children(right, 'w:p', 0)[0];
          right = right.slice(0, rp.s) + setParaText(rp.x, cost === '' || cost == null ? '' : money(cost)) + right.slice(rp.e);
          return x.slice(0, cells[0].s) + left + x.slice(cells[0].e, cells[1].s) + right + x.slice(cells[1].e);
        }
        return x.slice(0, cells[0].s) + left + x.slice(cells[0].e);
      };
      const itemsRow = (tpl, items, note) => {
        let x = stripIds(tpl.x);
        const cells = children(x, 'w:tc', 0);
        let left = cells[0].x;
        const ps = children(left, 'w:p', 0);
        const bullet = ps.find(p => /<w:numPr>/.test(p.x)) || ps[0];
        const trailing = ps.filter(p => !/<w:numPr>/.test(p.x) && ps.indexOf(p) > ps.indexOf(bullet)).map(p => p.x).join('');
        const tcPr = (left.match(/^<w:tc>(<w:tcPr>[\s\S]*?<\/w:tcPr>)?/) || ['<w:tc>'])[0];
        const list = items.length ? items.map(it => setParaText(bullet.x, it)).join('') : setParaText(bullet.x.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, ''), '');
        left = tcPr + list + trailing + '</w:tc>';
        let out = x.slice(0, cells[0].s) + left;
        if (cells[1]) {
          let right = cells[1].x;
          const rps = children(right, 'w:p', 0);
          // one paragraph per line of the note; an empty line leaves a blank line between notes
          const lines = note ? String(note).replace(/\r/g, '').trim().split('\n').map(l => l.trim()) : [''];
          right = right.slice(0, rps[0].s) + lines.map(l => setParaText(rps[0].x, l)).join('') + right.slice(rps[rps.length - 1].e);
          out += x.slice(cells[0].e, cells[1].s) + right + x.slice(cells[1].e);
        } else out += x.slice(cells[0].e);
        return out;
      };
      const secs = (data.sections || []).filter(s => (s.title || '').trim() || (s.items || []).length || Number(s.cost));
      const items = s => (s.items || []).filter(Boolean);
      const wtds = secs.filter(s => s.kind === 'wtd');
      const gens = secs.filter(s => s.kind === 'general');
      const rooms = secs.filter(s => s.kind === 'room');
      let out = R.header.x;
      if (wtdTpl) {
        wtds.forEach(s => { out += titleRow(R.wtdTitle, s.title || 'Work to Date', s.cost) + itemsRow(R.wtdItems, items(s), s.note); });
        if ((gens.length || rooms.length) && R.roomHdr) out += stripIds(R.roomHdr.x);
        gens.forEach(s => { out += titleRow(R.genTitle, s.title, s.cost) + itemsRow(R.genItems, items(s), s.note); });
        rooms.forEach(s => { out += titleRow(R.roomTitle, s.title, s.cost) + itemsRow(R.roomItems, items(s), s.note); });
      } else {
        wtds.concat(gens).forEach(s => { out += titleRow(R.genTitle, s.title, s.cost) + itemsRow(R.genItems, items(s), s.note); });
        if (rooms.length) {
          if (R.roomHdr) {
            // header always reads "Room Scopes" | "Cost"
            let hx = stripIds(R.roomHdr.x);
            const hc = children(hx, 'w:tc', 0);
            const fixCell = (cx, txt) => { const ps = children(cx, 'w:p', 0); return cx.slice(0, ps[0].s) + setParaText(ps[0].x, txt) + cx.slice(ps[ps.length - 1].e); };
            if (hc.length >= 2) hx = hx.slice(0, hc[0].s) + fixCell(hc[0].x, 'Room Scopes') + hx.slice(hc[0].e, hc[1].s) + fixCell(hc[1].x, 'Cost') + hx.slice(hc[1].e);
            out += hx;
          }
          rooms.forEach(s => { out += titleRow(R.roomTitle, s.title, s.cost) + itemsRow(R.roomItems, items(s), s.note); });
        }
      }
      blocks[ti].x = tbl.slice(0, rowsStart) + out + tbl.slice(rowsEnd);
    }

    // Totals
    const st = find(b => isP(b) && /Subtotal:/i.test(textOf(b.x)), ti > 0 ? ti : 0);
    if (st < 0) warnings.push('Could not find "Subtotal:" in this template.');
    else {
      const tpl = blocks[st].x;
      blocks[st].x = setLabelValue(tpl, s => /Subtotal:/i.test(s), 'Subtotal:', ' ' + money(t.subtotal)) || tpl;
      if (style === 'pre' && t.discount > 0) {
        const dd = data.discount || {};
        const lbl = (dd.label || ('Self-Pay Discount' + (dd.type === 'percent' ? ' (' + (+Number(dd.value).toFixed(2)) + '%)' : ''))) + '*:';
        const dp = setLabelValue(stripIds(tpl), s => /Subtotal:/i.test(s), lbl, ' -' + money(t.discount));
        blocks.splice(st + 1, 0, { tag: 'w:p', x: dp });
      }
    }
    const tx = find(b => isP(b) && /Tax\s*\(/i.test(textOf(b.x)), st > 0 ? st : 0);
    if (tx < 0) warnings.push('Could not find the "Tax" line in this template.');
    else blocks[tx].x = setLabelValue(blocks[tx].x, s => /Tax\s*\(/i.test(s), 'Tax (' + (+t.rate.toFixed(3)) + '%):', ' ' + money(t.tax)) || blocks[tx].x;
    const tt = find(b => isP(b) && /^\s*Total:/i.test(textOf(b.x)), tx > 0 ? tx : 0);
    if (tt < 0) warnings.push('Could not find the "Total:" line in this template.');
    else blocks[tt].x = setLabelValue(blocks[tt].x, s => /^\s*Total:\s*$/i.test(s), 'Total:', ' ' + money(t.total)) || blocks[tt].x;

    if (style === 'post') {
      const ds = find(b => isP(b) && /Self-Pay\s*Discount/i.test(textOf(b.x)), tt > 0 ? tt : 0);
      const dt = find(b => isP(b) && /Discounted Total/i.test(textOf(b.x)), tt > 0 ? tt : 0);
      if (t.discount > 0) {
        if (ds >= 0) {
          const p0 = blocks[ds].x;
          const full = /Self-Pay/i.test(runs(p0).map(r => textOf(r.x)).find(s => /Discount/i.test(s)) || '');
          blocks[ds].x = setLabelValue(p0, s => /Discount/i.test(s), (full ? 'Self-Pay Discount' : ' Discount') + '*:', ' (' + money(t.discount) + ')') || p0;
        }
        if (dt >= 0) blocks[dt].x = setLabelValue(blocks[dt].x, s => /Discounted Total:/i.test(s), 'Discounted Total:', ' ' + money(t.discountedTotal)) || blocks[dt].x;
      } else {
        [dt, ds].filter(i => i >= 0).sort((a, b) => b - a).forEach(i => blocks.splice(i, 1));
      }
    }

    // Discount terms: with a discount, move them up right under the totals and keep them on one page;
    // either way, clear the old spot (and its spacer lines) without leaving a blank page.
    {
      const di = find(b => isP(b) && /Discount Terms and Conditions/i.test(textOf(b.x)));
      if (di >= 0) {
        const old = blocks[di].x;
        let moved = null;
        if (t.discount > 0) {
          const open = (old.match(/^<w:p[^>]*>/) || ['<w:p>'])[0].replace(/\s(?:w14:paraId|w14:textId)="[^"]*"/g, '');
          let props = (old.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || ['<w:pPr></w:pPr>'])[0];
          props = props.replace(/<w:keepLines\/>|<w:keepNext\/>|<w:pageBreakBefore\/>/g, '');
          props = props.replace(/<w:pPr>((?:<w:pStyle [^>]*\/>)?)/, '<w:pPr>$1<w:keepLines/>');
          if (!/<w:spacing /.test(props)) props = props.replace('<w:keepLines/>', '<w:keepLines/><w:spacing w:before="240"/>');
          let body = runs(old).filter(r => !/w:type="page"/.test(r.x)).map(r => r.x).join('');
          body = body.replace(/(<w:r>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<w:br\/><\/w:r>\s*)+$/, ''); // drop trailing line breaks
          moved = open + props + body + '</w:p>';
        }
        const hadBreak = /w:type="page"/.test(old);
        const isEmptyP = b => isP(b) && !textOf(b.x).trim() && !/<w:drawing|<w:pict|<w:object|w:type="page"|<w:sectPr/.test(b.x);
        let from = di;
        while (from > 0 && isEmptyP(blocks[from - 1])) from--;
        blocks.splice(from, di - from + 1);
        if (hadBreak && blocks[from] && isP(blocks[from])) {
          let nx = blocks[from].x;
          if (/<w:pageBreakBefore\/>/.test(nx)) { /* already set */ }
          else if (/<w:pPr>/.test(nx)) nx = nx.replace(/<w:pPr>((?:<w:pStyle [^>]*\/>)?(?:<w:keepNext\/>)?(?:<w:keepLines\/>)?)/, '<w:pPr>$1<w:pageBreakBefore/>');
          else nx = nx.replace(/^(<w:p[^>]*>)/, '$1<w:pPr><w:pageBreakBefore/></w:pPr>');
          blocks[from].x = nx;
        }
        if (moved) {
          const anchor = find(b => isP(b) && /Discounted Total/i.test(textOf(b.x)));
          const at = anchor >= 0 ? anchor : find(b => isP(b) && /^\s*Total:/i.test(textOf(b.x)));
          if (at >= 0) blocks.splice(at + 1, 0, { tag: 'w:p', x: moved });
        }
      }
    }

    // Keep the totals block (Subtotal through the last total line) together, and with the terms under it
    {
      const tIdx = [];
      for (let i = 0; i < blocks.length; i++) {
        if (!isP(blocks[i])) continue;
        const tx = textOf(blocks[i].x).trim();
        if (/^(Subtotal:|Tax\s*\(|Total:|Self-Pay Discount|Discounted Total:)/i.test(tx)) tIdx.push(i);
        if (tIdx.length && /^Discounted Total:|^Total:/i.test(tx) && i > tIdx[0] + 6) break;
      }
      if (tIdx.length) {
        const first = tIdx[0], last = tIdx[tIdx.length - 1];
        const hasTerms = blocks[last + 1] && /Discount Terms and Conditions/i.test(textOf(blocks[last + 1].x));
        for (let i = first; i <= last; i++) {
          if (!isP(blocks[i]) || (i === last && !hasTerms)) continue;
          let x = blocks[i].x;
          if (/<w:keepNext\/>/.test(x)) continue;
          if (/<w:pPr>/.test(x)) x = x.replace(/<w:pPr>((?:<w:pStyle [^>]*\/>)?)/, '<w:pPr>$1<w:keepNext/>');
          else x = x.replace(/^(<w:p[^>]*>)/, '$1<w:pPr><w:keepNext/></w:pPr>');
          blocks[i].x = x;
        }
      }
    }

    // Direction of Payment: "The invoice total is $____" gets the estimate total (Discounted Total when there is a discount)
    {
      const ip = find(b => isP(b) && /invoice total is \$/i.test(textOf(b.x)));
      if (ip >= 0) {
        const p0 = blocks[ip].x;
        const rs = runs(p0);
        const li = rs.findIndex(r => /invoice total is \$/i.test(textOf(r.x)));
        // runs after the label up to the run that starts with "." are the blank / old amount
        let k = li + 1; const drop = [];
        while (k < rs.length && !/^\s*\./.test(textOf(rs[k].x))) { if (/<w:t[\s>]/.test(rs[k].x)) drop.push(rs[k]); if (drop.length > 8) break; k++; }
        if (li >= 0 && drop.length && drop.length <= 8) {
          let rPr = rPrOf(rs[li].x);
          rPr = /<w:u /.test(rPr) ? rPr : (rPr ? rPr.replace('</w:rPr>', '<w:u w:val="single"/></w:rPr>') : '<w:rPr><w:u w:val="single"/></w:rPr>');
          const amt = money(t.final).replace(/^\$/, '');
          // keep any non-text runs that sat between the label and the period
          let x;
          const mid = p0.slice(drop[0].s, drop[drop.length - 1].e);
          const keep = runs(mid).filter(r => !/<w:t[\s>]/.test(r.x)).map(r => r.x).join('');
          x = p0.slice(0, drop[0].s) + keep + mkRun(rPr, amt) + p0.slice(drop[drop.length - 1].e);
          blocks[ip].x = x;
          // label text: make sure it reads "...is $" followed by the amount
          blocks[ip].x = blocks[ip].x.replace(/(invoice total is \$)\s+(<\/w:t>)/i, '$1$2');
        } else warnings.push('Could not fill the invoice total line on the Direction of Payment page.');
      }
    }

    doc = head + blocks.map(b => b.x).join('') + foot;
    doc = setWorkDays(doc, workDaysRange(data.workDays));
    zip.file('word/document.xml', doc);
    // drop the link to the template author's local .dotx (an employee's C:\ path; Word may hunt for it on open)
    try {
      const rf = zip.file('word/_rels/settings.xml.rels');
      if (rf) {
        let rels = await rf.async('string'); const ids = [];
        rels = rels.replace(/<Relationship\b[^>]*Type="[^"]*\/attachedTemplate"[^>]*\/>/g, m => { const id = (m.match(/Id="([^"]+)"/) || [])[1]; if (id) ids.push(id); return ''; });
        if (ids.length) {
          zip.file('word/_rels/settings.xml.rels', rels);
          const sf = zip.file('word/settings.xml');
          if (sf) { let st = await sf.async('string'); ids.forEach(id => { st = st.replace(new RegExp('<w:attachedTemplate\\b[^>]*r:id="' + id + '"[^>]*/>', 'g'), ''); }); zip.file('word/settings.xml', st); }
        }
      }
    } catch (e) {}
    // don't carry the template author's name into customer files
    try { const cp = zip.file('docProps/core.xml'); if (cp) { let c = await cp.async('string'); c = c.replace(/(<dc:creator>)[^<]*(<\/dc:creator>)/, '$1SERVPRO Team Fox$2').replace(/(<cp:lastModifiedBy>)[^<]*(<\/cp:lastModifiedBy>)/, '$1SERVPRO Team Fox$2').replace(/(<dc:title>)[^<]*(<\/dc:title>)/, '$1$2'); zip.file('docProps/core.xml', c); } } catch (e) {}
    // clear template-only metadata title
    const blob = await zip.generateAsync({ type: typeof window !== 'undefined' ? 'blob' : 'nodebuffer', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
    return { file: blob, totals: t, warnings };
  }

  // Lightweight offline parser for a typed draft (used when Claude is not available)
  const HVAC_NOTE = 'Price is per HVAC system.'; // default note on any HVAC / duct cleaning section
  function quickParse(text) {
    const data = { customer: {}, projectNumber: '', projectType: '', sections: [], taxRate: 6.625, discount: { type: 'amount', value: 0 } };
    const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let cur = null, inRooms = false, custLines = [];
    const amt = s => { const m = s.match(/\$?\s*(-?[\d,]+(?:\.\d{1,2})?)\s*$/); return m ? Number(m[1].replace(/,/g, '')) : null; };
    for (const l of lines) {
      let m;
      if ((m = l.match(/^(?:customer|prepared for|name)\s*[:\-]\s*(.+)$/i))) { data.customer.name = m[1]; continue; }
      if ((m = l.match(/^address\s*[:\-]\s*(.+)$/i))) { custLines.push(m[1]); continue; }
      if ((m = l.match(/^(?:project|job|claim)\s*(?:#|no\.?(?=\s|:|$)|number)\s*[:\-]?\s*(.+)$/i))) { data.projectNumber = m[1]; continue; }
      if ((m = l.match(/^project type\s*[:\-]\s*(.+)$/i))) { data.projectType = m[1]; continue; }
      if ((m = l.match(/^tax.*?([\d.]+)\s*%/i))) { data.taxRate = Number(m[1]); continue; }
      if ((m = l.match(/^(?:work\s*days|days\s*of\s*work|duration)\s*[:\-]\s*(\d+(?:\.\d+)?)/i))) { data.workDays = Math.round(Number(m[1])); continue; }
      if (/^discounted\s+total/i.test(l) || /^\*?discount\s+terms|terms and conditions/i.test(l)) continue;
      if ((m = l.match(/^(?:self[\s-]*pay\s+)?discount\s*(\(\s*[\d.]+\s*%\s*\))?\*?\s*[:\-]?\s*(.+)$/i))) { const v = m[1] ? m[1].replace(/[()\s]/g, '') : m[2].replace(/[()]/g, '').replace(/^-\s*/, ''); if (/%/.test(v)) data.discount = { type: 'percent', value: parseFloat(v) }; else data.discount = { type: 'amount', value: amt(v) || 0 }; continue; }
      if (/^(sub)?total|^grand total|^tax\b/i.test(l)) continue;
      if (/^room scopes?/i.test(l)) { inRooms = true; continue; }
      if (/^[-•*·–]\s*/.test(l)) { if (cur) cur.items.push(l.replace(/^[-•*·–]\s*/, '')); continue; }
      const a = amt(l);
      if (a != null && /\$|\d\.\d\d\s*$/.test(l)) {
        const title = l.replace(/[:\-–]?\s*\$?\s*-?[\d,]+(?:\.\d{1,2})?\s*$/, '').trim();
        const wtd = /work\s*to\s*date/i.test(title);
        const general = !wtd && /general|project items/i.test(title) && !inRooms;
        cur = { title, cost: a, items: [], kind: wtd ? 'wtd' : general ? 'general' : 'room' };
        if (/hvac|duct/i.test(title)) cur.note = HVAC_NOTE;
        if (!general && !wtd) inRooms = true;
        data.sections.push(cur); continue;
      }
      if (!data.sections.length && !data.projectNumber) { if (!data.customer.name) data.customer.name = l; else custLines.push(l); continue; }
      if (cur) cur.items.push(l);
    }
    data.customer.address1 = custLines[0] || '';
    data.customer.address2 = custLines.slice(1).join(', ');
    return data;
  }

  const api = { fill, officeBullet, workDaysRange, calc, money, quickParse, detectStyle, _h: { setLabelValue, children, textOf, stripIds, runs } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SelfPayEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
