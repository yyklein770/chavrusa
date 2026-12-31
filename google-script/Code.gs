// Chavrusa app: all the rules live here. The live app (Code.gs) and the preview both run this same file.
var NO_FREE_MISS = '2026-12-13';   // from Week 13-14 every missed log costs 10. Earlier weeks keep the old rule (first one free).
var MISS_15 = '2026-12-27';        // from Week 15-16 every missed log costs 15
var PARTS = ['gemara', 'rashi', 'tosfos'];

function nameKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z\u05d0-\u05ea ,]/g, '').split(/[ ,]+/).filter(String).sort().join(' ');
}
function cleanName(s) {
  var p = String(s || '').split(',');
  return p.length > 1 ? p[0].trim() + ', ' + p.slice(1).join(' ').trim() : String(s || '').trim();
}
function avg(a) {
  a = a.filter(function (x) { return x !== null && x !== '' && x !== undefined; });
  return a.length ? a.reduce(function (s, x) { return s + Number(x); }, 0) / a.length : null;
}
function rnd(x) { return x === null ? null : Math.round(x); }

// Days when nobody got a single Hachona question right had no working quiz, so they are not counted as a quiz.
function dropDeadQuizzes(rows) {
  var by = {};
  rows.forEach(function (r) { (by[r.date] = by[r.date] || []).push(r); });
  Object.keys(by).forEach(function (d) {
    if (by[d].length >= 5 && by[d].every(function (r) { return !r.right; })) by[d].forEach(function (r) { r.total = 0; });
  });
  return rows;
}

// Whole-number points that always add up to the total
function points(raw, total) {
  var f = raw.map(Math.floor), left = total - f.reduce(function (a, b) { return a + b; }, 0);
  raw.map(function (x, i) { return [x - f[i], i]; }).sort(function (a, b) { return b[0] - a[0]; }).forEach(function (x) { if (left > 0 && raw[x[1]] > 0) { f[x[1]]++; left--; } });
  return f;
}
function classDays(db, from, to) {
  var s = {};
  db.checkins.forEach(function (c) { if (c.date >= from && c.date <= to) s[c.date] = 1; });
  return Object.keys(s).sort();
}

// Same math as the Summary tab: Outside 25%, Inside 25%, Hasmoda 50%, then -15 per missed log (-10 before Week 15-16).
// Chazora Inside can be taken off for one bochur. It then leaves the whole two weeks it was taken off in, and older grades stay as they were.
function noInside(db, name, p, today) {
  if (!skips(find(db.bochurim, 'name', name), 'inside')) return false;
  if (today <= p.end) return today >= p.start;
  var last = db.checkins.filter(function (c) { return c.name === name && c.date >= p.start && c.date <= p.end && c.out !== null; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).pop();
  return !!last && last.inn === null;
}
function stats(db, name, p, today) {
  var days = classDays(db, p.start, p.end);
  var mine = db.checkins.filter(function (c) { return c.name === name && c.date >= p.start && c.date <= p.end; });
  var logged = {}, away = {};
  var off = noInside(db, name, p, today);
  mine.forEach(function (c) { logged[c.date] = 1; });
  db.absent.forEach(function (a) { if (a.name === name) away[a.date] = 1; });
  var pct = function (k, max) { var v = avg(mine.map(function (c) { return c[k]; })); return v === null ? null : v / max * 100; };
  var out = pct('out', 5), inn = off ? null : pct('inn', 5), has = pct('has', 10);
  var hach = avg(mine.filter(function (c) { return c.total > 0; }).map(function (c) { return c.right / c.total * 100; }));
  var w = 0, sum = 0;
  [[out, 1], [inn, 1], [has, 2]].forEach(function (x) { if (x[0] !== null) { w += x[1]; sum += x[0] * x[1]; } });
  var grade = w ? sum / w : null;
  var K = [['has', has, 2], ['out', out, 1], ['inn', inn, 1]].filter(function (x) { return x[1] !== null; });
  var got = points(K.map(function (x) { return x[1] * x[2] / w; }), rnd(grade) || 0);
  var missed = days.filter(function (d) { return !logged[d] && !away[d] && d !== today; }).length;
  var cut = (p.start >= MISS_15 ? 15 : 10) * (p.start >= NO_FREE_MISS ? missed : Math.max(0, missed - 1));
  return { label: p.label, start: p.start, end: p.end, out: rnd(out), inn: rnd(inn), has: rnd(has), hach: rnd(hach),
    grade: rnd(grade), pts: K.map(function (x, i) { return { k: x[0], got: got[i], max: Math.round(100 * x[2] / w) }; }),
    share: grade === null ? null : [(has === null ? grade : has) / 2, (out === null ? grade : out) / 4, (inn === null ? grade : inn) / 4],
    avgs: [avg(mine.map(function (c) { return c.out; })), off ? null : avg(mine.map(function (c) { return c.inn; })), avg(mine.map(function (c) { return c.has; })), hach === null ? null : hach / 50], days: days.length, logged: Object.keys(logged).length, missed: missed, away: days.filter(function (d) { return !logged[d] && away[d]; }).length, cut: cut,
    final: grade === null ? null : Math.round(Math.max(0, grade - cut)),
    hasFinal: has === null ? null : Math.round(Math.max(0, has - cut)) };
}

// Each class day in these weeks, with what he put in for each part
// Sundays have no check-in, only the reading test
function sunday(d) { return new Date(d + 'T12:00:00Z').getUTCDay() === 0; }
function dayStrip(db, name, p, now) {
  if (!p) return [];
  var off = noInside(db, name, p, now.date);
  return classDays(db, p.start, p.end).map(function (d) {
    var c = db.checkins.filter(function (x) { return x.name === name && x.date === d; }).pop();
    return { date: d, id: c ? c.id : null, edited: !!(c && c.said), by: c && c.by || '', has: c ? c.has : null, out: c ? c.out : null, inn: c && !off ? c.inn : null, right: c ? c.right : null, total: c ? c.total : null, state: c ? 'in' : db.absent.some(function (a) { return a.name === name && a.date === d; }) ? 'away' : d === now.date ? 'open' : 'missed' };
  });
}

function streak(db, name, today) {
  var days = classDays(db, '0000', '9999').reverse(), n = 0;
  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    if (db.checkins.some(function (c) { return c.name === name && c.date === d; })) n++;
    else if (d === today || db.absent.some(function (a) { return a.name === name && a.date === d; })) continue;
    else break;
  }
  return n;
}

function find(list, k, v) { for (var i = 0; i < list.length; i++) if (list[i][k] === v) return list[i]; return null; }
// Some bochurim aren't asked everything. b.skip lists what is left out: chazora, hachona
function skips(b, k) { return String(b && b.skip || '').split(',').indexOf(k) >= 0; }
function myQuestions(day, b) {
  if (skips(b, 'hachona')) return [];
  // two questions a day, never more
  return (day.questions || []).slice(0, 2).map(function (q, i) { return { i: i, part: q.part, q: q.q, options: q.options, correct: q.correct }; })
    .filter(function (q) { return q.part === 'all' || b[q.part]; });
}
function gradeEntry(day, b, answers) {
  var qs = myQuestions(day, b);
  return { total: qs.length, right: qs.filter(function (q) { return Number(answers[q.i]) === Number(q.correct) && answers[q.i] !== undefined; }).length };
}

function bochurView(db, name, now) {
  var b = find(db.bochurim, 'name', name), day = find(db.days, 'date', now.date);
  var entry = db.checkins.filter(function (c) { return c.name === name && c.date === now.date; }).pop() || null;
  var today = { date: now.date, open: !!day && !sunday(now.date), sunday: sunday(now.date), entry: entry, away: db.absent.some(function (a) { return a.name === name && a.date === now.date; }) };
  if (day) {
    today.chazora = !!day.chazora && !skips(b, 'chazora'); today.noInn = skips(b, 'inside');
    // The right answers never leave the server. After he submits he gets only his score, since others may not have taken it yet.
    today.questions = entry ? [] : myQuestions(day, b).map(function (q) { return { i: q.i, part: q.part, q: q.q, options: q.options }; });
  }
  today.miv = mivAsks(b, now.date); today.notes = mivNotes(db, now.date); today.due = mivDue(db, b, now.date);
  if (entry) today.entry = { date: entry.date, out: entry.out, inn: skips(b, 'inside') ? null : entry.inn, has: entry.has, right: entry.right, total: entry.total, edited: !!entry.said };
  var ps = db.periods.filter(function (p) { return p.start <= now.date; }).map(function (p) { return stats(db, name, p, now.date); })
    .filter(function (s) { return s.days; });
  if (entry && ps.length && ps[ps.length - 1].end >= now.date) {      // his two-week grade without today, next to the one with today
    var cur = ps[ps.length - 1], was = stats({ checkins: db.checkins.filter(function (c) { return !(c.name === name && c.date === now.date); }), absent: db.absent, bochurim: db.bochurim }, name, cur, now.date);
    if (was.final !== null) {
      var best = null, up = cur.final - was.final;
      cur.pts.forEach(function (x) { var o = was.pts.filter(function (y) { return y.k === x.k && y.max === x.max; })[0], d = o ? x.got - o.got : 0; if (d * up > 0 && (!best || Math.abs(d) > Math.abs(best.d))) best = { k: x.k, d: d }; });
      today.moved = { from: was.final, to: cur.final, part: best && best.k };
    }
  }
  return { role: 'bochur', name: name, parts: PARTS.filter(function (p) { return b[p]; }), today: today, periods: ps, skip: b.skip || '', miv: mivView(db, name, now), daf: dafView(db, b, now), kit: kitView(db, b, now), reading: readingView(db, name, now), strip: dayStrip(db, name, ps[ps.length - 1], now), strips: ps.map(function (p) { return dayStrip(db, name, p, now); }), streak: streak(db, name, now.date),
    entries: db.checkins.filter(function (c) { return c.name === name; }).sort(function (a, c) { return a.date < c.date ? -1 : a.date > c.date ? 1 : 0; })
      .map(function (c) { return { id: c.id, date: c.date, out: c.out, inn: c.inn, has: c.has, right: c.right, total: c.total, note: c.note, edited: !!c.said }; }) };
}

