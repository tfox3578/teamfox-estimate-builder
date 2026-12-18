// Xactimate rough draft reader for the Self Pay Estimate Builder.
// Rules learned from SERVPRO Team Fox's training set (13 draft / finished estimate pairs).
// Works in the browser (window.XactRules) and in Node (module.exports).
(function (root) {
  const N = s => Number(String(s).replace(/,/g, ''));
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

  // ---------- 1. Parse the PDF text (lines in reading order) ----------
  function parseXact(text) {
    const L = String(text).split(/\r?\n/);
    const items = []; let pending = []; let sinceLevel = []; let cur = null;
    let est = null, insured = '', addr1 = '', addr2 = '', lit = null, lossType = '';
    const clean = x => x.replace(/\s+(Home|Cellular|Business|E-mail|Estimator|Position):.*$/, '').trim();
    for (let i = 0; i < L.length; i++) {
      const s = L[i].replace(/\s+/g, ' ').trim();
      if (!s) continue;
      let m;
      if (!est && (m = s.match(/^Estimate:\s+(\S+)/))) est = m[1];
      if (!insured && (m = s.match(/^Insured:\s+(.+)$/))) insured = clean(m[1]);
      if (!addr1 && (m = s.match(/^Property:\s+(.+)$/))) {
        addr1 = clean(m[1]);
        for (let k = 1; k <= 2; k++) { const nx = clean((L[i + k] || '').replace(/\s+/g, ' ').trim()); if (/,?\s*[A-Z]{2}\s+\d{5}/.test(nx)) { addr2 = nx; break; } }
      }
      if (!lossType && (m = s.match(/Type of Loss:\s*(\S+)/))) lossType = m[1];
      m = s.match(/^(\d+)\.\s+([A-Z]{2,4})\s+(\S+)\s+([+\-&])?\s*(.*)$/);
      if (m && !/^\d+\.\s+\d/.test(s)) {
        cur = { n: +m[1], cat: m[2], sel: m[3], act: m[4] || '', desc: m[5].trim(), tax: null, total: null, notes: [], room: null, level: null };
        items.push(cur); pending.push(cur); sinceLevel.push(cur); continue;
      }
      m = s.match(/=\s+(-?[\d,]+\.\d\d)\s+(?:(-?[\d,]+\.\d\d)\s+)?(-?[\d,]+\.\d\d)\s*$/);
      if (cur && m && cur.total == null) {
        cur.tax = N(m[1]); cur.total = N(m[3]);
        const c = s.match(/^(.*?)\s*(-?[\d,]*\.?\d+)\s+(SF|LF|EA|HR|SY|DA|WK|MO|CY|SQ|CF|GL|LB|TN|BX|RL|PR|DY)\b/);
        cur.calc = c ? c[1].trim() : '';
        cur.qty = c ? N(c[2]) : null; cur.unit = c ? c[3] : '';
        continue;
      }
      m = s.match(/^(Totals?):\s+(.+?)\s+(-?[\d,]+\.\d\d)\s+(-?[\d,]+\.\d\d)(\s+-?[\d,]+\.\d\d)?\s*$/);
      if (m) {
        const name = m[2].trim();
        if (m[1] === 'Totals') { pending.forEach(it => { it.room = name; }); pending = []; }
        else { pending = []; sinceLevel.forEach(it => { if (!it.level) it.level = name; }); sinceLevel = []; }
        cur = null; continue;
      }
      // Line Item Totals: TAX [O&P] RCV [DEPREC ACV]. Tax is the first amount; the total is picked after
      // parsing as the amount that matches the line items (falls back to the 2nd/3rd amount)
      if (/^Line Item Totals?:/.test(s)) { const am = (s.match(/-?[\d,]+\.\d\d/g) || []).map(N); if (am.length >= 2) lit = { tax: am[0], amounts: am }; }
      if (cur && cur.total != null && s.length > 3 && cur.notes.length < 3 &&
          !/^(CAT|CALC|CONTINUED|Totals?:|Line Item|\d+$)/.test(s) && !/^\(?\d{3}\)?[ -]?\d{3}-\d{4}$|^\d+\/\d+\/\d{4}|^\d{4}-\d{6}[A-Z]{3}|Page:|Servpro|SERVPRO|Monmouth|Millstone|Tax ID|HIC#|\d+' ?\d*"|SF |LF |SY |Height:|Opens into|Missing Wall/.test(s))
        cur.notes.push(s);
    }
    items.forEach(it => { it.pre = it.total == null ? 0 : r2(it.total - it.tax); });
    if (lit && lit.amounts) {
      const sum = r2(items.reduce((a, it) => a + (Number(it.total) || 0), 0));
      const am = lit.amounts.slice(1);
      lit.total = am.find(v => Math.abs(v - sum) < 0.02) ?? (am.length >= 2 && lit.amounts.length === 3 ? am[1] : am[0]);
      delete lit.amounts;
    }
    return { est, insured, address1: addr1, address2: addr2, lossType, lit, items: items.filter(it => it.total != null).sort((a, b) => a.n - b.n) };
  }

  // CALC variables -> surfaces. W = walls, C = ceilings, F = floor (Xactimate room variables).
  function surfaces(calc) {
    const up = String(calc || '').toUpperCase();
    // numbered variables (W1, C1, F1, C2...) point at a subroom: say "the contained area"
    if (/[A-Z]+\d/.test(up)) return 'the contained area';
    const toks = (up.match(/[A-Z]+/g) || []);
    if (!toks.length) return 'affected substrates';
    const set = new Set();
    for (const t of toks) {
      if (t === 'WC') { set.add('walls'); set.add('ceilings'); continue; }
      if (/^(W|LW|SW|PW)$/.test(t)) set.add('walls');
      else if (/^(C|PC)$/.test(t)) set.add('ceilings');
      else if (/^(F|PF)$/.test(t)) set.add('floor');
    }
    const order = ['walls', 'ceilings', 'floor'].filter(x => set.has(x));
    if (!order.length) return 'affected substrates';
    return order.length === 1 ? 'affected ' + order[0] : order.slice(0, -1).join(', ') + ' and ' + order[order.length - 1];
  }
  const hepaBullet = it => '1-2x Pass HEPA Vacuuming of ' + amSurfaces(it.calc);
  // non-descript cleaning codes (CLNAV, CLN AV): "Clean the surface area", "Clean more than the walls"
  const isGenericClean = it => (it.cat === 'HMR' && /^CLNAV/.test(it.sel)) || (it.cat === 'CLN' && /^AV/.test(it.sel));
  const wipeBullet = it => 'Single pass wipe down of ' + amSurfaces(it.calc);
  // plant-based anti-microbial (GRMB): same CALC rule
  const isAntiMicro = it => /^GRMB/.test(it.sel);
  // anti-microbial: PF (floor perimeter) means the lower portion of the wall; F with it means the floor area
  function amSurfaces(calc) {
    const up = String(calc || '').toUpperCase();
    if (/[A-Z]+\d/.test(up)) return surfaces(calc);
    const toks = up.match(/[A-Z]+/g) || [];
    if (!toks.includes('PF')) return surfaces(calc);
    const parts = [];
    if (toks.includes('F')) parts.push('affected floor area');
    parts.push('affected lower portion of wall');
    if (toks.some(t => /^(W|LW|SW|WC)$/.test(t))) parts.push('walls');
    if (toks.some(t => /^(C|PC|WC)$/.test(t))) parts.push('ceilings');
    return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  }
  const amBullet = it => 'Apply plant-based anti-microbial to ' + amSurfaces(it.calc);
  // equipment billed per day: CALC "2*3" = 2 machines x 3 days; the machine count is the first number
  const machines = it => { const m = String(it.calc || '').match(/^\s*(\d+)\s*\*/); return m ? +m[1] : 1; };
  // WTRDRYWLF = flood cut of the lower drywall, up to 2'
  // per-LF drywall cuts (WTR DRYWLF, DRYWLS, DRYW4, DRYW4S...): "Remove affected drywall up to [height]', including insulation if present"
  const isFloodCut = it => it.cat === 'WTR' && /^DRYW(L[FS]?|\d+S?)$/.test(String(it.sel).replace(/[<>+-]+$/, ''));
  const cutHeight = it => { const m = String(it.desc || '').match(/to\s*(\d+)\s*(?:'|ft|feet)/i) || String(it.sel).match(/^DRYW(\d+)/); return m ? +m[1] : 2; };
  const fcBullet = items => "Remove affected drywall up to " + Math.max(2, ...items.filter(isFloodCut).map(cutHeight)) + "'";
  const FLOODCUT = "Remove affected drywall up to 2', including insulation if present";
  // flood loss cleanup (muck-out) and CLN PWASH lines always read as Kaivac floor cleaning
  const KAIVAC = 'Clean affected floor with Kaivac 2-in-1 system';
  // muck-out is its own bullet, in Xactimate's words
  const MUCK = 'Muck out/Flood loss clean-up of floor area';
  const isFlcln = it => /^FLCLN/.test(it.sel);
  // CLN F-+ (Clean floor - Heavy) -> "1-2 pass cleaning of affected floor surfaces"
  const isHeavyFloor = it => it.cat === 'CLN' && it.sel === 'F-+';
  const HEAVYFLOOR = '1-2 pass cleaning of affected floor surfaces';
  const isMuck = it => !isFlcln(it) && (/^MUCK/.test(it.sel) || /muck[- ]?out/i.test(it.desc));
  // Kaivac floor cleaning is ONLY for WTR FLCLN
  const isKaivac = it => isFlcln(it) || /kaivac/i.test(it.desc || ''); // also a line that names the Kaivac itself (e.g. a bid item)
  // CLN F- and other plain CLN floor lines stay single pass wipe down style
  const isFloorWipe = it => it.cat === 'CLN' && /^F/.test(it.sel) && !isHeavyFloor(it);
  const FLOORWIPE = 'Single pass wipe down of affected floor surfaces';
  const PWASHB = 'Pressure wash affected surfaces';
  // CLN STD / HMR CLNSTD (clean stud wall): framing only, never the floor
  // CLN UL / HMR CLNUL (clean underlayment/subfloor): same framing wipe-down bullet, with the subfloor added
  const isULClean = it => (it.cat === 'CLN' && /^UL/.test(it.sel)) || (it.cat === 'HMR' && /^CLNUL/.test(it.sel));
  const isStudClean = it => (it.cat === 'CLN' && /^STD/.test(it.sel)) || (it.cat === 'HMR' && /^CLNSTD/.test(it.sel)) || isULClean(it);
  const STDWIPE = 'Single pass wipe down of exposed affected framing';
  const STDULWIPE = 'Single pass wipe down of exposed affected framing and subfloor';
  const isFrameWipe = x => x === STDWIPE || x === STDULWIPE;
  // cove base and glued down carpet are always their own bullets
  const isCove = it => /^COVE|^FCR\s*CB|^BASEC/.test(it.sel) || /\bcove\b/i.test(it.desc);
  const COVE = 'Remove affected cove base';
  const isGlueCarpet = it => /^FCC/.test(it.sel) && (/glue/i.test(it.desc) || /GL/.test(it.sel));
  const GLUECARPET = 'Remove glued down carpet';
  const CONTENTS = 'Move contents to facilitate work';
  const CONTAIN = 'Containment barriers to isolate work area';
  // ---------- 2. Code tables ----------
  const has = (it, re) => re.test(it.sel);
  // General Project Items bullets, in the order Team Fox lists them
  const GEN_WATER = [
    ['Personal Protective Equipment', it => has(it, /^PPE/)],
    ['Plastic Protection for Contents/Unaffected Areas', it => has(it, /^PROT/)],
    ['Replacement Equipment Filters', it => has(it, /^FHEPA|^BARRF/)],
    ['Floor Protection/Drop Clothes', it => has(it, /^MASK/)],
    ['Equipment Decontamination', it => has(it, /^EQD/)],
    ['Equipment Monitoring', it => it.sel === 'EQ'],
    ['Air Filtration Device outside containment', it => has(it, /^NAFAN|^HEPA>?$/) && it.cat !== 'FEE'],
    ['Dehumidifier outside containment', it => has(it, /^DHM/)],
    ['Disposal Fees', it => has(it, /^PU$|^DUMP|^DTRLR|^BAG/)]
  ];
  const GEN_SMG = [
    ['Personal Protective Equipment', it => has(it, /^PPE/)],
    ['Equipment Setup and monitoring', it => it.sel === 'EQ'],
    ['Containment barriers and zippers', it => has(it, /^BARR(?!F)/)],
    ['Place air filtration devices in living spaces during duration of work', it => has(it, /^NAFAN/)],
    ['Replacement filters and equipment decontamination', it => has(it, /^FHEPA|^EQD|^BARRF/)],
    ['Plastic Protection and Drop Clothes', it => has(it, /^PROT|^MASK/)],
    ['General disposal', it => has(it, /^PU$|^DUMP|^DTRLR|^BAG/)]
  ];
  // Room bullets: [order, default wording, test]. Claude refines wording; this is the offline default.
  // tear out (not detach) of a cabinet toe kick
  const isToeKickTearOut = it => /toe ?kick/i.test(it.desc || '') && !/detach|reset/i.test(it.desc || '');
  const ROOM = [
    [10, 'Dehumidifier', it => has(it, /^DHM/)],
    [11, 'Air Filtration Device', it => has(it, /^NAFAN/)],
    [12, 'Air Movers', it => it.cat === 'WTR' && has(it, /^DRY$|^DRYAM|^AIRM/)],
    [20, CONTAIN, it => has(it, /^BARR/)],
    [25, CONTENTS, it => (it.cat === 'CON' && has(it, /^ROOM|^LAB/))],
    [30, 'Detach vanity and countertop', it => has(it, /^CABV/)],
    [30, 'Detach toilet', it => has(it, /^TLT/) && !(it.qty > 1)],
    [30, 'Detach toilets', it => has(it, /^TLT/) && it.qty > 1],
    [30, 'Remove affected cabinet toe kick', it => isToeKickTearOut(it)],
    [30, 'Detach affected cabinets', it => has(it, /^CAB(?!V)/) && it.cat === 'WTR' && !isToeKickTearOut(it)],
    [31, 'Remove suspended ceiling tiles and grid', it => has(it, /^ACT/)],
    [32, 'Remove affected trim', it => has(it, /^TRIM/)],
    [28, COVE, it => isCove(it)],
    [28, 'Remove affected baseboard', it => has(it, /^BASEB/) && !isCove(it)],
    [33, FLOODCUT, it => isFloodCut(it) && cutHeight(it) === 2],
    [33, "Remove affected drywall up to 4', including insulation if present", it => isFloodCut(it) && cutHeight(it) !== 2],
    [33, 'Remove affected drywall, including insulation if present', it => has(it, /^DRYW/) && !isFloodCut(it)],
    [33, 'Remove affected plaster, including insulation if present', it => has(it, /^PLAS/)],
    [33, 'Remove wall paneling, including insulation if present', it => has(it, /^PNL/)],
    [34, 'Remove affected insulation', it => has(it, /^INS/)],
    [35, 'Remove affected tile', it => has(it, /^TIL/)],
    [35, 'Remove affected tile flooring, including mortar bed', it => has(it, /^FCT|^BMUD/)],
    [36, GLUECARPET, it => isGlueCarpet(it)],
    [36, 'Remove carpet, padding and tackless strips', it => has(it, /^FCC|^PAD|^TACK/) && !isGlueCarpet(it)],
    [36, 'Remove affected floating floor', it => it.cat === 'WTR' && has(it, /^FCWL/)],
    [36, 'Remove vinyl floor, underlayment and subfloor', it => has(it, /^FCV|^ULAY|^SFS/)],
    [37, 'Install temporary subfloor for site safety', it => it.cat === 'FRM'],
    [38, 'Remove vapor barrier from floor', it => it.cat === 'WTR' && has(it, /^CSV/)],
    [39, 'Extract standing water', it => has(it, /^EXT/)],
    [41, 'Sand/wire brush exposed framing', it => has(it, /^SAND/)],
    [41, 'Soda blast affected framing', it => /soda/i.test(it.desc) || /SODA/.test(it.sel)],
    [42, 'Cover with 6 mil plastic while work progresses', it => has(it, /^PROT/)],
    [50, '1-2x Pass HEPA Vacuuming of affected surfaces', it => has(it, /^HEPA(?!>)/)],
    [51, STDULWIPE, it => isULClean(it)],
    [51, STDWIPE, it => isStudClean(it)],
    [51, 'Single pass wipe down of affected surfaces', it => it.cat === 'HMR' && has(it, /^CLN/) || (it.cat === 'CLN' && has(it, /^(JST|AV)/))],
    [40, MUCK, it => isMuck(it)],
    [51, HEAVYFLOOR, it => isHeavyFloor(it)],
    [51, KAIVAC, it => isKaivac(it)],
    [51, FLOORWIPE, it => isFloorWipe(it) && !/PWASH/.test(it.sel)],
    [51, PWASHB, it => /PWASH/.test(it.sel)],
    [52, 'Apply plant-based anti-microbial to affected surfaces', it => has(it, /^GRMB/)],
    [53, 'Seal exposed framing with anti-microbial encapsulant', it => it.cat === 'PNT' && has(it, /^S/)],
    [54, 'Cover dirt floor with 6 mil plastic as vapor barrier', it => it.cat === 'MPR' && has(it, /^CSV/)],
    [54, 'Apply hydrated lime to affected soil', it => has(it, /LIME/)]
  ];
  // drying equipment on the job (dehumidifiers, air movers) -> "Equipment monitoring, setup & takedown"
  const hasDrying = items => (items || []).some(it => /^DHM/.test(it.sel) || (it.cat === 'WTR' && /^(DRY$|DRYAM|AIRM)/.test(it.sel)));
  const genDryWording = (bullets, dry) => dry ? bullets.map(b => b === 'Equipment Monitoring' ? 'Equipment monitoring, setup & takedown' : b) : bullets;
  // WTR PATCHJ is assumed as part of "Remove affected drywall": never its own bullet
  const SKIP_BULLET = it => has(it, /^CAP|^BAG|^DUCT|^MASK|^PATCHJ/) || (it.pre === 0);
  const ASB_TEXT = 'Asbestos inspection and bulk sampling are required prior to any demolition or disturbance of suspect materials per AHERA (40 CFR Part 763) and NJ state regulations (N.J.A.C. 8:60). Under 40 CFR §763.87, each Homogeneous Area (HA) — defined as material uniform in color, texture, and application date — must be sampled independently, with a minimum of 3 samples per friable HA and 2 samples per miscellaneous material HA. Sampling is performed by a dually-accredited AHERA federal and NJ inspector, with all bulk samples submitted to an NVLAP-accredited, NJ ELCP-listed laboratory for PLM analysis. This scope is a mandatory prerequisite to any renovation or demolition work under OSHA 29 CFR §1926.1101 and EPA NESHAP (40 CFR Part 61, Subpart M).';

  // labor minimums are part of the price, never a bullet
  const isLaborMin = it => /MN-?A?$/.test(it.sel) || /labor minimum/i.test(it.desc || '');
  const titleCase = s => String(s).replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
  const fallbackBullet = it => titleCase(it.desc.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s*-\s*(No monit\.?|Cat(egory)? \d.*|up to Cat \d|per .*|Light|Heavy)$/i, '').trim());

  function roomBullets(items) {
    const out = [];
    for (const it of items) {
      if (SKIP_BULLET(it)) continue;
      const hit = ROOM.find(r => r[2](it));
      let b = hit ? hit[1] : fallbackBullet(it);
      if (hit && /^1-2x Pass HEPA/.test(b)) b = hepaBullet(it);
      if (isGenericClean(it)) b = wipeBullet(it);
      if (isAntiMicro(it)) b = amBullet(it);
      const ord = hit ? hit[0] : 45;
      if (!out.some(o => o.b === b)) out.push({ b, ord, known: !!hit, codes: [it.sel], src: [it] });
      else { const o = out.find(o => o.b === b); o.codes.push(it.sel); o.src.push(it); if (!hit) o.known = false; }
    }
    // merge drywall + insulation into one bullet
    if (out.some(o => /drywall|plaster|paneling/.test(o.b))) { const i = out.findIndex(o => o.b === 'Remove affected insulation'); if (i >= 0) out.splice(i, 1); }
    return out.sort((a, b) => a.ord - b.ord);
  }

  // ---------- 3. Build sections ----------
  function isMoldJob(p) { if (/(GC|ODOR)\s*$/i.test(p.est || '')) return false; return /MLD|SMG/i.test(p.est || '') || p.items.some(it => it.cat === 'HMR'); } // GC/ODOR job numbers are General Cleaning, never mold

  function build(p, opts) {
    opts = opts || {};
    const smgList = opts.generalList ? opts.generalList === 'smg' : false;
    const gen = { kind: 'general', title: 'General Project Items', cost: 0, items: [], codes: [] };
    const asb = { kind: 'general', title: 'Asbestos Testing', cost: 0, items: [], note: ASB_TEXT };
    const hvac = { kind: 'general', title: 'HVAC & Duct Cleaning', cost: 0, items: [], note: 'Price is per HVAC system.' };
    const wtd = { kind: 'wtd', title: 'Work to Date', cost: 0, items: [], src: [] };
    const rooms = new Map();
    const genItems = [];
    // soda blasting: lines sitting directly under a level that has a soda blasting line become their own "Soda Blasting Add-on" section under General
    const soda = { kind: 'general', title: 'Soda Blasting Add-on', cost: 0, items: [], src: [] };
    const isSoda = it => /soda/i.test(it.desc) || /SODA/.test(it.sel);
    const sodaLevels = new Set(p.items.filter(it => !it.room && it.level && isSoda(it)).map(it => it.level));
    for (const it of p.items) {
      const isWtd = /work\s*to\s*date/i.test(it.level || '') || /work\s*to\s*date/i.test(it.room || '');
      if (it.cat === 'FEE' && /^ASB/.test(it.sel)) { asb.cost = r2(asb.cost + it.pre); continue; }
      if (it.cat === 'HVC') { hvac.cost = r2(hvac.cost + it.pre); continue; }
      if (isWtd) { wtd.cost = r2(wtd.cost + it.pre); wtd.src.push(it); continue; }
      if (!it.room && it.level && sodaLevels.has(it.level)) { soda.cost = r2(soda.cost + it.pre); soda.src.push(it); continue; }
      if (!it.room || /labor minimum/i.test(it.room)) { gen.cost = r2(gen.cost + it.pre); genItems.push(it); continue; }
      const k = it.room.toLowerCase();
      if (!rooms.has(k)) rooms.set(k, { kind: 'room', title: titleCase(it.room), key: it.room, cost: 0, src: [] });
      const r = rooms.get(k); r.cost = r2(r.cost + it.pre); r.src.push(it);
    }
    const list = smgList ? GEN_SMG : GEN_WATER;
    gen.items = list.filter(([, t]) => genItems.some(t)).map(([b]) => b);
    gen.srcItems = genItems; // exactly the lines that make up General (no Work to Date / Soda Blasting level lines)
    gen.dry = hasDrying(p.items);
    gen.items = genDryWording(gen.items, gen.dry);
    const secs = [];
    if (wtd.src.length) { wtd.items = roomBullets(wtd.src).map(o => o.b); secs.push(wtd); }
    if (genItems.length) secs.push(gen);
    if (soda.src.length) { soda.items = roomBullets(soda.src).map(o => o.b); enforce(soda); secs.push(soda); }
    if (asb.cost) secs.push(asb);
    if (hvac.cost) secs.push(hvac);
    for (const r of rooms.values()) { const rb = roomBullets(r.src); r.items = rb.map(o => o.b); r.unknown = rb.filter(o => !o.known).map(o => o.b); enforce(r); secs.push(r); }
    if (wtd.src.length) enforce(wtd);
    // codes with no rule yet: room lines that fell back to Xactimate's own wording, and General lines that made no bullet
    const newCodes = [];
    const flag = (where, it, bullet) => { const code = (it.cat + ' ' + it.sel).trim(); if (!newCodes.some(n => n.where === where && n.code === code)) newCodes.push({ where, code, desc: String(it.desc || '').trim(), bullet }); };
    for (const s of secs) {
      if (s.kind === 'room' || s.kind === 'wtd' || s.title === 'Soda Blasting Add-on') roomBullets(s.src).filter(o => !o.known).forEach(o => o.src.filter(it => !ROOM.some(r => r[2](it))).forEach(it => flag(s.title, it, o.b)));
    }
    const genAll = [...GEN_WATER, ...GEN_SMG];
    genItems.filter(it => !SKIP_BULLET(it) && !isLaborMin(it) && !genAll.some(([, t]) => t(it))).forEach(it => flag('General Project Items', it, ''));
    const sum = r2(secs.reduce((a, s) => a + s.cost, 0));
    return { newCodes,
      customer: { name: p.insured, address1: p.address1, address2: p.address2 },
      projectNumber: p.est || '', sections: secs, subtotal: sum,
      xact: p.lit ? { pre: r2(p.lit.total - p.lit.tax), tax: p.lit.tax, total: p.lit.total } : null,
      mold: isMoldJob(p), sew: /SEW/i.test(p.est || '')
    };
  }

  // ---------- 4. Prompt for Claude to write room bullets in Team Fox style ----------
  const EXAMPLES = `Examples of finished room scopes (Xactimate lines -> bullets):
Bathroom [DHM>, NAFAN, BARR, CABVCD, BASEB, DRYWS+INSS, TILS, FCTS+BMUD, HEPAVAL, CLNAV, GRMB, SWALL++] ->
  Dehumidifier; Air Filtration Device; Containment barriers to isolate work area; Remove affected vanity w/ countertop; Remove affected baseboard; Remove affected drywall, including insulation if present; Remove affected tile surround of bathtub; Remove affected tile flooring, including mortar bed; 1-2x Pass HEPA Vacuuming of walls, ceilings and floor; Single pass wipe down of accessible work area surfaces; Apply plant-based anti-microbial to accessible work area surfaces; Seal exposed framing/subfloor with anti-microbial encapsulant
Crawlspace [DHM>>, NAFAN, HEPAVAL, CLNAV, MPR CSV, CON LAB] ->
  Dehumidifier; Air Filtration Device; Containment barriers to isolate work area; Cover dirt floor with 6 mil plastic as vapor barrier; 1-2x Pass HEPA Vacuuming of walls and ceilings; Single pass wipe down of walls and ceilings; Apply plant based anti-microbial to walls and ceilings
Sun Room [DHM>, NAFAN>, DRY, ROOM<, TRIM, BASEB>, PLAS, INSS, STD, JST, GRMB, CLN TIL] ->
  Dehumidifier; Air Filtration Device; Air Movers; Removal of trim around affected window; Removal of affected baseboard; Remove affected plaster around window and in ceiling, including insulation if present; Attempt to dry tile floor in place; Single pass wipe down of exposed framing and affected floor area; Apply plant-based anti-microbial to affected surfaces
Storage Room [ROOM>, CLN F-+, CLN AV+, GRMB] ->
  Move contents to facilitate work; Clean floor and base of cinderblock walls with Kaivac 2-in-1 system; Apply plant-based anti-microbial to flooring and base of cinderblock walls
Attic [DHM>>, NAFAN>, PROT, HEPAVAL, CLNAV part of ceiling, GRMB part of ceiling] ->
  Dehumidifier; Air Filtration Device; Containment barriers to isolate work area; Cover insulation with 6 mil plastic while work progresses; 1-2x Pass HEPA Vacuuming of affected ceilings; Single pass wipe down of affected attic ceiling bays (approximately 50%) with general purpose cleaner; Apply plant based anti-microbial to affected attic ceiling bays (approximately 50%)`;

  function prompt(p, built) {
    const rooms = built.sections.filter(s => s.kind === 'room' || s.kind === 'wtd');
    const lines = rooms.map(s => `ROOM "${s.key || s.title}":\n` + s.src.map(it => `  ${it.cat} ${it.sel} | calc ${it.calc || '-'} | qty ${it.qty != null ? it.qty + ' ' + it.unit : '-'} | ${it.desc}${it.notes.length ? ' | note: ' + it.notes.join(' ') : ''}`).join('\n')).join('\n');
    return `You write room scope bullets for SERVPRO Team Fox self pay estimates from Xactimate line items. Match the house style in the examples: short plain bullets, sentence case, equipment first (Dehumidifier, Air Filtration Device, Air Movers), then containment, contents, baseboard/cove base removal, detach/removals (combine related removals into one bullet, e.g. drywall + insulation, carpet + pad + tackless), then "1-2x Pass HEPA Vacuuming of ...", "Single pass wipe down of ...", "Apply plant-based anti-microbial to ...", then sealing. Use the line notes to say which surfaces (e.g. "affected cinderblock approx. 30 square feet"). House rules (always follow): order bullets as equipment, containment, contents, all demo/tear out, then cleaning (HEPA, wipe down, floor cleaning), then anti-microbial, then sealing; containment barriers are always "Containment barriers to isolate work area" and never mention decon chambers; CON ROOM or CON LAB lines are always exactly "Move contents to facilitate work"; never list floor protection or drop cloths in a room (it is in General Project Items); HEPA vacuuming is "1-2x Pass HEPA Vacuuming of affected substrates" when its calc is a plain number, and when the calc uses W, C and/or F (walls, ceilings, floor) list those surfaces instead, e.g. calc W+F+C -> "of walls, ceilings and floor"; numbered variables like W1, C1, F1 mean "of the contained area". Insulation: if the insulation quantity matches (or is less than) the drywall removed, keep one combined bullet ("..., including insulation if present"); if insulation quantity is greater than the drywall, list "Remove affected insulation" as its own bullet. Plurals: when a line's quantity is more than 1, use the plural form of the noun where one exists (e.g. "Detach toe kicks", "Remove affected cabinets", "Detach toilets"); for equipment billed per day (DHM, NAFAN, air movers) the number of machines is the first number in the calc (1*3 = one machine for 3 days, so singular). For HEPA vacuuming, wipe down and anti-microbial, calc F+PF means "affected floor area and affected lower portion of wall". Per-LF drywall cuts (WTR DRYWLF, DRYWLS, DRYW4, DRYW4S) are "Remove affected drywall up to [height from the line item]', including insulation if present", e.g. "Remove affected drywall up to 4', including insulation if present". The same calc rule applies to plant-based anti-microbial (GRMB): "Apply plant-based anti-microbial to ..." with the same surfaces. CLN F-+ (Clean floor - Heavy) is always "1-2 pass cleaning of affected floor surfaces". WTR FLCLN (flood loss cleanup) is always "Clean affected floor with Kaivac 2-in-1 system" and never a muck-out bullet. Muck-out lines (MUCK codes) are their own bullet: "Muck out/Flood loss clean-up of floor area". CLN STD (clean stud wall) is always "Single pass wipe down of exposed affected framing" and never mentions the floor; when CLN UL (clean underlayment/subfloor) is present it is "Single pass wipe down of exposed affected framing and subfloor". Tear out toe kick is "Remove affected cabinet toe kick". WTR FCWL is "Remove affected floating floor". WTR PATCHJ never gets a bullet; it is assumed in "Remove affected drywall". Kaivac floor cleaning is ONLY for WTR FLCLN; CLN F- and other plain floor cleaning lines are "Single pass wipe down of affected floor surfaces". Cove base removal is always its own bullet ("Remove affected cove base") and glued down carpet removal is always its own bullet ("Remove glued down carpet"). Baseboard and cove base removal come before all other demo bullets; floor removal (carpet, tile floor, vinyl, subfloor) comes last in the demo group, right above the cleaning bullets. The same calc rule applies to general cleaning lines (CLNAV / CLN AV, "Clean the surface area", "Clean more than the walls"): "Single pass wipe down of affected substrates" or the listed surfaces. Never mention prices, quantities in units, Xactimate codes, PPE, filters, decon, disposal or haul debris. One bullet per distinct task; do not invent work that is not in the lines.
${EXAMPLES}

Return ONLY JSON: {"rooms":[{"room":"exact ROOM name as given","bullets":["..."]}],"moldTesting":true|false|null}
moldTesting: true only if lines or notes show mold testing/sampling/lab analysis/post-remediation verification was performed; false if they say none or a waiver; else null.

${lines}`;
  }

  // Apply Claude's answer onto built sections (only bullets change; costs never do)
  function insertBefore(arr, val, re) { const k = arr.findIndex(x => re.test(x)); if (k >= 0) arr.splice(k, 0, val); else arr.push(val); }
  // Fixed house rules, applied after Claude (and to the built-in wording) so they always hold
  function enforce(s) {
    const src = s.src || [];
    let items = (s.items || []).map(x => String(x).trim()).filter(Boolean);
    // WTR PATCHJ: drywall patch/joint work is assumed in "Remove affected drywall"; drop any patch bullet
    if (src.some(it => /^PATCHJ/.test(it.sel))) items = items.filter(x => !/patch|joint/i.test(x));
    // floor protection lives in General Project Items only
    items = items.filter(x => !/floor protection|drop cloth/i.test(x));
    // containment: always isolates the work area; never mention decon chambers
    {
      const isC = x => /containment|decon/i.test(x);
      const i = items.findIndex(isC);
      items = items.filter((x, k) => k === i || !isC(x));
      if (i >= 0) items[i] = CONTAIN;
      else if (src.some(it => /^BARR/.test(it.sel))) items.splice(Math.min(2, items.length), 0, CONTAIN);
    }
    // contents: CON ROOM / CON LAB always read exactly the same
    if (src.some(it => it.cat === 'CON' && /^ROOM|^LAB/.test(it.sel))) {
      const i = items.findIndex(x => /content/i.test(x));
      items = items.filter((x, k) => k === i || !/content/i.test(x));
      if (i >= 0) items[i] = CONTENTS; else items.splice(Math.min(2, items.length), 0, CONTENTS);
    }
    // HEPA vacuuming: wording comes from the CALC column
    const hepa = src.find(it => /^HEPA(?!>)/.test(it.sel));
    if (hepa) {
      const t = hepaBullet(hepa);
      const isH = x => /HEPA/i.test(x) && /vac/i.test(x);
      const i = items.findIndex(isH);
      items = items.filter((x, k) => k === i || !isH(x));
      if (i >= 0) items[i] = t; else insertBefore(items, t, /wipe\s*down|anti-?microbial|encapsul|seal/i);
    }
    // generic cleaning: wording comes from the CALC column too
    const cln = src.find(isGenericClean);
    if (cln) {
      const t = wipeBullet(cln);
      const isW = x => /wipe/i.test(x) && !/HEPA/i.test(x) && x !== FLOORWIPE && !isFrameWipe(x);
      const i = items.findIndex(isW);
      items = items.filter((x, k) => k === i || !isW(x));
      if (i >= 0) items[i] = t; else insertBefore(items, t, /anti-?microbial|encapsul|seal/i);
    }
    // CLN F-+: "1-2 pass cleaning of affected floor surfaces"; replace a Kaivac/floor-clean bullet Claude wrote for it when no Kaivac line exists
    if (src.some(isHeavyFloor)) {
      const kv = src.some(isKaivac);
      const isF = x => x !== HEAVYFLOOR && (/\d-\d pass cleaning/i.test(x) || (!kv && /kaivac|clean(ing)?\b.*\bfloor/i.test(x) && !/wipe|HEPA|muck/i.test(x)));
      const i = items.findIndex(isF);
      items = items.filter((x, k) => k === i || !isF(x));
      if (i >= 0) items[i] = HEAVYFLOOR; else if (!items.includes(HEAVYFLOOR)) insertBefore(items, HEAVYFLOOR, /wipe|anti-?microbial|encapsul|seal/i);
    }
    // CLN STD: "Single pass wipe down of exposed affected framing" (no floor); replaces a framing/stud wipe bullet Claude wrote
    if (src.some(isStudClean)) {
      const generic = src.some(isGenericClean);
      const FW = src.some(isULClean) ? STDULWIPE : STDWIPE;
      const isS = x => isFrameWipe(x) || (/wipe/i.test(x) && !/HEPA/i.test(x) && (/fram|stud/i.test(x) || !generic) && x !== FLOORWIPE && !(/floor/i.test(x) && src.some(isFloorWipe) && !/fram|stud/i.test(x)));
      const i = items.findIndex(isS);
      items = items.filter((x, k) => k === i || !isS(x));
      if (i >= 0) items[i] = FW; else insertBefore(items, FW, /anti-?microbial|encapsul|seal/i);
    }
    // CLN F- (plain floor cleaning): single pass wipe down style, never Kaivac
    if (src.some(isFloorWipe)) {
      const isFW = x => x !== HEAVYFLOOR && (x === FLOORWIPE || (/wipe/i.test(x) && /floor/i.test(x) && !/wall|ceiling|substrate|surfaces? of|fram/i.test(x)) || (!src.some(isKaivac) && /kaivac/i.test(x)));
      const i = items.findIndex(isFW);
      items = items.filter((x, k) => k === i || !isFW(x));
      if (i >= 0) items[i] = FLOORWIPE; else insertBefore(items, FLOORWIPE, /anti-?microbial|encapsul|seal/i);
    }
    // no WTR FLCLN line -> no Kaivac bullet at all
    if (!src.some(isKaivac)) items = items.filter(x => !/kaivac/i.test(x));
    // CLN PWASH (no longer Kaivac): pressure wash bullet
    if (src.some(it => /PWASH/.test(it.sel)) && !items.some(x => /pressure\s*wash|power\s*wash/i.test(x))) insertBefore(items, PWASHB, /HEPA|wipe|anti-?microbial|encapsul|seal/i);
    // muck-out: only for real muck-out lines; WTRFLCLN never gets a muck bullet
    if (!src.some(isMuck)) items = items.filter(x => !/muck/i.test(x));
    if (src.some(isMuck)) {
      const isM = x => /muck/i.test(x);
      const i = items.findIndex(isM);
      items = items.filter((x, k) => k === i || !isM(x));
      if (i >= 0) items[i] = MUCK; else insertBefore(items, MUCK, /kaivac|HEPA|wipe|anti-?microbial|encapsul|seal|lime/i);
    }
    // Kaivac floor cleaning for power wash / floor cleaning lines
    if (src.some(isKaivac)) {
      const isK = x => !/muck/i.test(x) && x !== HEAVYFLOOR && x !== FLOORWIPE && (/kaivac|flood\s*loss/i.test(x) || /^clean(ing)?\b.*\bfloor/i.test(x));
      const i = items.findIndex(isK);
      items = items.filter((x, k) => k === i || !isK(x));
      if (i >= 0) items[i] = KAIVAC; else insertBefore(items, KAIVAC, /HEPA|wipe|anti-?microbial|encapsul|seal/i);
    }
    // flood cut (WTRDRYWLF): its own wording; other drywall removal in the room keeps its own bullet
    if (src.some(isFloodCut)) {
      const ins = src.some(it => /^INS/.test(it.sel));
      const otherDw = src.some(it => /^DRYW/.test(it.sel) && !isFloodCut(it));
      const t = fcBullet(src) + (!otherDw ? ', including insulation if present' : ''); // insulation split decided below by quantity
      const isFC = x => /flood\s*cut|drywall up to \d/i.test(x);
      items = items.filter(x => !isFC(x));
      const dw = items.findIndex(x => /drywall/i.test(x));
      if (!otherDw && dw >= 0) items[dw] = t;
      else if (dw >= 0) items.splice(dw, 0, t);
      else insertBefore(items, t, /tile|carpet|vinyl|subfloor|HEPA|wipe|anti-?microbial|seal/i);
      if (!otherDw && ins) items = items.filter(x => !/^Remove affected insulation$/i.test(x));
    }
    // equipment plurals: more than one machine -> plural wording
    {
      const nDhm = src.filter(it => /^DHM/.test(it.sel)).reduce((a, it) => a + machines(it), 0);
      const nAfd = src.filter(it => /^NAFAN/.test(it.sel)).reduce((a, it) => a + machines(it), 0);
      items = items.map(x => {
        if (nDhm > 1 && /^Dehumidifier$/i.test(x)) return 'Dehumidifiers';
        if (nAfd > 1 && /^Air Filtration Device$/i.test(x)) return 'Air Filtration Devices';
        return x;
      });
    }
    // plant-based anti-microbial: wording comes from the CALC column too
    const am = src.find(isAntiMicro);
    if (am) {
      const t = amBullet(am);
      const isA = x => /anti-?microbial/i.test(x) && !/encapsul|seal/i.test(x);
      const i = items.findIndex(isA);
      items = items.filter((x, k) => k === i || !isA(x));
      if (i >= 0) items[i] = t; else insertBefore(items, t, /encapsul|seal/i);
    }
    // insulation vs drywall: same SF or less -> one combined bullet; more insulation -> separate "Remove affected insulation"
    {
      const sf = it => (it.unit === 'LF' && isFloodCut(it)) ? (Number(it.qty) || 0) * cutHeight(it) : (it.unit === 'SF' ? Number(it.qty) || 0 : 0);
      const dwItems = src.filter(it => (/^DRYW/.test(it.sel) || /^PLAS|^PNL/.test(it.sel)) && !/^PATCHJ/.test(it.sel));
      const insItems = src.filter(it => /^INS/.test(it.sel));
      if (insItems.length && dwItems.length) {
        const dw = dwItems.reduce((a, it) => a + sf(it), 0), ins = insItems.reduce((a, it) => a + sf(it), 0);
        const INC = ', including insulation if present';
        const isDw = x => /drywall|plaster|paneling/i.test(x);
        if (ins > dw + 0.01) {
          items = items.map(x => isDw(x) ? x.replace(INC, '') : x).filter(x => !/^Remove affected insulation$/i.test(x));
          const k = items.map(isDw).lastIndexOf(true);
          items.splice(k >= 0 ? k + 1 : items.length, 0, 'Remove affected insulation');
        } else {
          items = items.filter(x => !/^Remove affected insulation$/i.test(x) && !(/insulation/i.test(x) && !isDw(x)));
          const k = items.findIndex(isDw);
          if (k >= 0 && !items[k].includes(INC) && !/insulation/i.test(items[k])) items[k] = items[k] + INC;
        }
      }
    }
    // cove base: its own bullet, pulled out of any combined removal bullet
    const stripOut = (re, keep) => { items = items.map(x => x === keep || !re.test(x) ? x : x.replace(new RegExp(',?\\s*(and\\s+)?' + re.source, 'i'), '').replace(/(,|\s+and)\s*$/i, '').trim()).filter(x => !/^(remove|removal of|tear out)(\s+affected)?(\s+the)?$/i.test(x)); };
    if (src.some(isCove)) {
      stripOut(/(affected\s+)?(rubber\s+|vinyl\s+)?cove\s*base(\s*molding)?/i, COVE);
      if (!items.includes(COVE)) items.push(COVE);
    }
    // glued down carpet: its own bullet
    if (src.some(isGlueCarpet)) {
      stripOut(/(affected\s+)?glue(d)?[- ]?down\s+carpet(ing)?/i, GLUECARPET);
      const otherCarpet = src.some(it => /^FCC|^PAD|^TACK/.test(it.sel) && !isGlueCarpet(it));
      if (!otherCarpet) items = items.filter(x => !(/carpet/i.test(x) && x !== GLUECARPET));
      if (!items.includes(GLUECARPET)) items.push(GLUECARPET);
    }
    items = items.filter((x, k) => items.indexOf(x) === k);
    // house order: equipment > containment/protection > contents > demo/tear out > cleaning > anti-microbial > sealing > vapor barrier/lime
    const rank = x => {
      if (/seal|encapsul/i.test(x)) return 70;
      if (/anti-?microbial/i.test(x)) return 60;
      if (/^(remove|removal of|tear out)\b.*vapor barrier/i.test(x)) return 30; // removing a vapor barrier is demo
      if (/vapor barrier|lime/i.test(x)) return 80; // installing a vapor barrier / lime goes last
      if (/HEPA|wipe|clean|kaivac|pass cleaning|sand|wire brush/i.test(x) && !/muck/i.test(x)) return 50;
      if (/^(remove|removal of|tear out|detach)\b.*\b(baseboard|cove base)/i.test(x)) return 28; // base comes off before all other demo
      if (/^(remove|removal of|tear out)\b.*\b(carpet|flooring|floor\b|vinyl|laminate|hardwood|subfloor|underlayment|padding|tile floor)/i.test(x) && !/vapor barrier/i.test(x)) return 45; // floor removal sits right above cleaning
      if (/^install temporary/i.test(x)) return 46; // goes in after the floor comes out
      if (/^(remove|removal|tear|detach|flood cut|muck|extract|install temporary|cut)/i.test(x) || /tear out|demo/i.test(x)) return 30;
      if (/contents/i.test(x)) return 25;
      if (/containment|cover .*plastic|protect/i.test(x)) return 20;
      if (/^(dehumidifier|air filtration|air mover)/i.test(x)) return 10;
      return 40; // anything else sits between demo and cleaning
    };
    s.items = items.map((x, k) => [x, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(p => p[0]);
    return s;
  }
  function applyBullets(built, ans) {
    const by = new Map((ans && ans.rooms || []).map(r => [String(r.room).toLowerCase().trim(), r.bullets]));
    for (const s of built.sections) {
      if (s.kind !== 'room' && s.kind !== 'wtd') continue;
      const b = by.get(String(s.key || s.title).toLowerCase().trim());
      if (Array.isArray(b) && b.length) { s.items = b.map(x => String(x).trim()).filter(Boolean); s.unknown = []; }
      enforce(s);
    }
    return built;
  }

  const api = { parseXact, build, prompt, applyBullets, enforce, surfaces, isMoldJob, hasDrying, genDryWording, GEN_WATER, GEN_SMG, ASB_TEXT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.XactRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
