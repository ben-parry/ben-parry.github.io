/*
  The Book of Common Prayer (1662): Morning and Evening Prayer for a given day.
  Works out the Sunday or holy day, the collects, the psalms of the day from the
  monthly course, and the lessons from the Kalendar, then sets out the whole
  office. Lessons are read in the King James (Authorized) Version, with the
  Apocrypha, as the Prayer Book appoints.
  Text and tables: public domain, from the vendored 1662 data of the open-source
  "bcp" project by Vittv (MIT licence for its code).
*/
(function (root) {
  'use strict';
  let D = null, PS = null;
  const KJV = {};
  const base = 'bcp/';

  /* ---------- dates ---------- */
  const DAY = 864e5;
  const dn = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
  const ymd = n => { const t = new Date(n * DAY); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
  const dow = n => (n + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return dn(y, month, day);
  }
  const advent1 = y => { const n = dn(y, 11, 27); return n + (7 - dow(n)) % 7; };
  const ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth',
    'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth', 'Twenty-first',
    'Twenty-second', 'Twenty-third', 'Twenty-fourth', 'Twenty-fifth', 'Twenty-sixth'];
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  /* the name of a Sunday, as the Prayer Book gives it */
  function sundayName(S) {
    const [y] = ymd(S);
    const A = advent1(y), E = easter(y);
    const [, m, d] = ymd(S);
    if (m === 12 && d > 25) return 'First Sunday after Christmas';
    if (S >= A) return ORD[(S - A) / 7] + ' Sunday in Advent';
    const jan6 = dn(y, 1, 6);
    if (S < jan6) { // 1 to 5 January
      const prevSun = S - 7, [, pm, pd] = ymd(prevSun);
      return (pm === 12 && pd > 25) ? 'Second Sunday after Christmas' : 'First Sunday after Christmas';
    }
    if (S === jan6) return 'Epiphany';
    if (S < E - 63) return ORD[Math.floor((S - jan6 - 1) / 7)] + ' Sunday after the Epiphany';
    const k = (S - E) / 7;
    const fixed = { '-9': 'Septuagesima', '-8': 'Sexagesima', '-7': 'Quinquagesima', '-6': 'First Sunday in Lent', '-5': 'Second Sunday in Lent',
      '-4': 'Third Sunday in Lent', '-3': 'Fourth Sunday in Lent', '-2': 'Fifth Sunday in Lent', '-1': 'Sixth Sunday in Lent (Palm Sunday)', '0': 'Easter Day',
      '1': 'First Sunday after Easter', '2': 'Second Sunday after Easter', '3': 'Third Sunday after Easter', '4': 'Fourth Sunday after Easter',
      '5': 'Fifth Sunday after Easter', '6': 'Sunday after Ascension Day', '7': 'Whitsunday (Pentecost)', '8': 'Trinity Sunday' };
    if (fixed[k] !== undefined) return fixed[k];
    // Sundays after Trinity
    const n = k - 8, T = (A - (E + 56)) / 7 - 1;   // T = number of Sundays after Trinity this year
    if (n === T) return 'Twenty-fifth Sunday after Trinity'; // always used on the Sunday next before Advent
    if (n >= 25) { const extra = T - 25; return ORD[7 - extra + (n - 25) - 1] + ' Sunday after the Epiphany'; }
    return ORD[n - 1] + ' Sunday after Trinity';
  }

  const SAINTS = [
    [11, 30, 'St. Andrew'], [12, 21, 'St. Thomas the Apostle'], [12, 26, 'St. Stephen'], [12, 27, 'St. John the Evangelist'],
    [12, 28, "Innocents' Day"], [1, 25, 'Conversion of St. Paul'], [2, 2, 'Purification of the Virgin Mary'], [2, 24, 'St. Matthias'],
    [3, 25, 'Annunciation of our Lady'], [4, 25, 'St. Mark'], [5, 1, 'St. Philip and St. James'], [6, 11, 'St. Barnabas'],
    [6, 24, 'St. John Baptist'], [6, 29, 'St. Peter'], [7, 25, 'St. James the Apostle'], [8, 24, 'St. Bartholomew the Apostle'],
    [9, 21, 'St. Matthew the Apostle'], [9, 29, 'St. Michael and all Angels'], [10, 18, 'St. Luke the Evangelist'],
    [10, 28, 'St. Simon and St. Jude, Apostles'], [11, 1, "All Saints' Day"]
  ];
  const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  function saintOn(n) {
    const [y, m, d] = ymd(n);
    for (const [sm, sd, name] of SAINTS) {
      let day = sd;
      if (name === 'St. Matthias' && leap(y)) day = 25;
      if (sm === m && day === d) return name;
    }
    return null;
  }
  /* movable and fixed feasts that are not Sundays */
  function feastOn(n) {
    const [y, m, d] = ymd(n), E = easter(y);
    if (m === 12 && d === 25) return 'Christmas Day';
    if (m === 1 && d === 1) return 'Circumcision of our Lord';
    if (m === 1 && d === 6) return 'Epiphany';
    const map = { '-46': 'Ash Wednesday', '-4': 'Wednesday before Easter', '-3': 'Thursday before Easter', '-2': 'Good Friday',
      '-1': 'Easter Even', '1': 'Monday in Easter Week', '2': 'Tuesday in Easter Week', '39': 'Ascension Day',
      '50': 'Monday in Whitsun Week', '51': 'Tuesday in Whitsun Week' };
    return map[n - E] || null;
  }
  /* the collect that governs the week: last Sunday's, or a feast that began the week */
  function weekCollect(n) {
    const [y] = ymd(n), E = easter(y);
    const cands = [];
    const S = n - dow(n); cands.push([S, sundayName(S)]);
    const add = (day, name) => { if (day <= n) cands.push([day, name]); };
    add(dn(y, 12, 25), 'Christmas Day'); add(dn(y - 1, 12, 25), 'Christmas Day');
    add(dn(y, 1, 1), 'Circumcision of our Lord'); add(dn(y, 1, 6), 'Epiphany');
    add(E - 46, 'Ash Wednesday'); add(E + 39, 'Ascension Day');
    cands.sort((a, b) => b[0] - a[0]);
    return cands[0][1];
  }

  /* ---------- matching names across the tables ---------- */
  function variants(s) {
    const norm = x => x.toLowerCase().replace(/st\./g, 'st').replace(/[’'.,]/g, '').replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim();
    const out = [norm(s.replace(/\(.*?\)/g, ''))];
    const p = s.match(/\((.*?)\)/); if (p) out.push(norm(p[1]));
    return out;
  }
  function find(list, name) {
    const a = variants(name);
    return list.find(x => variants(x.name).some(b => a.some(c => c === b || c.startsWith(b + ' ') || b.startsWith(c + ' ')))) || null;
  }
  const collect = name => find(D.collects, name);

  /* ---------- the day ---------- */
  function resolve(date, office) {
    const n = dn(date.getFullYear(), date.getMonth() + 1, date.getDate());
    const [y, m, d] = ymd(n), E = easter(y), A = advent1(y);
    const isSun = dow(n) === 0;
    const sun = isSun ? sundayName(n) : null;
    const feast = feastOn(n), saint = saintOn(n);
    const title = [sun, feast, saint].filter(Boolean);

    // collects
    const names = [];
    if (office === 'evening') {
      // the collect of a Sunday or holy day is said at the Evening Prayer before it
      const t = n + 1, tSun = dow(t) === 0 ? sundayName(t) : null, tSaint = saintOn(t), tFeast = feastOn(t);
      if (tSaint) names.push(tSaint);
      if (saint && !tSaint) names.push(saint);
      names.push(tSun || tFeast || feast || weekCollect(n));
    } else {
      if (saint) names.push(saint);
      names.push(feast || sun || weekCollect(n));
    }
    const advent = n >= A && n < dn(y, 12, 25);
    const lent = n >= E - 46 && n < E;
    if (advent) names.push('First Sunday in Advent');
    if (lent) names.push('Ash Wednesday');
    const collects = [...new Set(names)].map(collect).filter(Boolean);

    // lessons
    // in a leap year the 24th of February is read twice, and St. Matthias falls on the 25th
    let td = d;
    if (m === 2 && leap(y) && d >= 24) td = d === 24 ? 23 : d - 1;
    const row = D.daily[MONTHS[m - 1]][String(td)] || { morning: {}, evening: {} };
    const key = office === 'evening' ? 'evensong' : 'mattins';
    const L = { first: row[office].first, second: row[office].second };
    const privileged = sun && /Advent|Lent|Easter|Whitsunday|Trinity Sunday|Palm/.test(sun);
    const holy = feast || saint ? find(D.proper.holyDays, feast || saint) : null;
    const sunP = sun ? find(D.proper.sundays.flatMap(s => s.entries), sun) : null;
    // apply the lower in precedence first, so the higher one wins
    const order = privileged ? [holy, sunP] : [sunP, holy];
    for (const p of order) {
      if (!p) continue;
      const v = p[key];
      if (typeof v === 'string') L.first = v;
      else if (v) { if (v.first) L.first = v.first; if (v.second) L.second = v.second; }
    }

    // psalms
    let psalms;
    const proper = feast || sun ? D.properPsalms.find(p => [feast, sun].some(x => x && variants(x)[0] === variants(p.name)[0])) : null;
    if (proper) psalms = proper[key].map(String);
    else psalms = D.cycle[String(Math.min(d, 30))][office];

    // the liturgical day, as the Prayer Book would name it
    const clean = x => /Palm Sunday/.test(x) ? 'Palm Sunday' : x.replace(/\s*\(.*?\)/, '');
    const the = x => /^(First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth|Thirteenth|Fourteenth|Fifteenth|Sixteenth|Seventeenth|Eighteenth|Nineteenth|Twentieth|Twenty|Sunday|Epiphany|Circumcision)/.test(x) ? 'the ' + x : x;
    const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    let liturgical = sun ? clean(sun) : feast ? clean(feast) : `${WD[dow(n)]} after ${the(clean(weekCollect(n)))}`;
    if (/^the /.test(liturgical)) liturgical = 'The' + liturgical.slice(3);
    if (sun && !/^(Easter|Whitsunday|Trinity|Palm|Septuagesima|Sexagesima|Quinquagesima|Epiphany)/.test(liturgical)) liturgical = 'The ' + liturgical;
    return { n, date, office, title, sun, feast, saint, collects, liturgical, lessons: L, psalms, day: d, isEaster: n === E,
      easterWeek: n > E && n <= E + 6, season: advent ? 'Advent' : lent ? 'Lent' : '' };
  }

  /* ---------- reading the King James text ---------- */
  const FILES = {
    'genesis': 'gen', 'exodus': 'exod', 'leviticus': 'lev', 'numbers': 'num', 'deuteronomy': 'deut', 'joshua': 'josh', 'judges': 'judg',
    'ruth': 'ruth', '1 samuel': '1sam', '2 samuel': '2sam', '1 kings': '1kgs', '2 kings': '2kgs', '1 chronicles': '1chr', '2 chronicles': '2chr',
    'ezra': 'ezra', 'nehemiah': 'neh', 'esther': 'esth', 'job': 'job', 'psalms': 'ps', 'proverbs': 'prov', 'ecclesiastes': 'eccl',
    'song of solomon': 'song', 'isaiah': 'isa', 'jeremiah': 'jer', 'lamentations': 'lam', 'ezekiel': 'ezek', 'daniel': 'dan', 'hosea': 'hos',
    'joel': 'joel', 'amos': 'amos', 'obadiah': 'obad', 'jonah': 'jonah', 'micah': 'mic', 'nahum': 'nah', 'habakkuk': 'hab', 'habbakuk': 'hab',
    'zephaniah': 'zeph', 'haggai': 'hag', 'zechariah': 'zech', 'malachi': 'mal', 'matthew': 'matt', 'mark': 'mark', 'luke': 'luke',
    'john': 'john', 'acts': 'acts', 'romans': 'rom', '1 corinthians': '1cor', '2 corinthians': '2cor', 'galatians': 'gal', 'ephesians': 'eph',
    'philippians': 'phil', 'colossians': 'col', '1 thessalonians': '1thess', '2 thessalonians': '2thess', '1 timothy': '1tim', '2 timothy': '2tim',
    'titus': 'titus', 'philemon': 'phlm', 'hebrews': 'heb', 'james': 'jas', '1 peter': '1pet', '2 peter': '2pet', '1 john': '1john',
    '2 john': '2john', '3 john': '3john', 'jude': 'jude', 'revelation': 'rev',
    'ecclesiasticus': 'sir', 'wisdom': 'wis', 'tobit': 'tob', 'judith': 'jdt', 'baruch': 'bar', 'susanna': 'sus', 'bel and the dragon': 'bel',
    '1 maccabees': '1macc', '2 maccabees': '2macc', '1 esdras': '1esd', '2 esdras': '2esd'
  };
  const APOCRYPHA = new Set(['sir', 'wis', 'tob', 'jdt', 'bar', 'sus', 'bel', '1macc', '2macc', '1esd', '2esd']);
  function parseRef(ref) {
    return ref.split(';').map(s => s.trim()).filter(Boolean).map(s => {
      const m = s.match(/^(.+?)(?:\s+(\d+)(?::(\d+))?(?:-(?:(\d+):)?(\d+))?)?$/);
      const book = m[1].trim(), file = FILES[book.toLowerCase()];
      const c1 = +(m[2] || 1), v1 = m[3] ? +m[3] : null;
      let c2 = c1, v2 = null;
      if (m[5]) { if (m[4]) { c2 = +m[4]; v2 = +m[5]; } else if (v1 != null) v2 = +m[5]; else c2 = +m[5]; }
      return { label: s.replace(/^Habbakuk/, 'Habakkuk'), book, file, c1, v1, c2, v2 };
    });
  }
  async function loadBook(file) {
    if (!KJV[file]) KJV[file] = fetch(base + 'kjv/' + file + '.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
    return KJV[file];
  }
  async function lessonHTML(ref) {
    let h = '';
    for (const p of parseRef(ref)) {
      if (!p.file) { h += `<p class="muted">${esc(p.label)}</p>`; continue; }
      const b = await loadBook(p.file);
      for (let c = p.c1; c <= p.c2; c++) {
        const vs = b.ch[String(c)] || [];
        const from = c === p.c1 && p.v1 ? p.v1 : 1;
        const to = c === p.c2 && p.v2 ? p.v2 : Infinity;
        if (p.c2 > p.c1) h += `<p class="chap">Chapter ${c}</p>`;
        h += '<p>' + vs.filter(([v]) => +v >= from && +v <= to).map(([v, t]) => `<b class="verse-num">${v}</b>${esc(t)} `).join('') + '</p>';
      }
    }
    return h;
  }

  /* ---------- setting out the office ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const rub = t => t ? `<p class="rubric">${esc(t)}</p>` : '';
  const head = t => `<h3>${esc(t)}</h3>`;
  const para = t => `<p>${esc(t)}</p>`;
  const SPK = { minister: 'Priest.', people: 'Answer.', all: '', priest: 'Priest.' };
  const vers = list => '<div class="versicles">' + (list || []).map(v => `<p><span class="spk">${SPK[v.speaker] || ''}</span> ${esc(v.text)}</p>`).join('') + '</div>';
  const canticle = c => c ? head(c.title) + (c.rubric ? rub(c.rubric) : '') + '<div class="cant">' + c.text.split('\n').map(l => {
    const [a, b] = l.split(/\s:\s/); return b ? `<p>${esc(a)} :<br><span class="half">${esc(b)}</span></p>` : `<p>${esc(l)}</p>`;
  }).join('') + '</div>' : '';
  function psalm(ref) {
    const [num, range] = String(ref).split(':');
    const [from, to] = range ? range.split('-').map(Number) : [1, Infinity];
    const parts = PS[num];
    if (!parts) return '';
    let h = `<h4>Psalm ${esc(ref)}</h4>`;
    for (const part of parts) {
      const vs = part.v.filter(([v]) => +v >= from && +v <= to);
      if (!vs.length) continue;
      if (part.t && parts.length > 1) h += `<p class="ptitle">${esc(part.t)}</p>`;
      h += '<div class="cant">' + vs.map(([v, t]) => {
        const [a, b] = t.split(/\s\*\s/);
        return `<p><b class="verse-num">${v}</b>${esc(a)}${b ? ` *<br><span class="half">${esc(b)}</span>` : ''}</p>`;
      }).join('') + '</div>';
    }
    return h + '<div class="cant gloria">' + D.common.gloria_patri.split('\n').map(l => `<p>${esc(l)}</p>`).join('') + '</div>';
  }

  function compose(r) {
    const O = D.offices[r.office], C = D.common;
    let h = '';
    const sentences = (C.openingSentences || []).filter(s => s.label === 'General' || s.label === r.season);
    const sent = r.season ? sentences.find(s => s.label === r.season) : sentences[r.day % sentences.length];
    h += rub(O.openingRubric);
    if (sent) h += `<p class="sentence">${esc(sent.text)}</p>`;
    h += para(C.exhortation);
    h += rub(C.confession_rubric) + para(C.confession);
    h += rub(C.absolution_rubric) + para(C.absolution_priest);
    h += rub(O.lordsPrayerOpeningRubric) + para(C.lords_prayer_opening || C.lords_prayer);
    h += rub(O.openingVersiclesRubric) + vers(O.openingVersicles);
    if (r.office === 'morning') {
      if (r.isEaster || r.easterWeek) h += canticle(C.easterAnthems);
      else if (r.day !== 19) h += canticle(C.venite);
    }
    h += head('The Psalms') + rub(O.psalmsRubric);
    h += `<div class="psalms" data-ps="${r.psalms.join(',')}"></div>`;
    h += head('The First Lesson') + `<p class="lessonref">${esc(r.lessons.first || 'No lesson is appointed')}</p><div class="lesson" data-ref="${esc(r.lessons.first || '')}"></div>`;
    const cs = O.canticles || {};
    h += canticle(D.canticles[(cs.afterFirst || [])[0]]);
    h += head('The Second Lesson') + `<p class="lessonref">${esc(r.lessons.second || 'No lesson is appointed')}</p><div class="lesson" data-ref="${esc(r.lessons.second || '')}"></div>`;
    h += canticle(D.canticles[(cs.afterSecond || [])[0]]);
    h += rub(O.creedRubric || C.creed_rubric) + head("The Apostles' Creed") + para(C.apostles_creed);
    h += rub(O.prayersRubric) + vers(O.preces);
    h += rub(O.lordsPrayerRubric) + para(C.lords_prayer);
    h += rub(O.suffragesRubric) + vers(C.suffrages);
    h += rub(O.collectsRubric);
    h += head('The Collect of the Day');
    for (const c of r.collects) h += `<p class="cname">${esc(c.name)}</p>` + para(c.text);
    for (const c of D.fixedCollects.filter(c => c.office === r.office)) h += head(c.title) + para(c.text);
    h += rub(C['state_prayers_rubric_' + r.office]);
    for (const p of C.prayers || []) h += head(p.title) + para(p.text);
    h += head('The Grace') + para(C.grace);
    h += rub(O.endRubric);
    return h;
  }

  async function load() {
    if (D) return;
    const [a, b] = await Promise.all([fetch(base + 'office.json').then(r => r.json()), fetch(base + 'psalter.json').then(r => r.json())]);
    D = a; PS = b;
  }
  async function render(el, date, office) {
    await load();
    const r = resolve(date, office);
    el.innerHTML = compose(r);
    el.querySelector('.psalms').innerHTML = r.psalms.map(psalm).join('');
    for (const div of el.querySelectorAll('.lesson')) {
      if (!div.dataset.ref) continue;
      div.innerHTML = '<p class="muted">Opening…</p>';
      lessonHTML(div.dataset.ref).then(h => { div.innerHTML = h; }).catch(() => { div.innerHTML = '<p class="muted">This lesson could not be opened. Please check your connection.</p>'; });
    }
    return r;
  }
  root.BCP = { render, resolve, load, parseRef, sundayName, _dn: dn, apocrypha: f => APOCRYPHA.has(f) };
})(window);