function staffView(db, now) {
  var act = db.bochurim.filter(function (b) { return b.active; });
  var ps = db.periods.filter(function (p) { return classDays(db, p.start, p.end).length || (p.start <= now.date && p.end >= now.date); });
  return { role: 'staff', date: now.date, periods: ps, allPeriods: db.periods,
    bochurim: act.map(function (b) {
      var e = db.checkins.filter(function (c) { return c.name === b.name && c.date === now.date; }).pop() || null;
      return { name: b.name, gemara: !!b.gemara, rashi: !!b.rashi, tosfos: !!b.tosfos, skip: b.skip || '', plan: b.plan || '', hasPw: !!b.hash, entry: e,
        away: db.absent.some(function (a) { return a.name === b.name && a.date === now.date; }),
        stats: ps.map(function (p) { return stats(db, b.name, p, now.date); }) };
    }),
    daf: dafList(db), kitzur: kitList(db), alerts: kitAlerts(db, now), miv: mivStaff(db, now), days: db.days, tests: db.tests || [], readings: (db.readings || []).map(function (r) { var o = JSON.parse(JSON.stringify(r)); o.score = testScore(r); return o; }) };
}

function num(x, max) {
  if (x === null || x === undefined || x === '') return null;
  x = Number(x);
  if (!(x >= 0 && x <= max) || x % 1) throw new Error('That score is out of range.');
  return x;
}
function setPw(db, b, pw, sys) { b.salt = sys.random(); b.hash = sys.hash(b.salt, String(pw)); db.save('bochurim', b); }

function checkIn(db, b, p, now, by) {
  var day = find(db.days, 'date', now.date);
  if (sunday(now.date)) throw new Error('There is no check-in on Sundays.');
  if (!day) throw new Error("Today's check-in isn't open yet.");
  if (db.checkins.some(function (c) { return c.name === b.name && c.date === now.date; })) throw new Error(by ? 'He already checked in today.' : 'You already checked in today.');
  if (!p.confirm) throw new Error('Please confirm that this is honest.');
  var chz = day.chazora && !skips(b, 'chazora'), ins = chz && !skips(b, 'inside');
  var e = { id: now.date + '|' + b.name, date: now.date, name: b.name, out: chz ? num(p.out, 5) : null, inn: ins ? num(p.inn, 5) : null,
    has: num(p.has, 10), answers: {}, note: String(p.note || '').slice(0, 500), ts: now.ts, by: by };
  if (e.has === null || (chz && e.out === null) || (ins && e.inn === null)) throw new Error('Please answer every question.');
  myQuestions(day, b).forEach(function (q) {
    if (p.answers[q.i] === undefined) throw new Error('Please answer every question.');
    e.answers[q.i] = Number(p.answers[q.i]);
  });
  var mv = mivAsks(b, now.date) ? mivAnswers(p.miv, mivNotes(db, now.date)) : null;
  var g = gradeEntry(day, b, e.answers); e.right = g.right; e.total = g.total;
  db.add('checkins', e);
  if (mv) { var mr = mivRow(db, now.date, b.name); mr.on = mv.on; mr.ritz = mv.ritz; mr.hach = mv.hach; mr.miss = mivNotes(db, now.date) ? String(mv.miss) : ''; mr.ts = now.ts; db.save('mivtza', mr); }
}
// ---- Weekly reading test: 2 of the paragraphs (28 each), 6 of the words (4 each), and 20 for his marked Gemara
var RT = { p: 2, pv: 28, w: 6, wv: 4, gv: 20 };
var PLACE = ['Gemara', 'Rashi', 'Tosfos'];
function items(a) {
  return (a || []).map(function (x) { return { s: PLACE.indexOf(x.s) >= 0 ? x.s : 'Gemara', t: String(x.t || '').replace(/\s+/g, ' ').trim().slice(0, 1500) }; }).filter(function (x) { return x.t; });
}
function picked(o, n, max) {      // his answers, only for questions that exist, blanks left out
  var r = {}; for (var i = 0; i < n; i++) { var v = String(o && o[i] || '').trim().slice(0, max); if (v) r[i] = v; } return r;
}
function count(o) { return Object.keys(o || {}).length; }
function testOpen(t, r, now) {      // open from its time until the end of that day, or on a day staff opened it for him
  if (r && r.again === now.date) return true;
  return t.date === now.date && now.ts >= t.date + ' ' + t.time + ':00';
}
function testScore(r) {
  if (!r) return null;
  var a = r.answers || {}, m = r.marks || {}, sum = function (k) { var n = 0; Object.keys(a[k] || {}).forEach(function (i) { n += Number(m[k] && m[k][i]) || 0; }); return n; };
  var left = !r.done || m.g === null || m.g === undefined || ['p', 'w'].some(function (k) { return Object.keys(a[k] || {}).some(function (i) { return !m[k] || m[k][i] === undefined || m[k][i] === null; }); });
  return { p: sum('p'), w: sum('w'), g: Number(m.g) || 0, total: sum('p') + sum('w') + (Number(m.g) || 0), full: !left };
}
function row(db, t, name) { return find(db.readings, 'id', t.id + '|' + name); }
function newRow(t, name) { return { id: t.id + '|' + name, date: t.date, name: name, done: '', again: '', answers: null, marks: null, ts: '' }; }
// What a bochur sees: nothing about the questions until it opens, and no marks until staff shows them
function readingView(db, name, now) {
  var out = { test: null, past: [] };
  (db.tests || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (t) {
    var r = row(db, t, name), done = !!(r && r.done), open = !done && testOpen(t, r, now), z = testScore(r);
    if (t.shown && done && z.full) out.past.push({ label: t.label, date: t.date, p: z.p, w: z.w, g: z.g, total: z.total });
    if (open) out.test = { id: t.id, label: t.label, state: 'open', late: t.date !== now.date, paras: t.paras, words: t.words, need: RT, prev: r && r.answers || null };
    else if (done && !(t.shown && z.full) && (t.date === now.date || r.again === now.date) && !(out.test && out.test.state === 'open')) out.test = { id: t.id, label: t.label, state: 'done' };
    else if (!done && t.date === now.date && !out.test) out.test = { id: t.id, label: t.label, state: 'soon', time: t.time };
  });
  return out;
}
function takeTest(db, b, p, now) {
  var t = find(db.tests, 'id', p.id), r = t && row(db, t, b.name);
  if (!t) throw new Error('This test isn\'t there anymore.');
  if (r && r.done) throw new Error('You already handed in this test.');
  if (!testOpen(t, r, now)) throw new Error('This test isn\'t open now. Speak to Rabbi Klein.');
  var a = { p: picked(p.p, t.paras.length, 3000), w: picked(p.w, t.words.length, 200) };
  if (count(a.p) > RT.p) throw new Error('Translate only ' + RT.p + ' paragraphs. Clear the extra one.');
  if (count(a.w) > RT.w) throw new Error('Translate only ' + RT.w + ' words. Clear the extra ones.');
  if (!count(a.p) && !count(a.w)) throw new Error('Nothing is filled in yet.');
  r = r || newRow(t, b.name);
  if (r.marks) ['p', 'w'].forEach(function (k) { Object.keys(r.marks[k] || {}).forEach(function (i) { if (!r.answers || !r.answers[k] || r.answers[k][i] !== a[k][i]) delete r.marks[k][i]; }); });      // what he changed has to be marked again
  r.answers = a; r.done = 'yes'; r.ts = now.ts;
  db.save('readings', r);
}
function staffTests(db, action, p, now, t) {      // returns true when it was one of these
  var x = p && p.id ? find(db.tests, 'id', p.id) : null;
  if (action === 'saveTest') {
    var P = items(p.paras), W = items(p.words);
    if (!/^\d{4}-\d\d-\d\d$/.test(p.date) || !/^\d\d:\d\d$/.test(p.time)) throw new Error('Pick a day and a time.');
    if (!String(p.label || '').trim()) throw new Error('Give the test a name, like the week.');
    if (P.length < RT.p) throw new Error('Put in at least ' + RT.p + ' paragraphs.');
    if (W.length < RT.w) throw new Error('Put in at least ' + RT.w + ' words.');
    if (db.tests.some(function (o) { return o.date === p.date && o !== x; })) throw new Error('There is already a test on that day.');
    if (x && db.readings.some(function (r) { return r.done && r.id.indexOf(x.id + '|') === 0; }) && (P.length !== x.paras.length || W.length !== x.words.length)) throw new Error('Someone already took this test, so you can fix the wording but not add or remove questions.');
    db.save('tests', { id: x ? x.id : 'r' + p.date + '-' + now.ts.replace(/\D/g, '').slice(8), date: p.date, time: p.time, label: String(p.label).trim().slice(0, 80), paras: P, words: W, shown: x ? x.shown : '' });
  } else if (action === 'delTest') {
    if (!x) return true;
    if (db.readings.some(function (r) { return r.done && r.id.indexOf(x.id + '|') === 0; })) throw new Error('Someone already took this test, so it can\'t be deleted.');
    db.del('tests', x.id);
  } else if (action === 'showTest') { if (!x) throw new Error('Pick a test.'); x.shown = p.on ? 'yes' : ''; db.save('tests', x);
  } else if (action === 'markTest') {
    if (!x || !t) throw new Error('Pick a bochur.');
    var r = row(db, x, t.name) || newRow(x, t.name), a = r.answers || {}, m = { p: {}, w: {}, g: null };
    var put = function (k, max) { Object.keys(a[k] || {}).forEach(function (i) { var v = p[k] ? num(p[k][i], max) : null; if (v !== null) m[k][i] = v; }); };
    put('p', RT.pv); put('w', RT.wv); m.g = num(p.g, RT.gv);
    r.marks = m; db.save('readings', r);
  } else if (action === 'openTest') {      // for a bochur who missed it, or to let him go back in
    if (!x || !t) throw new Error('Pick a bochur.');
    if (x.date > now.date) throw new Error('This test hasn\'t happened yet.');
    var q = row(db, x, t.name) || newRow(x, t.name); q.again = p.on ? now.date : ''; if (p.on) q.done = ''; db.save('readings', q);
  } else return false;
  return true;
}
var READ_COLS = ['Week', 'Date', 'Name', 'Paragraphs (56)', 'Words (24)', 'Marked Gemara (20)', 'Total (100)', 'Status'];
function readRows(db) {
  var rows = [];
  (db.tests || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (t) {
    db.bochurim.filter(function (b) { return b.active; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (b) {
      var r = row(db, t, b.name), z = testScore(r), ok = z && z.full;
      rows.push([t.label, t.date, b.name, ok ? z.p : '', ok ? z.w : '', ok ? z.g : '', ok ? z.total : '', ok ? 'Graded' : r && r.done ? 'Not graded yet' : db.absent.some(function (a) { return a.name === b.name && a.date === t.date; }) ? 'Away' : 'Not taken']);
    });
  });
  return rows;
}
// ---- Yud Shevat Mivtza 5787. Its own data (tabs mivtza and mivweek), next to the regular grades and never part of them.
var MV = { start: '2026-12-28', end: '2027-01-15', score: 80, test: 80, read: 75, marks: 4, weeks: [
  { id: '1', start: '2026-12-28', end: '2027-01-01', heb: 'י״ח - כ״ב טבת' }, { id: '2', start: '2027-01-03', end: '2027-01-08', heb: 'כ״ד - כ״ט טבת' }, { id: '3', start: '2027-01-10', end: '2027-01-15', heb: 'ב׳ - ז׳ שבט' }] };
var MPARTS = [['on', 10], ['ritz', 15], ['has', 20], ['inn', 20], ['hach', 10], ['miss', 25]];
function inMiv(d) { return d >= MV.start && d <= MV.end; }
function mivAsks(b, d) { return inMiv(d) && !sunday(d) && !skips(b, 'mivtza'); }
// No Chazora that day (Mondays) means there was no shiur the day before, so there are no notes to ask about
function mivNotes(db, d) { var x = find(db.days, 'date', d); return x ? !!x.chazora : new Date(d + 'T12:00:00Z').getUTCDay() !== 1; }
function mivWk(d) { return MV.weeks.filter(function (w) { return d <= w.end; })[0] || MV.weeks[MV.weeks.length - 1]; }
function mivVal(r, k) { return r ? r['x' + k] || r[k] || '' : ''; }      // what staff marked comes before what he wrote
function mivStep(d) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); }
function mivDay(db, name, d, now) {
  var c = db.checkins.filter(function (x) { return x.name === name && x.date === d; }).pop() || null, r = find(db.mivtza, 'id', d + '|' + name);
  var out = { date: d, state: c ? 'in' : db.absent.some(function (a) { return a.name === name && a.date === d; }) ? 'away' : d === now.date ? 'open' : 'missed', zero: !!(r && r.zero), score: null, parts: [] };
  var notes = mivNotes(db, d), who = find(db.bochurim, 'name', name), noInn = skips(who, 'mivinn') || skips(who, 'inside');      // for some, Chazora Inside isn't part of the Mivtza
  MPARTS.forEach(function (p) {
    if ((p[0] === 'miss' && !notes) || (p[0] === 'inn' && noInn)) return;
    var k = p[0], v = k === 'has' || k === 'inn' ? (c ? c[k] : null) : mivVal(r, k), got = 0;
    if (c && v === null) return;      // not asked, like Chazora on Mondays
    if (k === 'has') got = v * 2; else if (k === 'inn') got = v * 4;
    else if (k === 'miss') got = v === '' || v === 'none' ? 0 : Math.max(0, 25 - 2 * Number(v));
    else got = v === 'yes' ? p[1] : 0;
    out.parts.push({ k: k, max: p[1], got: got, v: v, fixed: !!(r && r['x' + k]) });
  });
  if (c) { var g = 0, m = 0; out.parts.forEach(function (x) { g += x.got; m += x.max; }); out.score = out.zero ? 0 : out.parts.some(function (x) { return x.v === ''; }) ? null : Math.round(g / m * 100); }      // nothing counts until the Mivtza part is filled in
  else if (out.state === 'missed' || (out.zero && out.state === 'open')) out.score = 0;      // a 0 from staff counts right away
  return out;
}
// The days that count so far, and the Monday to Thursday days still to come
function mivDays(db, name, from, to, now) {
  var ds = classDays(db, from, to).filter(function (d) { return d <= now.date && !sunday(d); }), left = 0;
  var L = ds.map(function (d) { return mivDay(db, name, d, now); });
  for (var d = from; d <= to; d = mivStep(d)) { var w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w > 0 && w < 5 && d >= now.date && ds.indexOf(d) < 0) left++; }
  return { days: L, left: left + L.filter(function (x) { return x.state === 'open' && x.score === null; }).length };
}
function mivRead(db, name, w, row, now, staff) {      // reading test of these weeks: from the app, or typed in by staff
  if (row && row.rd !== null && row.rd !== undefined) return [{ v: row.rd }];
  return (db.tests || []).filter(function (t) { return t.date >= w.start && t.date <= w.end && t.date <= now.date; }).map(function (t) {
    var r = find(db.readings || [], 'id', t.id + '|' + name), z = testScore(r);
    if (r && r.done) return z.full && (staff || t.shown) ? { v: z.total } : { wait: 1 };
    if (db.absent.some(function (a) { return a.name === name && a.date === t.date; })) return null;
    return t.date === now.date ? { wait: 1 } : { none: 1 };
  }).filter(Boolean);
}
// Shiur conduct marks: kept day by day, and a week is their total. A number typed in for the week comes first.
function mivMarks(db, name, w, row) {
  if (row && row.mk !== null && row.mk !== undefined) return row.mk;
  var L = (db.conduct || []).filter(function (c) { return c.name === name && c.date >= w.start && c.date <= w.end && c.n !== null; });
  return L.length ? L.reduce(function (t, c) { return t + c.n; }, 0) : null;
}
function mivSpan(db, name, W, now, staff) {
  var a = W[0].start, z = W[W.length - 1].end, D = mivDays(db, name, a, z, now), s = D.days.filter(function (x) { return x.score !== null; }).map(function (x) { return x.score; });
  var sum = s.reduce(function (x, y) { return x + y; }, 0), av = rnd(avg(s)), rows = W.map(function (w) { return find(db.mivweek, 'id', w.id + '|' + name); }), R = [];
  W.forEach(function (w, i) { R = R.concat(mivRead(db, name, w, rows[i], now, staff)); });
  var col = function (k) { var v = avg(rows.map(function (r) { return r ? r[k] : null; })); return v === null ? null : Math.round(v * 10) / 10; };
  var rd = rnd(avg(R.map(function (x) { return x.v === undefined ? null : x.v; }))), gt = col('gt'), mk = avg(W.map(function (w, i) { return mivMarks(db, name, w, rows[i]); }));
  if (mk !== null) mk = Math.round(mk * 10) / 10;
  var bad = R.some(function (x) { return x.none; }), wait = R.some(function (x) { return x.wait; });
  var G = [{ k: 'score', v: av, need: MV.score, ok: av === null ? null : av >= MV.score }, { k: 'test', v: gt, need: MV.test, ok: gt === null ? null : gt >= MV.test },
    { k: 'read', v: rd, need: MV.read, ok: bad ? false : rd !== null && rd < MV.read ? false : wait || rd === null ? null : true, wait: wait, none: bad }, { k: 'marks', v: mk, need: MV.marks, ok: mk === null ? null : mk <= MV.marks }];
  return { avg: av, days: D.days.map(function (x) { return { date: x.date, state: x.state, score: x.score, zero: x.zero }; }), left: D.left, over: z < now.date || (!D.left && s.length > 0),
    ask: D.left ? Math.ceil(((MV.score - .5) * (s.length + D.left) - sum) / D.left) : null, goals: G, good: G.every(function (g) { return g.ok !== false; }) };
}
function mivView(db, name, now, staff) {
  var b = find(db.bochurim, 'name', name);
  if (!b || skips(b, 'mivtza') || now.date < MV.start || now.date > '2027-01-24') return null;
  var w = mivWk(now.date), i = MV.weeks.indexOf(w), wk = mivSpan(db, name, [w], now, staff), all = mivSpan(db, name, MV.weeks, now, staff), d = mivDay(db, name, now.date, now);
  var past = all.days.filter(function (x) { return x.score !== null && x.date < now.date; }), last = past[past.length - 1];
  var cm = (db.conduct || []).filter(function (c) { return c.name === name && c.date >= w.start && c.date <= now.date && c.n !== null; }).sort(function (x, y) { return x.date < y.date ? 1 : -1; })[0];
  return { mark: cm ? { date: cm.date, n: cm.n } : null, week: Number(w.id), heb: w.heb, today: d.state === 'in' && d.score !== null ? d : null, last: last ? last.score : null, wk: wk, all: all,
    weeks: MV.weeks.slice(0, i + 1).map(function (x) { return { id: x.id, avg: x === w ? wk.avg : mivSpan(db, name, [x], now, staff).avg }; }) };
}
// Raffle: a good week in all four goals, with his marks in. Staff can let someone in himself.
function mivTickets(g, row) { if (row && row.ok === 'no') return 0; var in1 = row && row.ok === 'yes' || (g.good && g.goals[0].ok && g.goals[3].ok && !g.goals[2].wait); return in1 ? g.avg >= 90 ? 2 : 1 : 0; }
function mivStaff(db, now) {
  var L = db.bochurim.filter(function (b) { return b.active && !skips(b, 'mivtza'); }), ds = classDays(db, MV.start, MV.end).filter(function (d) { return !sunday(d); });
  if (inMiv(now.date) && !sunday(now.date) && ds.indexOf(now.date) < 0) ds.push(now.date);
  return { days: ds, out: db.bochurim.filter(function (b) { return b.active && skips(b, 'mivtza'); }).map(function (b) { return b.name; }), bochurim: L.map(function (b) {
    return { name: b.name, marks: ds.map(function (d) { var c = find(db.conduct || [], 'id', d + '|' + b.name); return c ? c.n : null; }), days: ds.map(function (d) { return mivDay(db, b.name, d, now); }), all: mivSpan(db, b.name, MV.weeks, now, true),
      weeks: MV.weeks.map(function (w) { var r = find(db.mivweek, 'id', w.id + '|' + b.name), g = mivSpan(db, b.name, [w], now, true); g.row = r ? { mk: r.mk, gt: r.gt, rd: r.rd, ok: r.ok } : {}; g.tickets = mivTickets(g, r); return g; }) };
  }) };
}
function mivRow(db, d, name) { return find(db.mivtza, 'id', d + '|' + name) || { id: d + '|' + name, date: d, name: name, on: '', ritz: '', hach: '', miss: '', xon: '', xritz: '', xhach: '', xmiss: '', zero: '', ts: '' }; }
// He checked in before the Mivtza questions were there, so he can still fill in just that part, once
function mivDue(db, b, d) { var r = find(db.mivtza, 'id', d + '|' + b.name); return mivAsks(b, d) && !(r && r.on) && db.checkins.some(function (c) { return c.name === b.name && c.date === d; }); }
function mivSave(db, b, p, now) { var m = mivAnswers(p, mivNotes(db, now.date)), r = mivRow(db, now.date, b.name); r.on = m.on; r.ritz = m.ritz; r.hach = m.hach; r.miss = mivNotes(db, now.date) ? String(m.miss) : ''; r.ts = now.ts; db.save('mivtza', r); }
function mivMissOk(v) { return v === 'none' || /^(\d|1[0-3])$/.test(v); }
function mivAnswers(m, notes) {      // checks his part of the check-in before anything is saved
  m = m || {};
  if (['on', 'ritz', 'hach'].some(function (k) { return m[k] !== 'yes' && m[k] !== 'no'; }) || (notes && !mivMissOk(String(m.miss)))) throw new Error('Please answer the Yud Shevat Mivtza questions. If you don\'t see them, refresh the app.');
  return m;
}
function staffMiv(db, action, p, now, t) {      // returns true when it was one of these
  if (action === 'mivMark') {
    if (!t || !inMiv(p.date) || p.date > now.date) throw new Error('Pick a day of the Mivtza.');
    var r = mivRow(db, p.date, t.name), v = String(p.v || '');
    if (p.k === 'zero') r.zero = v ? 'yes' : '';
    else { if (['on', 'ritz', 'hach', 'miss'].indexOf(p.k) < 0 || (v && !(p.k === 'miss' ? mivMissOk(v) : v === 'yes' || v === 'no'))) throw new Error('That isn\'t a choice.'); r['x' + p.k] = v === r[p.k] ? '' : v; }
    db.save('mivtza', r);
  } else if (action === 'mivConduct') {
    if (!t || !inMiv(p.date) || p.date > now.date) throw new Error('Pick a day of the Mivtza.');
    db.save('conduct', { id: p.date + '|' + t.name, date: p.date, name: t.name, n: num(p.v, 50) });
  } else if (action === 'mivWeek') {
    if (!MV.weeks.some(function (w) { return w.id === String(p.week); })) throw new Error('Pick a week.');
    (t ? [t.name] : (p.names || []).filter(function (n) { return find(db.bochurim, 'name', n); })).forEach(function (n) {
      var id = p.week + '|' + n, x = find(db.mivweek, 'id', id) || { id: id, name: n, mk: null, gt: null, rd: null, ok: '' };
      if (p.k === 'ok') x.ok = p.v === 'yes' || p.v === 'no' ? p.v : ''; else if (p.k === 'mk' || p.k === 'gt' || p.k === 'rd') x[p.k] = num(p.v, p.k === 'mk' ? 99 : 130); else throw new Error('That isn\'t a choice.');
      db.save('mivweek', x);
    });
  } else return false;
  return true;
}
var MIV_COLS = ['Date', 'Name', 'Status', 'On time (10)', 'Retzifus (15)', 'Hasmoda (20)', 'Inside (20)', 'Hachona Retzifus (10)', 'Notes (25)', 'Score', 'Given a 0', 'Changed by staff'];
function mivRows(db, now) {
  var rows = [];
  classDays(db, MV.start, MV.end).forEach(function (d) { db.bochurim.filter(function (b) { return b.active && !skips(b, 'mivtza'); }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (b) {
    var x = mivDay(db, b.name, d, now), g = {}; x.parts.forEach(function (p) { g[p.k] = p.got; });
    rows.push([d, b.name, { 'in': 'In', away: 'Away', missed: 'Missed', open: 'Not in yet' }[x.state]].concat(x.state === 'in' ? ['on', 'ritz', 'has', 'inn', 'hach', 'miss'].map(function (k) { return g[k] === undefined ? '' : g[k]; }) : ['', '', '', '', '', ''], [x.score === null ? '' : x.score, x.zero ? 'yes' : '', x.parts.some(function (p) { return p.fixed; }) ? 'yes' : '']));
  }); });
  return rows;
}
// ---- Daily daf: a bochur's own plan (b.plan === 'daf'). He watches a shiur, then answers a few easy questions. One daf a day.
// The videos and questions are in the sheet (tab daf), his answers in tab dafdone. It never touches the regular grades.
function dafList(db) { return (db.daf || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); }); }
function dafMins(r) { return r.start && r.ts ? Math.max(0, Math.round((new Date(r.ts.replace(' ', 'T')) - new Date(r.start.replace(' ', 'T'))) / 60000)) : null; }
function dafView(db, b, now) {
  if (b.plan !== 'daf') return null;
  var L = dafList(db), mine = (db.dafdone || []).filter(function (r) { return r.name === b.name; }), by = {}; mine.forEach(function (r) { by[r.daf] = r; });
  var past = L.filter(function (d) { return by[d.id] && by[d.id].ts; }).map(function (d) { var r = by[d.id]; return { daf: d.id, date: r.ts.slice(0, 10), right: r.right, total: r.total, mins: dafMins(r) }; });
  var out = { past: past, last: L.length ? L[L.length - 1].id : '', state: 'finished' }, t = past.filter(function (p) { return p.date === now.date; }).pop();
  var next = L.filter(function (d) { return !(by[d.id] && by[d.id].ts); })[0];
  if (t) { var d0 = find(db.daf, 'id', t.daf), r0 = by[t.daf];      // he already did it, so now he can see the right answers
    out.state = 'done'; out.daf = t.daf; out.res = { right: r0.right, total: r0.total, list: (d0.questions || []).map(function (q, i) { return { q: q.q, his: q.options[r0.answers[i]], right: q.options[q.correct], ok: Number(r0.answers[i]) === q.correct }; }) };
    out.more = !!next; return out; }
  if (!next) return out;
  out.daf = next.id;
  if (!next.questions || !next.questions.length) { out.state = 'wait'; return out; }
  out.state = 'open'; out.url = next.url; out.len = next.len; out.started = !!(by[next.id] && by[next.id].start);
  if (out.started) out.questions = next.questions.map(function (q, i) { return { i: i, q: q.q, options: q.options }; });
  return out;
}
function dafDo(db, b, action, p, now) {
  var v = dafView(db, b, now); if (!v || v.state !== 'open' || v.daf !== String(p.id)) throw new Error('This daf isn\'t open now. Refresh the app.');
  var id = b.name + '|' + v.daf, r = find(db.dafdone, 'id', id) || { id: id, name: b.name, daf: v.daf, start: '', ts: '', answers: null, right: null, total: null };
  if (action === 'dafStart') { if (!r.start) { r.start = now.ts; db.save('dafdone', r); } return; }
  if (!r.start) throw new Error('Watch the shiur first.');
  var Q = find(db.daf, 'id', v.daf).questions, a = {};
  Q.forEach(function (q, i) { var x = p.answers && p.answers[i]; if (x === undefined || !(Number(x) >= 0 && Number(x) < q.options.length)) throw new Error('Please answer every question.'); a[i] = Number(x); });
  r.answers = a; r.total = Q.length; r.right = Q.filter(function (q, i) { return a[i] === q.correct; }).length; r.ts = now.ts; db.save('dafdone', r);
}
// ---- Kitzur Shulchan Aruch: a bochur's own learning (b.plan === 'kitzur'). A set of seifim a day, then a few questions, and he can keep going.
// The sets and questions are in the sheet (tab kitzur), what he did in tab kitdone. It never touches the regular grades.
var KSA = [7,9,8,6,17,11,8,6,21,26,25,15,5,8,13,5,10,22,14,12,10,10,30,12,8,22,5,13,21,9,7,27,14,16,9,28,13,15,3,21,10,23,7,18,23,46,22,10,16,16,15,18,6,9,5,7,7,14,21,15,10,18,5,4,30,12,11,12,9,5,5,23,11,4,14,23,24,11,10,93,5,13,6,19,8,7,24,18,6,23,18,10,5,27,18,15,15,37,5,22,6,7,14,21,2,8,3,7,9,15,17,6,9,14,6,18,13,11,12,11,11,17,5,22,8,4,18,16,23,6,17,5,31,15,22,10,13,10,26,3,23,10,22,9,26,4,5,4,13,17,7,17,16,7,12,3,8,4,10,6,20,14,8,10,16,5,20,7,3,2,3,3,4,3,6,8,15,5,15,16,22,16,7,11,6,4,5,5,6,3,6,10,14,12,14,22,13,16,17,11,7,16,5,11,9,11,7,15,8,9,15,5,5,3,3,3,3,2,9,10,8];      // how many seifim are in each siman
var KSKIP = [150, 151, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162];      // about intimacy or nidah: he skips them and they count as done
function kitSkips(c) { var o = []; while (KSKIP.indexOf(c - 1) >= 0) o.unshift(--c); return o; }      // the skipped simanim right before this one
function kitRefs(d) { var a = d.from.split(':').map(Number), z = d.to.split(':').map(Number), o = []; for (var c = a[0]; c <= z[0]; c++) if (KSKIP.indexOf(c) < 0) for (var i = c === a[0] ? a[1] : 1; i <= (c === z[0] ? z[1] : KSA[c - 1]); i++) o.push([c, i]); return o; }
function kitList(db) { return (db.kitzur || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); }); }
// Two ways to learn it. kitzur: 10 seifim, then 3 questions. kitzur3: 3 seifim, then 1 question, three times a day (its sets have ids over 1000).
var KPLAN = { kitzur: 1, kitzur3: 3 };      // how many sets make a day
var FAST = 15;      // fewer seconds than this for each seif is too fast to have learned it
function kitSecs(r) { return r.start && r.ts ? Math.max(0, Math.round((new Date(r.ts.replace(' ', 'T')) - new Date(r.start.replace(' ', 'T'))) / 1000)) : null; }
// What the teacher should know about: he went too fast, he is getting many wrong, or the questions are running out
function kitAlerts(db, now) {
  var o = [], day = 864e5;
  db.bochurim.forEach(function (b) {
    if (!b.active) return; var v = kitView(db, b, now); if (!v) return;
    var P = v.past.slice().sort(function (a, z) { return a.ts < z.ts ? -1 : 1; }), last = P[P.length - 1], w = [];
    if (last && new Date(now.date) - new Date(last.date) <= 4 * day) {
      var D = P.filter(function (p) { return p.date === last.date; }), F = D.filter(function (p) { return p.fast; });
      if (F.length) w.push({ k: 'fast', n: F.length, of: D.length, date: last.date });
      var few = P.slice(b.plan === 'kitzur3' ? -10 : -5), t = few.reduce(function (a, p) { return a + Number(p.total); }, 0);
      if (t >= 5 && v.recent < 60) w.push({ k: 'low', v: v.recent, t: t });
    }
    var by = {}, most = v.goal; P.slice(-60).forEach(function (p) { by[p.date] = (by[p.date] || 0) + 1; most = Math.max(most, by[p.date]); });
    if (!v.left) w.push({ k: 'out' }); else if (v.left <= Math.max(v.goal * 3, most * 2)) w.push({ k: 'left', n: v.left, days: Math.max(1, Math.round(v.left / most)) });
    if (w.length) o.push({ name: b.name, list: w });
  });
  return o;
}
function kitView(db, b, now) {
  if (!KPLAN[b.plan]) return null;
  var L = kitList(db).filter(function (d) { return (Number(d.id) > 1000) === (b.plan === 'kitzur3'); }), by = {}, n = 0, sim = 0, sk = 0; (db.kitdone || []).forEach(function (r) { if (r.name === b.name) by[r.set] = r; });
  var past = L.filter(function (d) { return by[d.id] && by[d.id].ts; }).map(function (d) { var r = by[d.id], f = kitRefs(d); n += f.length; f.forEach(function (x) { if (x[1] !== KSA[x[0] - 1]) return; sim++;
      for (var k = x[0] + 1; KSKIP.indexOf(k) >= 0; k++) { sim++; sk += KSA[k - 1]; } });
    return { set: d.id, from: d.from, to: d.to, n: f.length, date: r.ts.slice(0, 10), ts: r.ts, right: r.right, total: r.total, mins: dafMins(r), secs: kitSecs(r), fast: kitSecs(r) !== null && kitSecs(r) < f.length * FAST }; });
  var out = { past: past, left: L.filter(function (d) { return d.questions && d.questions.length && !(by[d.id] && by[d.id].ts); }).length, seifim: n + sk, learned: n, simanim: sim, all: KSA.reduce(function (a, x) { return a + x; }, 0), today: past.filter(function (p) { return p.date === now.date; }).length, next: null, last: null, goal: KPLAN[b.plan] };
  var pct = function (P) { var r = 0, t = 0; P.forEach(function (p) { r += Number(p.right); t += Number(p.total); }); return t ? Math.round(r / t * 100) : null; };
  var time = past.slice().sort(function (a, z) { return a.ts < z.ts ? -1 : 1; });
  out.avg = pct(past); out.recent = pct(time.slice(b.plan === 'kitzur3' ? -10 : -5)); out.days = past.map(function (p) { return p.date; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).length;
  var l = past.filter(function (p) { return p.date === now.date; }).sort(function (a, z) { return a.ts < z.ts ? -1 : 1; }).pop();
  if (l) { var d0 = find(db.kitzur, 'id', l.set), r0 = by[l.set]; out.last = { set: l.set, fast: l.fast, right: l.right, total: l.total, list: (d0.questions || []).map(function (q, i) { return { q: q.q, his: q.options[r0.answers[i]], right: q.options[q.correct], ok: Number(r0.answers[i]) === q.correct }; }) }; }
  var d = L.filter(function (x) { return !(by[x.id] && by[x.id].ts); })[0];
  if (d && d.questions && d.questions.length) out.next = { set: d.id, from: d.from, to: d.to, refs: kitRefs(d), cuts: d.cuts || null, skip: kitRefs(d).filter(function (x, i) { return x[1] === 1 && kitSkips(x[0]).length; }).map(function (x) { return { at: x[0], list: kitSkips(x[0]) }; })[0] || null, count: d.questions.length, started: !!(by[d.id] && by[d.id].start), quiz: !!(by[d.id] && by[d.id].answers) };
  if (out.next && out.next.quiz) out.next.questions = d.questions.map(function (q, i) { return { i: i, q: q.q, options: q.options }; });      // only once he closed the text
  return out;
}
function kitDo(db, b, action, p, now) {
  var v = kitView(db, b, now); if (!v || !v.next || v.next.set !== String(p.id)) throw new Error('This part isn\'t open now. Refresh the app.');
  var id = b.name + '|' + p.id, r = find(db.kitdone, 'id', id) || { id: id, name: b.name, set: String(p.id), start: now.ts, ts: '', answers: null, right: null, total: null };
  if (action === 'kitStart') { if (!v.next.started) db.save('kitdone', r); return; }
  if (action === 'kitQuiz') { if (!v.next.quiz) { r.answers = {}; db.save('kitdone', r); } return; }      // from here on the text stays closed
  if (!v.next.quiz) throw new Error('Learn it first, then answer the questions.');
  var Q = find(db.kitzur, 'id', String(p.id)).questions, a = {};
  Q.forEach(function (q, i) { var x = p.answers && p.answers[i]; if (x === undefined || !(Number(x) >= 0 && Number(x) < q.options.length)) throw new Error('Please answer every question.'); a[i] = Number(x); });
  r.answers = a; r.total = Q.length; r.right = Q.filter(function (q, i) { return a[i] === q.correct; }).length; r.ts = now.ts; db.save('kitdone', r);
}
// Changes whenever a passcode does, so anyone signed in with the old one is signed out
function stamp(db, who) {
  if (who.role === 'staff') return db.settings.staffSalt || '';
  var b = find(db.bochurim, 'name', who.name);
  return b && b.active && b.salt ? b.salt : null;
}
// who = {role:'bochur', name} or {role:'staff'}
function handle(db, who, action, p, now, sys) {
  if (who.role === 'bochur') {
    var b = find(db.bochurim, 'name', who.name);
    if (!b || !b.active) throw new Error('This name is no longer active. Speak to Rabbi Klein.');
    if (action === 'submit') { checkIn(db, b, p, now, '');
    } else if (action === 'takeTest') { takeTest(db, b, p, now);
    } else if (action === 'dafStart' || action === 'dafSubmit') { dafDo(db, b, action, p, now);
    } else if (action === 'kitStart' || action === 'kitQuiz' || action === 'kitSubmit') { kitDo(db, b, action, p, now);
    } else if (action === 'mivLate') {
      if (!mivDue(db, b, now.date)) throw new Error('You already filled this in.');
      if (!p.confirm) throw new Error('Please confirm that this is honest.');
      mivSave(db, b, p.miv, now);
    } else if (action !== 'state') throw new Error('Not allowed.');
    return bochurView(db, b.name, now);
  }
  if (who.role !== 'staff') throw new Error('Not allowed.');
  var t = p && p.name ? find(db.bochurim, 'name', p.name) : null, extra = {};
  if (action === 'bochur') {
    var bv = bochurView(db, p.name, now); bv.said = {};
    db.checkins.forEach(function (c) { if (c.name === p.name && c.said) bv.said[c.id] = c.said; });      // what he wrote himself, for staff only
    return bv;
  }
  if (staffTests(db, action, p, now, t) || staffMiv(db, action, p, now, t)) return staffView(db, now);
  if (action === 'checkinFor') {
    if (!t || !t.active) throw new Error('Choose a bochur.');
    if (db.absent.some(function (a) { return a.name === t.name && a.date === now.date; })) throw new Error('He is marked away today. Undo that first.');
    checkIn(db, t, p, now, 'staff');
    return bochurView(db, t.name, now);
  }
  if (action === 'saveDay') {
    if (!/^\d{4}-\d\d-\d\d$/.test(p.date)) throw new Error('Pick a date.');
    if (sunday(p.date)) throw new Error('There is no check-in on Sundays. Pick another day.');
    var qs = (p.questions || []).filter(function (q) { return String(q.q).trim(); }).map(function (q) {
      var keep = []; var correct = -1;
      q.options.forEach(function (o, i) { if (String(o).trim()) { if (i === Number(q.correct)) correct = keep.length; keep.push(String(o).trim()); } });
      if (keep.length < 2) throw new Error('Each question needs at least two answers.');
      if (correct < 0) throw new Error('Mark the right answer for: ' + q.q);
      return { part: PARTS.indexOf(q.part) >= 0 ? q.part : 'all', q: String(q.q).trim(), options: keep, correct: correct };
    });
    if (qs.length > 2) throw new Error('There are only two Hachona questions a day. Refresh the app and try again.');
    if (qs.length === 1) throw new Error('Fill in both Hachona questions, or leave both empty.');
    var d = { date: p.date, gemara: p.gemara || '', rashi: p.rashi || '', tosfos: p.tosfos || '', chazora: !!p.chazora, questions: qs };
    db.save('days', d);
    db.checkins.forEach(function (c) {          // fixing an answer key re-grades whoever already checked in
      var cb = find(db.bochurim, 'name', c.name);
      if (c.date !== p.date || !cb || !c.answers || !Object.keys(c.answers).length || skips(cb, 'hachona') || c.said) return;      // a grade changed by hand stays
      var g2 = gradeEntry(d, cb, c.answers);
      if (g2.right !== c.right || g2.total !== c.total) { c.right = g2.right; c.total = g2.total; db.save('checkins', c); }
    });
  } else if (action === 'parts') { PARTS.forEach(function (k) { t[k] = !!p[k]; });
    if (p.plan !== undefined) t.plan = p.plan === 'daf' || KPLAN[p.plan] ? p.plan : '';
    if (p.skip !== undefined) t.skip = ['chazora', 'hachona', 'mivtza', 'mivinn', 'inside'].filter(function (k) { return String(p.skip).split(',').indexOf(k) >= 0; }).join(',');
    db.save('bochurim', t);
  } else if (action === 'kitRedo') { db.del('kitdone', t.name + '|' + p.id);
  } else if (action === 'dafRedo') { db.del('dafdone', t.name + '|' + p.id);
  } else if (action === 'password') {
    if (!/^\d{4,12}$/.test(String(p.pw || ''))) throw new Error('A passcode is 4 or more numbers.');
    setPw(db, t, p.pw, sys);
  } else if (action === 'clearPassword') { t.salt = ''; t.hash = ''; db.save('bochurim', t);   // next time he signs in he picks a new one
  } else if (action === 'staffPassword') {
    if (!/^\d{4,12}$/.test(String(p.pw || ''))) throw new Error('A passcode is 4 or more numbers.');
    var salt = sys.random(); db.setSetting('staffSalt', salt); db.setSetting('staffHash', sys.hash(salt, String(p.pw))); db.setSetting('staffTemp', '');
  } else if (action === 'addBochur') {
    var n = cleanName(p.newName);
    if (!/^[^,]+, .+/.test(n)) throw new Error('Write it as Last, First.');
    var old = db.bochurim.filter(function (b) { return nameKey(b.name) === nameKey(n); })[0];
    if (old) { old.active = true; db.save('bochurim', old); }
    else db.add('bochurim', { name: n, gemara: true, rashi: true, tosfos: true, active: true, salt: '', hash: '' });
  } else if (action === 'remove') { t.active = false; db.save('bochurim', t);
  } else if (action === 'away') {
    var id = p.date + '|' + p.name;
    if (find(db.absent, 'id', id)) db.del('absent', id); else db.add('absent', { id: id, date: p.date, name: p.name });
  } else if (action === 'edit') {
    var x = db.checkins.filter(function (c) { return c.name === p.name && (p.id ? c.id === p.id : c.date === p.date); }).pop();
    if (!t || !/^\d{4}-\d\d-\d\d$/.test(p.date) || p.date > now.date) throw new Error('Pick a day that already happened.');
    var hs = num(p.has, 10), ou = num(p.out, 5), nn = num(p.inn, 5);
    if (hs === null) throw new Error('Choose a Hasmoda score.');
    if (!x) db.add('checkins', { id: p.date + '|' + p.name, date: p.date, name: p.name, out: ou, inn: nn, has: hs, right: 0, total: 0, answers: null, note: '', ts: now.ts, said: { none: true } });
    else {
      if (!x.said) x.said = { out: x.out, inn: x.inn, has: x.has, right: x.right };      // keep his own numbers the first time
      x.out = ou; x.inn = nn; x.has = hs; if (x.total) x.right = num(p.right, x.total) || 0;
      db.save('checkins', x);
    }
  } else if (action === 'unedit') {
    var u = db.checkins.filter(function (c) { return c.id === p.id && c.name === p.name; })[0];
    if (u && u.said) {
      if (u.said.none) db.del('checkins', u.id);
      else { ['out', 'inn', 'has', 'right'].forEach(function (k) { u[k] = u.said[k]; }); u.said = null; db.save('checkins', u); }
    }
  } else if (action === 'reopen') { db.checkins.filter(function (c) { return c.name === p.name && c.date === now.date; }).forEach(function (c) { db.del('checkins', c.id); });
  } else if (action === 'addPeriod') {
    if (!p.label || !p.start || !p.end || p.end < p.start) throw new Error('Fill in the name and both dates.');
    db.save('periods', { label: p.label, start: p.start, end: p.end });
  } else if (action !== 'state') throw new Error('Not allowed.');
  var v = staffView(db, now); for (var k in extra) v[k] = extra[k];
  return v;
}

// What the staff page needs to work everything out by itself. No passcodes: hash only says whether he has one.
function pack(db) {
  return { bochurim: db.bochurim.map(function (b) { return { name: b.name, gemara: b.gemara, rashi: b.rashi, tosfos: b.tosfos, active: b.active, skip: b.skip || '', plan: b.plan || '', salt: '', hash: b.hash ? '1' : '' }; }),
    checkins: db.checkins, days: db.days, absent: db.absent, periods: db.periods, tests: db.tests || [], readings: db.readings || [], mivtza: db.mivtza || [], mivweek: db.mivweek || [], conduct: db.conduct || [], daf: db.daf || [], dafdone: db.dafdone || [], kitzur: db.kitzur || [], kitdone: db.kitdone || [], settings: {} };
}
function makeDb(data, onChange) {
  var key = { bochurim: 'name', checkins: 'id', days: 'date', absent: 'id', periods: 'label', tests: 'id', readings: 'id', mivtza: 'id', mivweek: 'id', conduct: 'id', daf: 'id', dafdone: 'id', kitzur: 'id', kitdone: 'id' }, db = data;
  db.daf = db.daf || []; db.dafdone = db.dafdone || []; db.kitzur = db.kitzur || []; db.kitdone = db.kitdone || [];
  db.tests = db.tests || []; db.readings = db.readings || []; db.mivtza = db.mivtza || []; db.mivweek = db.mivweek || []; db.conduct = db.conduct || [];
  db.add = function (t, r) { db[t].push(r); onChange && onChange(t, 'add', r[key[t]], r); };
  db.save = function (t, r) {
    for (var i = 0; i < db[t].length; i++) if (db[t][i][key[t]] === r[key[t]]) { db[t][i] = r; onChange && onChange(t, 'set', r[key[t]], r); return; }
    db.add(t, r);
  };
  db.setSetting = function (k, v) { db.settings[k] = v; onChange && onChange('settings', 'set', k, { key: k, value: v }); };
  db.del = function (t, id) {
    db[t] = db[t].filter(function (r) { return r[key[t]] !== id; }); onChange && onChange(t, 'del', id);
  };
  return db;
}
function nameList(db) {   // fresh = he hasn't chosen a password yet
  var a = db.bochurim.filter(function (b) { return b.active; }).sort(function (x, y) { return x.name < y.name ? -1 : 1; });
  return { names: a.map(function (b) { return b.name; }), fresh: a.filter(function (b) { return !b.hash; }).map(function (b) { return b.name; }) };
}
// First time only: once a password is saved, only staff can clear it
function choose(db, name, pw, sys) {
  var k = nameKey(name), b = db.bochurim.filter(function (x) { return x.active && nameKey(x.name) === k; })[0];
  if (!b) throw new Error('Choose your name from the list.');
  if (b.hash) throw new Error('This name already has a passcode. If that wasn\'t you, tell Rabbi Klein.');
  if (!/^\d{4,12}$/.test(String(pw || ''))) throw new Error('A passcode is 4 or more numbers.');
  setPw(db, b, pw, sys);
  return { role: 'bochur', name: b.name };
}
function login(db, name, pw, sys) {
  var k = nameKey(name), b = db.bochurim.filter(function (x) { return x.active && nameKey(x.name) === k; })[0];
  if (nameKey(name) === 'staff') return db.settings.staffHash && sys.hash(db.settings.staffSalt, String(pw)) === db.settings.staffHash ? { role: 'staff' } : null;
  return b && b.hash && sys.hash(b.salt, String(pw)) === b.hash ? { role: 'bochur', name: b.name } : null;
}
// One row per bochur for each two weeks. Columns I to Q sit exactly where the old Summary tab had them.
var GRADE_COLS = ['Weeks', 'Start', 'End', 'Name', 'Chazora - Outside (5)', 'Chazora - Inside (5)', 'Hasmoda (10)', 'Hachona Quiz Score (2)', 'Chazora - Outside %', 'Chazora - Inside %', 'Hasmoda %', 'Hachona Quiz Score %',
  'Total Chavrusa Grade', 'Days logged', 'Days not logged (away days not counted)', 'Chavrusa after -10 per missed log', 'Hasmoda after -10 per missed log', 'Class days', 'Updated'];
function gradeRows(db, now) {
  var rows = [], v = function (x) { return x === null ? '' : Math.round(x * 100) / 100; };
  db.periods.forEach(function (p) {
    db.bochurim.filter(function (b) { return b.active; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (b) {
      var s = stats(db, b.name, p, now.date);
      if (s.logged) rows.push([p.label, p.start, p.end, b.name].concat(s.avgs.map(v), [v(s.out), v(s.inn), v(s.has), v(s.hach), v(s.grade), s.logged, s.missed, v(s.final), v(s.hasFinal), s.days, now.ts]));
    });
  });
  return rows;
}
// Chavrusa app: Google side. Run setup() once, then deploy as a web app.
var SRC_FORM = 'FORM_ID';
var SRC_CHECKINS = 'SHEET_ID';
var TZ = 'America/Los_Angeles';
var COLS = {
  bochurim: ['name', 'gemara', 'rashi', 'tosfos', 'active', 'salt', 'hash', 'skip', 'plan'],
  checkins: ['id', 'date', 'name', 'out', 'inn', 'has', 'right', 'total', 'answers', 'note', 'ts', 'said', 'by'],
  days: ['date', 'gemara', 'rashi', 'tosfos', 'chazora', 'questions'],
  absent: ['id', 'date', 'name'],
  periods: ['label', 'start', 'end'],
  tests: ['id', 'date', 'time', 'label', 'paras', 'words', 'shown'],
  readings: ['id', 'date', 'name', 'done', 'again', 'answers', 'marks', 'ts'],
  mivtza: ['id', 'date', 'name', 'on', 'ritz', 'hach', 'miss', 'xon', 'xritz', 'xhach', 'xmiss', 'zero', 'ts'],
  mivweek: ['id', 'name', 'mk', 'gt', 'rd', 'ok'],
  conduct: ['id', 'date', 'name', 'n'],
  daf: ['id', 'url', 'len', 'questions'],
  dafdone: ['id', 'name', 'daf', 'start', 'ts', 'answers', 'right', 'total'],
  kitzur: ['id', 'from', 'to', 'questions', 'cuts'],
  kitdone: ['id', 'name', 'set', 'start', 'ts', 'answers', 'right', 'total'],
  settings: ['key', 'value']
};
var JSONS = { said: 1, answers: 1, questions: 1, paras: 1, words: 1, marks: 1, cuts: 1 }, BOOLS = { gemara: 1, rashi: 1, tosfos: 1, active: 1, chazora: 1 }, NUMS = { out: 1, inn: 1, has: 1, right: 1, total: 1, mk: 1, gt: 1, rd: 1, n: 1 };

function sys_() {
  return {
    random: function () { return Utilities.getUuid(); },
    pin: function () { return String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000); },
    hash: function (salt, pw) {
      var h = salt + pw;
      for (var i = 0; i < 100; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + h, Utilities.Charset.UTF_8));
      return h;
    }
  };
}
function now_() { var d = new Date(); return { date: Utilities.formatDate(d, TZ, 'yyyy-MM-dd'), ts: Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm:ss') }; }
function ss_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET')); }

function toRow_(t, r) {
  return COLS[t].map(function (c) {
    var v = r[c];
    if (JSONS[c]) return v ? JSON.stringify(v) : '';
    if (v === null || v === undefined) return '';
    return typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  });
}
function fromRow_(t, a) {
  var r = {};
  COLS[t].forEach(function (c, i) {
    var v = a[i];
    if (JSONS[c]) v = v ? JSON.parse(v) : null;
    else if (BOOLS[c] && (t === 'bochurim' || c === 'chazora')) v = v === 'yes';
    else if (NUMS[c]) v = v === '' ? null : Number(v);
    r[c] = v;
  });
  return r;
}
function writeAll_(ss, t, rows) {
  var sh = ss.getSheetByName(t) || ss.insertSheet(t);
  sh.clear();
  sh.getRange(1, 1, sh.getMaxRows(), COLS[t].length).setNumberFormat('@');   // plain text, so nothing turns into a date or formula
  var out = [COLS[t]].concat(rows.map(function (r) { return toRow_(t, r); }));
  if (out.length > sh.getMaxRows()) { sh.insertRowsAfter(sh.getMaxRows(), out.length - sh.getMaxRows()); sh.getRange(1, 1, sh.getMaxRows(), COLS[t].length).setNumberFormat('@'); }
  sh.getRange(1, 1, out.length, COLS[t].length).setValues(out);
  sh.setFrozenRows(1);
}
// The data is kept in Google's fast memory, so most requests don't have to read the spreadsheet. It is read again
// once it is a minute old, so changes made in the spreadsheet itself (like absences) show up within about a minute.
// Only whoever holds the lock may store it, so an older copy can never replace a newer one.
function memGet_() {
  try {
    var cache = CacheService.getScriptCache(), n = Number(cache.get('d3n') || 0); if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push('d3_' + i);
    var all = cache.getAll(keys), str = '';
    for (var k = 0; k < n; k++) { if (all['d3_' + k] === undefined || all['d3_' + k] === null) return null; str += all['d3_' + k]; }
    var d = JSON.parse(str);
    return d.kitdone && Date.now() - d.at < 60000 ? d : null;
  } catch (e) { return null; }
}
function memPut_(d) {
  var cache = CacheService.getScriptCache();
  try {
    var str = JSON.stringify({ bochurim: d.bochurim, checkins: d.checkins, days: d.days, absent: d.absent, periods: d.periods, tests: d.tests, readings: d.readings, mivtza: d.mivtza, mivweek: d.mivweek, conduct: d.conduct, daf: d.daf, dafdone: d.dafdone, kitzur: d.kitzur, kitdone: d.kitdone, settings: d.settings, at: d.at || Date.now() }), o = {}, n = 0;
    for (var i = 0; i < str.length; i += 30000) o['d3_' + n++] = str.slice(i, i + 30000);
    cache.remove('d3n'); cache.putAll(o, 600); cache.put('d3n', String(n), 600);
  } catch (e) { cache.remove('d3n'); }
}
function memDrop_() { CacheService.getScriptCache().remove('d3n'); }
function load_(held) {
  var d = memGet_(), ss = null, lock = null;
  if (!d) {
    if (!held) { lock = LockService.getScriptLock(); if (!lock.tryLock(50)) lock = null; }
    try { d = read_(); if (held || lock) memPut_(d); } finally { if (lock) lock.releaseLock(); }
  }
  var at = d.at, db = makeDb(d, function (t, op, id, row) {
    ss = ss || ss_();
    var sh = ss.getSheetByName(t), n = COLS[t].length;
    if (op === 'add') {
      var at = sh.getLastRow() + 1;
      if (at > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
      sh.getRange(at, 1, 1, n).setNumberFormat('@').setValues([toRow_(t, row)]);
      return;
    }
    var ids = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues();
    for (var i = ids.length - 1; i > 0; i--) if (ids[i][0] === id) {
      if (op === 'del') sh.deleteRow(i + 1); else { sh.getRange(i + 1, 1, 1, n).setValues([toRow_(t, row)]); return; }
    }
  });
  db.at = at;
  return db;
}

// The page itself lives on GitHub and talks to this address. Nothing comes back without a valid sign-in.
function doGet() { return ContentService.createTextOutput('Chavrusa app is running.'); }
function sig_(d) {
  var s = JSON.stringify([d.absent.map(function (a) { return a.date + a.name; }).sort(), d.checkins.map(function (c) { return [c.id, c.out, c.inn, c.has, c.right, c.total].join(); }).sort()]);
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}
function read_() {
  var ss = ss_(), d = {};
  Object.keys(COLS).forEach(function (t) {
    if (!ss.getSheetByName(t)) try { writeAll_(ss, t, []); } catch (e) { if (!ss.getSheetByName(t)) { d[t] = []; return; } }      // a tab added in a later version
    d[t] = ss.getSheetByName(t).getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) { return fromRow_(t, r); });
  });
  var s = {}; d.settings.forEach(function (r) { s[r.key] = r.value; }); d.settings = s;
  // Absences can be written in by hand or by an assistant, so dates like 12/21/2026 are fine too
  d.absent.forEach(function (a) { var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(a.date); if (m) a.date = m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); a.name = cleanName(a.name); });
  d.at = Date.now();
  var pr = PropertiesService.getScriptProperties();
  if (pr.getProperty('SIG') !== sig_(d)) pr.setProperty('GRADED', '');      // something was changed in the sheet, so the grade tabs need a refresh
  return d;
}
function doPost(e) {
  var r, out;
  try { r = JSON.parse(e.postData.contents); out = api(String(r.a), r.t, r.p, r.d); } catch (x) { out = { error: 'Something went wrong. Try again.' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// Keeps the Grades, Summary and Date_Ranges tabs up to date. A problem here never stops a check-in.
function grades_(db, now) {
  try {
    var ss = ss_(), rows = gradeRows(db, now), put = function (name, head, body) {
      var sh = ss.getSheetByName(name) || ss.insertSheet(name), all = [head].concat(body);
      if (all.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), all.length - sh.getMaxRows());
      sh.clearContents(); sh.getRange(1, 1, all.length, head.length).setValues(all); sh.setFrozenRows(1);
    };
    ss.getSheetByName('checkins').getRange('L1:M1').setValues([['said', 'by']]); ss.getSheetByName('bochurim').getRange('H1:I1').setValues([['skip', 'plan']]);
    put('Grades', GRADE_COLS, rows);
    if (db.tests.length) put('Reading Grades', READ_COLS, readRows(db));
    if (now.date >= MV.start) put('Mivtza Scores', MIV_COLS, mivRows(db, now));
    put('Date_Ranges', ['Label', 'Start Date', 'End Date'], db.periods.map(function (p) { return [p.label, p.start, p.end]; }));
    if (!ss.getSheetByName('Summary')) summary_(ss, db, now);
    PropertiesService.getScriptProperties().setProperties({ GRADED: now.date, SIG: sig_(db) });
  } catch (e) { console.error('grades: ' + e.message); }
}
function summary_(ss, db, now) {      // same cells as the old Summary tab: pick the weeks in B1
  var sh = ss.insertSheet('Summary'), cur = db.periods.filter(function (p) { return p.start <= now.date; }).pop() || db.periods[0], pick = 'Grades!$A$2:$A=$B$1';
  sh.getRange('B1').setValue(cur.label).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(ss.getSheetByName('Date_Ranges').getRange('A2:A200'), true).build());
  [['A2', 'Start Date'], ['A3', 'End Date'], ['N2', 'Days the form was used:'], ['C4', 'Average Grades'], ['I4', 'Average Percentages']].forEach(function (x) { sh.getRange(x[0]).setValue(x[1]); });
  sh.getRange('B2').setFormula('=VLOOKUP(B1, Date_Ranges!A:C, 2, FALSE)').setNumberFormat('m/d/yyyy');
  sh.getRange('B3').setFormula('=VLOOKUP(B1, Date_Ranges!A:C, 3, FALSE)').setNumberFormat('m/d/yyyy');
  sh.getRange('O2').setFormula('=IFERROR(INDEX(FILTER(Grades!$R$2:$R, ' + pick + '), 1), 0)');
  sh.getRange('B5:F5').setValues([['Name'].concat(GRADE_COLS.slice(4, 8))]);
  sh.getRange('H5:Q5').setValues([['Name'].concat(GRADE_COLS.slice(8, 17))]);
  sh.getRange('B6').setFormula('=IFERROR(FILTER(Grades!$D$2:$H, ' + pick + '), "")');
  sh.getRange('H6').setFormula('=IFERROR(FILTER(Grades!$D$2:$D, ' + pick + '), "")');
  sh.getRange('I6').setFormula('=IFERROR(FILTER(Grades!$I$2:$Q, ' + pick + '), "")');
  sh.getRange('A1:Q5').setFontWeight('bold'); sh.setFrozenRows(5);
}
// The grade tabs are rebuilt a few seconds after a change, by a separate request, so nobody waits for them
function stale_(now) { return PropertiesService.getScriptProperties().getProperty('GRADED') !== now.date; }
function touch_() { PropertiesService.getScriptProperties().setProperty('GRADED', ''); }
// Run this by hand any time to rebuild the Grades, Summary and Date_Ranges tabs
function aRefreshGrades() { memDrop_(); grades_(load_(), now_()); }
function start_(cache, who, state) {
  var tk = Utilities.getUuid() + Utilities.getUuid();
  cache.put('t' + tk, JSON.stringify(who), 21600);
  return { token: tk, state: state };
}
function api(action, token, p, raw) {
  var cache = CacheService.getScriptCache(), sys = sys_();
  p = p || {};
  if (action === 'login') {
    // Each try is counted before the passcode is checked, one at a time, so sending many at once doesn't help
    var k = 'bad' + Utilities.base64Encode(nameKey(p.name)).slice(0, 80), staff = nameKey(p.name) === 'staff', gate = LockService.getScriptLock();
    try { gate.waitLock(20000); } catch (e) { return { error: 'It\'s busy right now. Try again in a moment.' }; }
    var bad = Number(cache.get(k) || 0), stop = bad >= (staff ? 15 : 6);
    if (!stop) cache.put(k, String(bad + 1), staff ? 1800 : 600);
    gate.releaseLock();
    if (stop) return { error: 'Too many tries. Wait ' + (staff ? 30 : 10) + ' minutes and try again.' };
    var d1 = load_(), who = login(d1, p.name, p.pw, sys);
    if (!who) return { error: 'That name and passcode don\'t match.' };
    cache.remove(k);
    var n1 = now_();
    who.s = stamp(d1, who);
    var st = start_(cache, who, raw && who.role === 'staff' ? { db: pack(d1), now: n1 } : handle(d1, who, 'state', {}, n1, sys));
    st.dirty = stale_(n1);
    return st;
  }
  if (action === 'names') {      // the sign-in list: names only, nothing else
    var list = cache.get('names');
    if (!list) { list = JSON.stringify(nameList(load_())); cache.put('names', list, 21600); }
    return JSON.parse(list);
  }
  if (action === 'choose') {
    var lk = LockService.getScriptLock(); lk.waitLock(25000);
    try {
      var db = load_(true), me = choose(db, p.name, p.pw, sys);
      SpreadsheetApp.flush(); memPut_(db); cache.remove('names');
      me.s = stamp(db, me);
      return start_(cache, me, handle(db, me, 'state', {}, now_(), sys));
    } catch (e) { return { error: e.message }; }
    finally { lk.releaseLock(); }
  }
  if (action === 'logout') { cache.remove('t' + token); return {}; }
  var w = token && cache.get('t' + token);
  if (!w) return { error: 'Please sign in again.', signedOut: true };
  if (action === 'sync') {
    var sl = LockService.getScriptLock(), n3 = now_();
    if (!stale_(n3) || !sl.tryLock(3000)) return {};
    try { if (stale_(n3)) grades_(load_(true), n3); SpreadsheetApp.flush(); } finally { sl.releaseLock(); }
    return {};
  }
  var reads = action === 'state' || action === 'bochur', lock = LockService.getScriptLock();
  if (!reads) lock.waitLock(25000);
  try {
    var me2 = JSON.parse(w); if (action === 'state' && p && p.fresh && me2.role === 'staff') memDrop_();      // the refresh button: read the spreadsheet itself
    var d2 = load_(!reads), n2 = now_();
    if (!me2.s || me2.s !== stamp(d2, me2)) { cache.remove('t' + token); return { error: 'Please sign in again.', signedOut: true }; }
    if (!reads) memDrop_();      // if saving is cut off halfway, the next request reads the spreadsheet itself
    var res = handle(d2, me2, action, p, n2, sys);
    if (action === 'staffPassword') { me2.s = stamp(d2, me2); cache.put('t' + token, JSON.stringify(me2), 21600); }      // keeps this screen signed in, signs out any other
    if (!reads) {
      if (!/assword|parts/.test(action)) touch_();
      SpreadsheetApp.flush(); memPut_(d2);
    }
    if (/^(addBochur|remove|password|clearPassword)$/.test(action)) cache.remove('names');
    return { state: raw && me2.role === 'staff' && !/^(bochur|checkinFor)$/.test(action) ? { db: pack(d2), now: n2 } : res, dirty: stale_(n2) };
  } catch (e) { if (!reads) memDrop_(); return { error: e.message }; }
  finally { if (!reads) lock.releaseLock(); }
}

// ---- one-time setup: copies the form's names, all entries and the week ranges. The originals are only read. ----
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SHEET')) throw new Error('Already set up. The data is in sheet ' + props.getProperty('SHEET'));
  var sys = sys_(), day = function (d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); };
  var names = [];
  FormApp.openById(SRC_FORM).getItems(FormApp.ItemType.LIST).forEach(function (i) {
    if (/name/i.test(i.getTitle())) names = i.asListItem().getChoices().map(function (c) { return cleanName(c.getValue()); });
  });
  if (!names.length) throw new Error('Could not read the names from the form.');
  var src = SpreadsheetApp.openById(SRC_CHECKINS), n = function (x) { return x === '' ? null : Number(x); };
  var checkins = src.getSheetByName('Form Responses 1').getDataRange().getValues().slice(1).filter(function (r) { return r[0] instanceof Date && r[1]; }).map(function (r, i) {
    var q = /^\s*(\d+)\s*\/\s*(\d+)/.exec(String(r[5]));
    return { id: 'form' + (i + 2), date: day(r[0]), name: cleanName(r[1]), out: n(r[2]), inn: n(r[3]), has: n(r[4]),
      right: q ? Number(q[1]) : Number(r[5]) || 0, total: 2, answers: null, note: String(r[10] || ''), ts: Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd HH:mm:ss') };
  });
  dropDeadQuizzes(checkins);
  var periods = src.getSheetByName('Date_Ranges').getDataRange().getValues().slice(1).filter(function (r) { return r[1] instanceof Date; })
    .map(function (r) { return { label: String(r[0]), start: day(r[1]), end: day(r[2]) }; });
  var pw = sys.pin(), salt = sys.random(), ss = SpreadsheetApp.create('Chavrusa App Data');
  var d = { checkins: checkins, periods: periods, days: [], absent: [],
    bochurim: names.map(function (x) { return { name: x, gemara: true, rashi: true, tosfos: true, active: true, salt: '', hash: '' }; }),
    settings: [{ key: 'staffSalt', value: salt }, { key: 'staffHash', value: sys.hash(salt, pw) }, { key: 'staffTemp', value: pw }] };
  Object.keys(COLS).forEach(function (t) { writeAll_(ss, t, d[t] || []); });
  props.setProperty('SHEET', ss.getId());
  console.log('Done: ' + names.length + ' names, ' + checkins.length + ' check-ins. The first staff password is in the settings tab of Chavrusa App Data.');
}
