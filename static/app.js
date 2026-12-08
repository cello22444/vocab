/* ===== 四类必背词 · 复习 App ===== */
(() => {
'use strict';

window.addEventListener('error', e => {
  document.title = 'JSERR ' + (e.message || '') + ' @' + (e.lineno || 0);
});
window.addEventListener('unhandledrejection', e => {
  document.title = 'REJ ' + ((e.reason && (e.reason.message || e.reason)) || '');
});

const KEY_P = 'vkw_progress_v1';
const KEY_S = 'vkw_settings_v1';
const KEY_D = 'vkw_daily_v1';
const GROUP = 10;            // 1 组 = 10 题

const S = {
  bank: null,
  cards: [],
  byId: {},
  progress: {},
  daily: { d: {} },
  settings: { count: 20, source: 'all', mode: 'sentence', dailyGroups: 3, anno: true, showZh: false },
  sel: {},          // {catKey: Set(sub)}
  session: null,
  ui: { filter: 'all', q: '', limit: 60 },
};

const $ = id => document.getElementById(id);
const STATIC_BASE = window.__STATIC_BASE__ || '';   // 托管版：静态资源放在 CDN 上的前缀
const FALLBACK_BASE = window.__FALLBACK_BASE__ || '';

function fetchJsonAny(bases, tries) {
  tries = tries || 3;
  return (async () => {
    for (const base of bases.filter(Boolean)) {
      for (let i = 0; i < tries; i++) {
        try {
          const r = await fetch(base);   // 同一 URL 重试，避免打穿 CDN 缓存
          if (!r.ok) throw new Error('http ' + r.status);
          return await r.json();
        } catch (e) {
          await new Promise(res => setTimeout(res, 400 * (i + 1)));
        }
      }
    }
    return null;
  })();
}

const OFFLINE_MODE = !!(window.__BANK__ && window.__BANK__.cards) || !!window.__OFFLINE__;
function offlineBlocked() {
  if (!OFFLINE_MODE) return false;
  toast('离线单文件版不能改词库；需要在电脑上改，或在网页版里改', 2600);
  return true;
}
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------------- 存储 ---------------- */
function loadProgress() {
  try { S.progress = JSON.parse(localStorage.getItem(KEY_P) || '{}') || {}; } catch (e) { S.progress = {}; }
}
let saveTimer = null;
let storageWarned = false;
function storageBlocked() {
  if (storageWarned) return;
  storageWarned = true;
  toast('当前打开方式不能保存进度：换用 Documents、Kiwi 等浏览器 App 打开即可正常保存', 5200);
}
function saveProgress() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY_P, JSON.stringify(S.progress)); }
    catch (e) { storageBlocked(); }
  }, 250);
}
function loadSettings() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY_S) || 'null');
    if (v) S.settings = Object.assign(S.settings, v);
  } catch (e) {}
}
function saveSettings() {
  try { localStorage.setItem(KEY_S, JSON.stringify(S.settings)); } catch (e) {}
}

/* ---------- 每日计划 ---------- */
function dateKey(d) {
  d = d || new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
function loadDaily() {
  try { S.daily = JSON.parse(localStorage.getItem(KEY_D) || 'null') || { d: {} }; } catch (e) { S.daily = { d: {} }; }
  if (!S.daily.d) S.daily.d = {};
}
function saveDaily() {
  try { localStorage.setItem(KEY_D, JSON.stringify(S.daily)); } catch (e) {}
}
function addToday(n) {
  const k = dateKey();
  S.daily.d[k] = (S.daily.d[k] || 0) + (n || 1);
  saveDaily();
}
function todayCount() { return S.daily.d[dateKey()] || 0; }
function groupsToday() { return Math.floor(todayCount() / GROUP); }
function goalWords() { return (S.settings.dailyGroups || 3) * GROUP; }
function goalReached(dayKey) { return (S.daily.d[dayKey] || 0) >= goalWords(); }
function streakDays() {
  let n = 0;
  const cur = new Date();
  if (!goalReached(dateKey(cur))) cur.setDate(cur.getDate() - 1);
  for (let i = 0; i < 400; i++) {
    if (goalReached(dateKey(cur))) { n++; cur.setDate(cur.getDate() - 1); } else break;
  }
  return n;
}

/* ---------------- 视图切换 ---------------- */
function show(name) {
  ['home', 'quiz', 'result', 'bank', 'stats'].forEach(v => {
    $('view-' + v).classList.toggle('hidden', v !== name);
  });
  window.scrollTo(0, 0);
}
function toast(msg, ms) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.add('hidden'), ms || 1800);
}

/* ---------------- 工具 ---------------- */
function p(card) { return S.progress[card.id] || {}; }
function isWrong(card) { const x = p(card); return x.last === 'no'; }
function isNew(card) { return !p(card).n; }
function isMastered(card) { return (p(card).box || 0) >= 3; }
function isDead(card) { return !!p(card).dead; }

function catName(k) {
  const c = (S.bank && S.bank.categories || []).find(x => x.key === k);
  return c ? c.name : k;
}
function catKeyOf(card) {
  if (card.catKey) return card.catKey;
  const c = (S.bank.categories || []).find(x => x.name === card.cat);
  return c ? c.key : 'logic';
}

/* ---------------- 划线高亮 ---------------- */
function tolerantRegex(head) {
  const parts = String(head).toLowerCase().split(/\s*\.\.\.\s*/);
  const chunks = parts.map(part => {
    const words = part.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) return '.{0,40}?';
    return words.map(w => {
      if (w === "one's") return "(?:one's|my|your|his|her|its|our|their)";
      if (w.includes('/')) {
        const alts = w.split('/').filter(Boolean).map(a => a.replace(/[^a-z]/g, '')).filter(Boolean);
        if (alts.length) return '(?:' + alts.map(a => a.length >= 4 ? esc4(a) + '\\w*' : esc4(a)).join('|') + ')';
      }
      const clean = w.replace(/[^a-z0-9']/g, '');
      if (!clean) return '.{0,3}?';
      if (clean.length >= 5 && /e$/.test(clean)) return esc4(clean.slice(0, -1)) + '(?:e|es|ed|ing|ion|ions|ive|ively)?\\w*';
      if (clean.length >= 4) return esc4(clean.slice(0, 4)) + '\\w*';
      return esc4(clean) + '\\w*';
    }).join('\\s+');
  });
  try { return new RegExp('\\b' + chunks.join('.{0,40}?') + '\\b', 'i'); } catch (e) { return null; }
}
const esc4 = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function findSpan(text, hit, head) {
  const t = String(text || '');
  let h = (hit || '').trim();
  if (h) {
    let i = t.toLowerCase().indexOf(h.toLowerCase());
    if (i >= 0) return [i, i + h.length];
  }
  const rx = tolerantRegex(head);
  if (rx) {
    const m = rx.exec(t);
    if (m && m[0]) return [m.index, m.index + m[0].length];
  }
  return null;
}

/* ---------------- 考纲词标注 ---------------- */
const DICT = Object.create(null);
let DICT_READY = false;
const ROOTS = { roots: {}, map: {} };
let ROOTS_READY = false;
const LV_NAME = { gk: '高考', c4: '四级', c6: '六级' };
const WORD_RX = /[A-Za-z][A-Za-z'-]*/g;

function annotate(text) {
  const t = String(text || '');
  if (!DICT_READY || !S.settings.anno) return esc(t);
  let out = '', last = 0, m;
  WORD_RX.lastIndex = 0;
  while ((m = WORD_RX.exec(t))) {
    const raw = m[0];
    const w = raw.toLowerCase();
    const d = DICT[w];
    if (!d) continue;
    out += esc(t.slice(last, m.index));
    let inner = esc(raw);
    const rm = ROOTS_READY ? ROOTS.map[w] : null;
    if (rm && rm[1] + rm[2] <= raw.length) {
      const st = rm[1], ln = rm[2];
      inner = esc(raw.slice(0, st)) + '<i class="rt">' + esc(raw.slice(st, st + ln)) + '</i>' + esc(raw.slice(st + ln));
    }
    out += `<span class="exw lv-${d[0]}" data-w="${esc(w)}">${inner}</span>`;
    last = m.index + raw.length;
  }
  out += esc(t.slice(last));
  return out;
}

function markTarget(seg) {
  return '<span class="word">' + esc(seg) + '</span>';
}

function renderStem(text, hit, head) {
  const t = String(text || '');
  const sp = findSpan(t, hit, head);
  if (!sp) return annotate(t);
  return annotate(t.slice(0, sp[0])) + markTarget(t.slice(sp[0], sp[1])) + annotate(t.slice(sp[1]));
}

function openWordSheet(w) {
  const d = DICT[w];
  if (!d) return;
  $('wsWord').textContent = w;
  const lv = d[0];
  const chip = $('wsLv');
  chip.textContent = LV_NAME[lv] || lv;
  chip.className = 'lvchip ' + lv;
  $('wsGloss').textContent = d[1] || '（暂无释义）';

  const rm = ROOTS_READY ? ROOTS.map[w] : null;
  const row = $('wsRoot');
  if (rm && ROOTS.roots[rm[0]]) {
    const R = ROOTS.roots[rm[0]];
    $('wsRootName').textContent = rm[0];
    $('wsRootMean').textContent = R.m || '';
    $('wsRootMore').onclick = (ev) => {
      ev.stopPropagation();
      closeWordSheet();
      openRootView(rm[0]);
    };
    row.classList.remove('hidden');
  } else {
    row.classList.add('hidden');
  }
  $('wordSheet').classList.remove('hidden');
}
function closeWordSheet() { $('wordSheet').classList.add('hidden'); }

/* ---------------- 词根放射图 ---------------- */
function openRootView(key) {
  const R = ROOTS.roots[key];
  if (!R) return;
  $('rvName').textContent = key;
  $('rvMean').textContent = R.m + (R.ex ? '　·　' + R.ex : '');
  renderRadial(key, R);
  $('rootView').classList.remove('hidden');
}

function renderRadial(key, R) {
  const box = $('rvCanvas');
  const NS = 'http://www.w3.org/2000/svg';
  const nodes = (R.w || []).slice(0, 12);
  const n = nodes.length || 1;
  const R0 = n <= 6 ? 36 : 40;
  box.innerHTML = '';

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  nodes.forEach((_, i) => {
    const a = (-90 + i * 360 / n) * Math.PI / 180;
    const ln = document.createElementNS(NS, 'line');
    ln.setAttribute('x1', 50); ln.setAttribute('y1', 50);
    ln.setAttribute('x2', 50 + R0 * Math.cos(a));
    ln.setAttribute('y2', 50 + R0 * Math.sin(a));
    ln.setAttribute('stroke', '#ddd2b8');
    ln.setAttribute('stroke-width', '0.55');
    svg.appendChild(ln);
  });
  box.appendChild(svg);

  const center = document.createElement('div');
  center.className = 'rv-center';
  center.innerHTML = `<b>${esc(key)}</b><small>${esc(R.m || '')}</small>`;
  box.appendChild(center);

  nodes.forEach((w, i) => {
    const [word, gloss, st, ln] = w;
    const a = (-90 + i * 360 / n) * Math.PI / 180;
    const el2 = document.createElement('div');
    el2.className = 'rv-node';
    el2.style.left = (50 + R0 * Math.cos(a)) + '%';
    el2.style.top = (50 + R0 * Math.sin(a)) + '%';
    const head = esc(word.slice(0, st)) + '<i class="rt">' + esc(word.slice(st, st + ln)) + '</i>' + esc(word.slice(st + ln));
    el2.innerHTML = `<b>${head}</b><small>${esc((gloss || '').split('；')[0])}</small>`;
    box.appendChild(el2);
  });
}

/* ---------------- 首页 ---------------- */
function renderPlan() {
  const goal = S.settings.dailyGroups || 3;
  const n = todayCount();
  const groups = groupsToday();
  $('planGroups').textContent = `${Math.min(groups, goal)} / ${goal}`;
  $('planWords').textContent = n;
  $('planWordsTotal').textContent = goal * GROUP;
  $('planBar').style.width = Math.min(100, n / (goal * GROUP) * 100) + '%';
  $('planStreak').textContent = streakDays();
  $('segGroups').querySelectorAll('button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === goal));
  const hint = $('planHint');
  if (groups >= goal) {
    hint.textContent = `今天已完成 ${groups} 组，达标 🎉` + (groups > goal ? `（超出 ${groups - goal} 组）` : '');
  } else {
    hint.textContent = `1 组 = ${GROUP} 题，今天还差 ${goal * GROUP - n} 题（${goal - groups} 组）`;
  }
}

function renderHome() {
  const cards = S.cards;
  $('stTotal').textContent = cards.length;
  $('stSeen').textContent = cards.filter(c => p(c).n).length;
  $('stDead').textContent = cards.filter(isDead).length;
  $('stWrong').textContent = cards.filter(c => isWrong(c) && !isDead(c)).length;
  const exTotal = cards.reduce((n, c) => n + ((c.ex || []).length), 0);
  const hint = $('homeHint');
  if (hint) hint.textContent = exTotal
    ? `四个类别混合出题，优先出你还不熟的词 · 词库共 ${exTotal} 条例句，每次随机抽一条`
    : '四个类别混合出题，优先出你还不熟的词';
  renderPlan();

  const wrap = $('catCards');
  wrap.innerHTML = '';
  (S.bank.categories || []).forEach(cat => {
    const list = cards.filter(c => catKeyOf(c) === cat.key);
    const subs = cat.subs || [];
    const box = el('div', 'cat-card');
    const chips = subs.map(s => {
      const n = list.filter(c => (c.sub || '') === s).length;
      return `<button class="chip" data-cat="${cat.key}" data-sub="${esc(s)}">${esc(s)}<span style="opacity:.55;font-size:11px"> ${n}</span></button>`;
    }).join('');
    box.innerHTML = `
      <div class="cat-head"><b>${esc(cat.name)}</b><span>${list.length} 个</span></div>
      <div class="cat-subs">${chips || ''}</div>
      <button class="cat-go" data-go="${cat.key}">开始复习 →</button>`;
    wrap.appendChild(box);
  });

  wrap.querySelectorAll('.chip[data-sub]').forEach(b => {
    b.addEventListener('click', () => {
      const k = b.dataset.cat, s = b.dataset.sub;
      const set = S.sel[k] = S.sel[k] || new Set();
      set.has(s) ? set.delete(s) : set.add(s);
      b.classList.toggle('on');
    });
  });
  wrap.querySelectorAll('.cat-go').forEach(b => {
    b.addEventListener('click', () => {
      const k = b.dataset.go;
      const picks = S.sel[k] && S.sel[k].size ? Array.from(S.sel[k]) : null;
      const list = S.cards.filter(c => catKeyOf(c) === k && (!picks || picks.includes(c.sub || '')));
      startQuiz(list, `复习中：${catName(k)}`);
    });
  });

  syncSegs();
}

function syncSegs() {
  const setSeg = (id, val) => {
    $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', String(b.dataset.v) === String(val)));
  };
  setSeg('segCount', S.settings.count);
  setSeg('segSource', S.settings.source);
  setSeg('segMode', S.settings.mode);
  $('segAnno').querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', (b.dataset.v === '1') === !!S.settings.anno);
  });
}

/* ---------------- 出题 ---------------- */
function scoreOf(c) {
  const x = p(c);
  const box = x.box || 0;
  let s = box * 10;
  if (!x.n) s -= 6;
  if (x.last === 'no') s -= 14;
  s -= (x.bad || 0) * 2;
  if (!(c.ex && c.ex.length) && S.settings.mode === 'sentence') s += 3;
  return s + Math.random() * 7;
}

function eligible(c) {
  return c.gloss && c.gloss.trim().length > 0;
}

function startQuiz(list, title) {
  let pool = list.filter(c => eligible(c) && !isDead(c));
  if (S.settings.source === 'weak') pool = pool.filter(c => !isMastered(c));
  if (S.settings.source === 'wrong') pool = pool.filter(isWrong);
  if (!pool.length) {
    toast(S.settings.source === 'wrong' ? '还没有错题，先练一轮吧' : '这个范围内没有可练的词了（可能都斩杀了）');
    return;
  }
  const n = Number(S.settings.count) || 0;
  let queue = pool.slice().sort((a, b) => scoreOf(a) - scoreOf(b));
  if (n > 0) queue = queue.slice(0, n);
  queue = shuffle(queue);

  S.session = {
    queue, i: -1, ok: 0, no: 0, wrong: [], answered: false,
    mode: S.settings.mode, title: title || '混合复习', used: {}
  };
  show('quiz');
  nextQuestion();
}

function pickExample(card, sess) {
  const ex = (card.ex || []).filter(e => e && e.t);
  if (!ex.length) return null;
  const last = p(card).exIdx;
  let idx = ex.length === 1 ? 0 : rnd(ex.length);
  let guard = 0;
  while (ex.length > 1 && idx === last && guard++ < 8) idx = rnd(ex.length);
  sess.exUsed = sess.exUsed || {};
  sess.exUsed[card.id] = idx;
  return { ex: ex[idx], idx, n: ex.length };
}

function killCurrent() {
  const sess = S.session;
  if (!sess || sess.i < 0) return;
  const card = sess.queue[sess.i];
  if (!card || isDead(card)) return;
  const x = p(card);
  x.dead = true;
  x.deadAt = Date.now();
  x.last = 'ok';
  x.box = 4;
  S.progress[card.id] = x;
  saveProgress();
  toast(`已斩杀「${card.head}」· 后续不再出现`, 2000);
  renderHome();
  sess.queue.splice(sess.i, 1);   // 从本轮队列里也移除，题量随之减少
  sess.i--;
  nextQuestion();
}

function nextQuestion() {
  const sess = S.session;
  if (!sess) return;
  sess.i++;
  sess.answered = false;
  if (sess.i >= sess.queue.length) return finishQuiz();

  const card = sess.queue[sess.i];
  const pick = pickExample(card, sess);
  const ex = pick ? pick.ex : null;
  const useSentence = sess.mode === 'sentence' && ex;
  sess.curCard = card;
  sess.curEx = ex;

  $('qCount').textContent = `${sess.i + 1} / ${sess.queue.length}`;
  $('qProgress').style.width = `${Math.round((sess.i) / sess.queue.length * 100)}%`;
  $('qOk').textContent = '✓ ' + sess.ok;
  $('qNo').textContent = '✗ ' + sess.no;

  $('qTag').textContent = useSentence ? (pick.n > 1 ? `时文例句 ${pick.idx + 1}/${pick.n}` : '时文例句') : '词条';
  $('qTopic').textContent = useSentence ? (ex.topic || '') : (card.sub || '');
  $('qCat').textContent = card.cat || catName(catKeyOf(card));
  $('qCat').style.display = '';

  const kb = $('killBtn');
  if (kb) {
    kb.disabled = false;
    kb.classList.remove('done');
    kb.textContent = `⚔︎ 斩杀此词 · ${card.head}`;
  }
  const legend = $('qLegend');
  if (legend) legend.classList.toggle('hidden', !(S.settings.anno && DICT_READY && useSentence));

  if (useSentence) {
    $('qStem').className = 'stem';
    $('qStem').innerHTML = renderStem(ex.t, ex.hit, card.head);
    $('qAsk').textContent = '句中标记部分的意思是？';
  } else {
    $('qStem').className = 'stem';
    $('qStem').innerHTML = `<span class="word plain">${esc(card.head)}</span>`;
    $('qAsk').textContent = '这个词 / 词组的意思是？';
  }

  // 选项
  const opts = buildOptions(card);
  const box = $('qOptions');
  box.innerHTML = '';
  opts.forEach((o, i) => {
    const b = el('button', 'opt');
    b.innerHTML = `<span class="k">${'ABCD'[i]}</span><span>${esc(optText(o.gloss))}</span>`;
    b.dataset.correct = o.correct ? '1' : '0';
    b.addEventListener('click', () => answer(b, card, ex, useSentence));
    box.appendChild(b);
  });

  $('qReveal').classList.add('hidden');
  $('nextBtn').disabled = true;
  $('nextBtn').textContent = sess.i + 1 >= sess.queue.length ? '看结果' : '下一题';
  applyZh();
}

function optText(gloss) {
  let g = String(gloss || '');
  const arrow = g.lastIndexOf('→');
  if (arrow > 0) {
    const tail = g.slice(arrow + 1).trim().replace(/^生义[:：]?\s*/, '').trim();
    if (tail.length >= 2) g = tail;
  }
  const i = g.indexOf('（');
  if (i >= 4) {
    const head = g.slice(0, i).trim();
    if (head.length >= 4) return head;
  }
  return g;
}

function buildOptions(card) {
  const correct = { gloss: card.gloss, correct: true };
  const catKey = catKeyOf(card);
  const sameCat = S.cards.filter(c => c.id !== card.id && eligible(c) && catKeyOf(c) === catKey);
  const sameSub = sameCat.filter(c => (card.sub || '') && (c.sub || '') === card.sub);
  const otherSub = sameCat.filter(c => !(card.sub || '') || (c.sub || '') !== card.sub);
  const seen = new Set([optText(card.gloss).trim()]);
  const picks = [];
  const take = (arr, quota) => {
    let got = 0;
    for (const c of shuffle(arr)) {
      if (got >= quota || picks.length >= 3) break;
      const g = c.gloss.trim();
      const shown = optText(g).trim();
      if (seen.has(shown) || seen.has(g)) continue;
      seen.add(shown); seen.add(g);
      picks.push({ gloss: g, correct: false });
      got++;
    }
  };
  take(sameSub, 1);        // 一个同子类，考辨析
  take(otherSub, 2);       // 两个跨子类，考逻辑方向
  if (picks.length < 3) take(sameCat, 3 - picks.length);
  if (picks.length < 3) take(S.cards.filter(c => c.id !== card.id && eligible(c)), 3 - picks.length);
  while (picks.length < 3) picks.push({ gloss: '（暂无）', correct: false });
  return shuffle([correct, ...picks.slice(0, 3)]);
}

function renderOthers(box, card, currentEx, expanded) {
  const others = (card.ex || []).filter(e => !currentEx || e.t !== currentEx.t);
  box.innerHTML = '';
  if (!others.length) return;
  if (S.session) S.session.exExpanded = !!expanded;
  const shown = expanded ? others : others.slice(0, 2);
  const label = others.length > 1 ? `其余 ${others.length} 条例句` : '另一条例句';
  const cap = el('div', 'exlabel', expanded ? `全部 ${others.length} 条例句` : label);
  box.appendChild(cap);
  shown.forEach(e => {
    const d = el('div', 'exblock');
    d.innerHTML = `<span class="extopic">${esc(e.topic || '时文')}</span><span>${renderStem(e.t, e.hit, card.head)}</span>`;
    box.appendChild(d);
    if (S.showZh && e.zh) {
      box.appendChild(el('p', 'zh-inline', esc(e.zh)));
    }
  });
  if (!expanded && others.length > 2) {
    const b = el('button', 'more-ex', `展开其余 ${others.length - 2} 条`);
    b.addEventListener('click', () => renderOthers(box, card, currentEx, true));
    box.appendChild(b);
  }
}

function applyZh() {
  const sess = S.session;
  const ex = sess && sess.curEx;
  const zh = (ex && ex.zh) || '';
  const btn = $('zhBtn'), blk = $('qZh');
  if (!btn || !blk) return;
  btn.classList.toggle('hidden', !zh);
  btn.textContent = S.showZh ? '隐藏翻译' : '看整句翻译';
  blk.textContent = zh;
  blk.classList.toggle('hidden', !(zh && S.showZh));
  const rev = $('qReveal');
  if (sess && sess.curCard && rev && !rev.classList.contains('hidden')) {
    renderOthers($('rEx2'), sess.curCard, sess.curEx, !!sess.exExpanded);
  }
}

function answer(btn, card, ex, useSentence) {
  const sess = S.session;
  if (sess.answered) return;
  sess.answered = true;

  const right = btn.dataset.correct === '1';
  const all = $('qOptions').querySelectorAll('.opt');
  all.forEach(b => {
    b.disabled = true;
    if (b.dataset.correct === '1') b.classList.add('correct');
    else if (b === btn) b.classList.add('wrong');
    else b.classList.add('dim');
  });

  const x = p(card);
  x.n = (x.n || 0) + 1;
  x.box = x.box || 0;
  x.last = right ? 'ok' : 'no';
  x.seen = Date.now();
  if (sess.exUsed && sess.exUsed[card.id] != null) x.exIdx = sess.exUsed[card.id];
  if (right) { sess.ok++; x.ok = (x.ok || 0) + 1; x.box = Math.min(4, x.box + 1); }
  else { sess.no++; x.bad = (x.bad || 0) + 1; x.box = Math.max(0, x.box - 1); sess.wrong.push(card.id); }
  S.progress[card.id] = x;
  saveProgress();
  addToday(1);

  $('qOk').textContent = '✓ ' + sess.ok;
  $('qNo').textContent = '✗ ' + sess.no;

  // 揭示
  $('rHead').textContent = card.head;
  $('rGloss').textContent = card.gloss;
  renderOthers($('rEx2'), card, ex, false);
  const noteBits = [];
  if (ex && ex.note) noteBits.push('提示：' + ex.note);
  if (!(card.ex || []).length) noteBits.push('这个词条暂无例句，已用「看词选义」方式出题');
  $('rNote').textContent = noteBits.join(' · ');
  $('qReveal').classList.remove('hidden');
  $('nextBtn').disabled = false;
}

/* ---------------- 结果 ---------------- */
function finishQuiz() {
  const sess = S.session;
  if (!sess) return;
  const total = (sess.ok + sess.no) || sess.queue.length;
  const acc = total ? Math.round(sess.ok / total * 100) : 0;
  $('rScore').textContent = acc + '%';
  $('rSummary').textContent = `共 ${total} 题 · 正确 ${sess.ok} · 错误 ${sess.no}`;

  const list = $('rList');
  list.innerHTML = '';
  if (sess.wrong.length) {
    const h = el('p', 'hint', '这些词再练一遍：');
    list.appendChild(h);
    sess.wrong.forEach(id => {
      const c = S.byId[id];
      if (!c) return;
      const row = el('div', 'rrow');
      row.innerHTML = `<b>${esc(c.head)}</b><p>${esc(c.gloss || '（待补释义）')}</p>
        <div class="tail">${esc(c.cat || '')}${c.sub ? ' · ' + esc(c.sub) : ''}</div>`;
      list.appendChild(row);
    });
  } else {
    list.appendChild(el('p', 'hint', '全对，这一轮很干净。'));
  }
  $('retryWrong').style.display = sess.wrong.length ? '' : 'none';
  const goal = S.settings.dailyGroups || 3;
  const g = groupsToday();
  $('rPlan').innerHTML = g >= goal
    ? `今日 <b>${g} / ${goal}</b> 组 · 已达标 🎉`
    : `今日 <b>${g} / ${goal}</b> 组 · 还差 ${goal * GROUP - todayCount()} 题达标`;
  show('result');
  renderHome();
}

/* ---------------- 词库 ---------------- */
function renderBank() {
  const q = S.ui.q.trim().toLowerCase();
  let list = S.cards;
  if (S.ui.filter === 'missing') list = list.filter(c => !eligible(c));
  else if (S.ui.filter === 'dead') list = list.filter(isDead);
  else if (S.ui.filter === 'wrong') list = list.filter(c => isWrong(c) && !isDead(c));
  else if (S.ui.filter !== 'all') list = list.filter(c => catKeyOf(c) === S.ui.filter);
  if (q) list = list.filter(c => c.head.toLowerCase().includes(q) || (c.gloss || '').toLowerCase().includes(q));
  $('bankCount').textContent = `共 ${list.length} 条` + (list.length !== S.cards.length ? `（词库 ${S.cards.length}）` : '');

  const filters = $('bankFilters');
  filters.innerHTML = '';
  const defs = [{ k: 'all', n: '全部' }]
    .concat((S.bank.categories || []).map(c => ({ k: c.key, n: c.name })))
    .concat([{ k: 'wrong', n: '错题' }, { k: 'dead', n: '已斩杀' }, { k: 'missing', n: '待补释义' }]);
  defs.forEach(d => {
    const b = el('button', 'chip' + (S.ui.filter === d.k ? ' on' : ''), esc(d.n));
    b.addEventListener('click', () => { S.ui.filter = d.k; S.ui.limit = 60; renderBank(); });
    filters.appendChild(b);
  });

  const box = $('bankList');
  box.innerHTML = '';
  if (!list.length) {
    box.innerHTML = '<p class="hint" style="text-align:center;padding:28px 0">' +
      (S.ui.filter === 'dead' ? '还没有斩杀任何词。练习时点「斩杀此词」就会出现在这里。'
        : S.ui.filter === 'wrong' ? '还没有错题。' : '没有匹配的词条。') + '</p>';
  }
  list.slice(0, S.ui.limit).forEach(c => {
    const row = el('div', 'brow' + (isDead(c) ? ' dead' : ''));
    const bad = !eligible(c);
    row.innerHTML = `
      <div class="main">
        <b>${esc(c.head)}</b>${isDead(c) ? '<span class="badge dead">已斩杀</span>' : ''}${bad ? '<span class="badge warn">待补释义</span>' : ''}${(c.ex || []).length ? '' : '<span class="badge">无例句</span>'}
        <div class="g">${esc(c.gloss || '—')}</div>
        <div class="meta">${esc(c.cat || '')}${c.sub ? ' · ' + esc(c.sub) : ''}${(c.ex || []).length ? ' · ' + (c.ex || []).length + ' 例' : ''}${c.src === 'import' ? ' · 自己导入' : ''}</div>
      </div>
      <div class="acts">
        ${OFFLINE_MODE ? '' : `<button data-edit="${c.id}">编辑</button>`}
        ${isDead(c) ? `<button data-revive="${c.id}">复活</button>` : `<button data-kill="${c.id}">斩杀</button>`}
        ${OFFLINE_MODE ? '' : `<button data-del="${c.id}">删除</button>`}
      </div>`;
    box.appendChild(row);
  });
  $('loadMore').style.display = list.length > S.ui.limit ? '' : 'none';
  box.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openEdit(b.dataset.edit)));
  box.querySelectorAll('[data-kill]').forEach(b => b.addEventListener('click', () => {
    const c = S.byId[b.dataset.kill];
    if (!c) return;
    const x = p(c); x.dead = true; x.deadAt = Date.now(); x.box = 4;
    S.progress[c.id] = x; saveProgress();
    renderBank(); renderHome(); toast(`已斩杀「${c.head}」`);
  }));
  box.querySelectorAll('[data-revive]').forEach(b => b.addEventListener('click', () => {
    const c = S.byId[b.dataset.revive];
    if (!c) return;
    const x = p(c); delete x.dead; delete x.deadAt; x.box = 2;
    S.progress[c.id] = x; saveProgress();
    renderBank(); renderHome(); toast(`「${c.head}」已复活，会重新出现`);
  }));
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    const c = S.byId[b.dataset.del];
    if (!c) return;
    if (offlineBlocked()) return;
    if (!confirm(`删除「${c.head}」？`)) return;
    fetch('/api/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [c.id] }) })
      .then(r => r.json()).then(() => { removeLocal(c.id); renderBank(); toast('已删除'); });
  }));
}

function removeLocal(id) {
  S.cards = S.cards.filter(c => c.id !== id);
  delete S.byId[id];
  delete S.progress[id];
  saveProgress();
}

/* ---------------- 编辑弹窗 ---------------- */
function openEdit(id) {
  const c = S.byId[id];
  if (!c) return;
  const cats = (S.bank.categories || []).map(x => `<option ${x.name === c.cat ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const exs = (c.ex || []).slice();
  const m = $('modal');
  m.querySelector('.modal-card').innerHTML = `
    <div class="modal-head"><h2>编辑词条</h2><button class="icon-btn" data-close="1">关闭</button></div>
    <div class="tab-body">
      <label>单词 / 词组<input id="eHead" value="${esc(c.head)}"></label>
      <label>中文释义<input id="eGloss" value="${esc(c.gloss || '')}"></label>
      <label>类别<select id="eCat">${cats}</select></label>
      <div id="eExWrap" class="ex-edit"></div>
      <button class="btn-ghost small" id="eAddEx">+ 再加一条例句</button>
      <button class="btn-primary" id="eSave">保存</button>
    </div>`;
  m.classList.remove('hidden');

  const wrap = $('eExWrap');
  const renumber = () => {
    wrap.querySelectorAll(':scope > label').forEach((l, i) => {
      const t = l.firstChild;
      if (t && t.nodeType === 3) t.textContent = `例句 ${i + 1} `;
    });
  };
  const addRow = (text) => {
    const l = document.createElement('label');
    l.appendChild(document.createTextNode('例句 ' + (wrap.children.length + 1) + ' '));
    const ta = document.createElement('textarea');
    ta.className = 'eEx';
    ta.rows = 2;
    ta.value = text || '';
    l.appendChild(ta);
    wrap.appendChild(l);
    renumber();
  };
  (exs.length ? exs : [{ t: '' }]).forEach(e => addRow(e.t || ''));
  $('eAddEx').addEventListener('click', () => addRow(''));

  m.querySelector('[data-close]').addEventListener('click', () => { m.classList.add('hidden'); location.reload(); });
  $('eSave').addEventListener('click', () => {
    if (offlineBlocked()) return;
    const head = $('eHead').value.trim();
    const gloss = $('eGloss').value.trim();
    const cat = $('eCat').value;
    const ex = [];
    wrap.querySelectorAll('textarea.eEx').forEach((ta, i) => {
      const t = ta.value.trim();
      if (!t) return;
      const old = exs[i] || {};
      let hit = old.t === t ? (old.hit || '') : '';
      if (!hit) {
        const sp = findSpan(t, '', head);
        hit = sp ? t.slice(sp[0], sp[1]) : '';
      }
      ex.push({ t, hit, topic: old.topic || '', note: old.note || '' });
    });
    fetch('/api/update', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: c.id, patch: { head, gloss, cat, ex } })
    }).then(r => r.json()).then(res => {
      if (res.ok) {
        Object.assign(c, res.card);
        S.byId[c.id] = c;
        m.classList.add('hidden');
        renderBank(); renderHome(); toast('已保存');
      } else toast('保存失败');
    });
  });
}

/* ---------------- 统计 ---------------- */
function renderStats() {
  const body = $('statsBody');
  body.innerHTML = '';
  const total = S.cards.length;
  const seen = S.cards.filter(c => p(c).n).length;
  const mastered = S.cards.filter(isMastered).length;
  const boxes = [0, 0, 0, 0, 0];
  S.cards.forEach(c => { boxes[Math.min(4, p(c).box || 0)]++; });
  const blk = el('div', 'sblock');
  blk.innerHTML = `
    <h3>总体</h3>
    <div class="srow"><span>练习过</span><span>${seen} / ${total}</span></div>
    <div class="bar"><i style="width:${total ? seen / total * 100 : 0}%"></i></div>
    <div class="srow"><span>已掌握（连对 3 次以上）</span><span>${mastered} / ${total}</span></div>
    <div class="bar"><i style="width:${total ? mastered / total * 100 : 0}%"></i></div>
    <div class="srow" style="margin-top:10px"><span>熟练度分布</span><span>${boxes.map((n, i) => `L${i}:${n}`).join('  ')}</span></div>`;
  body.appendChild(blk);

  const dead = S.cards.filter(isDead);
  const db = el('div', 'sblock');
  db.innerHTML = `<h3>斩杀 ${dead.length} 个</h3>
    <div class="srow"><span>已充分掌握、不再出现</span><span>${dead.length} / ${total}</span></div>
    <div class="bar"><i style="width:${total ? dead.length / total * 100 : 0}%;background:var(--bad)"></i></div>
    <div class="dead-list">${dead.slice(0, 60).map(c => `<button class="chip" data-revive2="${c.id}">${esc(c.head)}</button>`).join('') || '<span class="hint">还没有斩杀任何词</span>'}</div>
    <p class="hint">点词条可以复活，复活后会重新进入练习。</p>`;
  body.appendChild(db);
  db.querySelectorAll('[data-revive2]').forEach(b => b.addEventListener('click', () => {
    const c = S.byId[b.dataset.revive2];
    if (!c) return;
    const x = p(c); delete x.dead; delete x.deadAt; x.box = 2;
    S.progress[c.id] = x; saveProgress();
    renderStats(); renderHome(); toast(`「${c.head}」已复活`);
  }));

  const goal = S.settings.dailyGroups || 3;
  const hb = el('div', 'sblock');
  hb.innerHTML = `<h3>每日计划</h3>
    <div class="srow"><span>今天</span><span>${groupsToday()} / ${goal} 组（${todayCount()} 题）</span></div>
    <div class="bar"><i style="width:${Math.min(100, todayCount() / (goal * GROUP) * 100)}%"></i></div>
    <div class="srow" style="margin-top:8px"><span>连续达标</span><span>${streakDays()} 天</span></div>`;
  body.appendChild(hb);

  (S.bank.categories || []).forEach(cat => {
    const list = S.cards.filter(c => catKeyOf(c) === cat.key);
    if (!list.length) return;
    const m = list.filter(isMastered).length;
    const b = el('div', 'sblock');
    b.innerHTML = `<h3>${esc(cat.name)}</h3>
      <div class="srow"><span>${list.length} 个词</span><span>掌握 ${m}</span></div>
      <div class="bar"><i style="width:${m / list.length * 100}%"></i></div>`;
    body.appendChild(b);
  });
}

/* ---------------- 导入 ---------------- */
let importState = { items: [] };

function guessCat(gloss) {
  const g = gloss || '';
  if (/熟义|生义/.test(g)) return '熟词生义';
  if (/^(然而|但是|不过|虽然|尽管|因此|所以|因为|而且|此外|首先|总之|例如|关于|在.*方面)/.test(g)) return '逻辑连接词';
  if (/的（?褒义|的（?贬义|的（?中性|的$|的；/.test(g)) return '态度评价词';
  return '';
}

function showPreview(cands, source) {
  const have = new Set(S.cards.map(c => c.head.trim().toLowerCase()));
  importState.items = cands.map(c => {
    const dup = have.has(c.head.trim().toLowerCase());
    return { head: c.head, gloss: c.gloss || '', cat: guessCat(c.gloss) || '逻辑连接词', dup, sel: !dup };
  });
  const pv = $('preview');
  pv.classList.remove('hidden');
  const dupN = importState.items.filter(x => x.dup).length;
  $('previewInfo').textContent = `解析到 ${cands.length} 条` + (dupN ? ` · 其中 ${dupN} 条词库已有` : '');
  const box = $('previewList');
  box.innerHTML = '';
  importState.items.forEach((it, i) => {
    const row = el('div', 'prow' + (it.dup ? ' dup' : ''));
    row.innerHTML = `<input type="checkbox" ${it.sel ? 'checked' : ''} ${it.dup ? 'disabled' : ''} data-i="${i}">
      <div><b>${esc(it.head)}</b> <span class="pg">${esc(it.gloss || '（无释义，导入后可补）')}</span></div>`;
    box.appendChild(row);
  });
  box.querySelectorAll('input[type=checkbox]').forEach(cb => {
    cb.addEventListener('change', () => { importState.items[+cb.dataset.i].sel = cb.checked; });
  });
  $('checkAll').checked = importState.items.some(x => x.sel);
  pv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function doImport() {
  const picks = importState.items.filter(x => x.sel && !x.dup);
  if (!picks.length) return toast('没有选中要导入的词条');
  const res = await fetch('/api/add', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards: picks.map(x => ({ head: x.head, gloss: x.gloss, cat: x.cat, sub: '', ex: [], src: 'import' })) })
  }).then(r => r.json());
  toast(`新增 ${res.added} 条${res.skipped ? '，跳过重复 ' + res.skipped + ' 条' : ''}`);
  await loadBank();
  renderBank(); renderHome();
  $('modal').classList.add('hidden');
  $('preview').classList.add('hidden');
  importState.items = [];
}

function renderImportModal() {
  if (offlineBlocked()) return;
  const body = `
    <div class="modal-head"><h2>扩充词库</h2><button class="icon-btn" id="closeModal">关闭</button></div>
    <div class="tabs" id="impTabs">
      <button data-tab="text" class="on">粘贴文本</button>
      <button data-tab="pdf">上传 PDF</button>
      <button data-tab="image">拍照 / 图片</button>
      <button data-tab="manual">手动添加</button>
    </div>
    <div class="tab-body" id="tab-text">
      <p class="hint">每行一个词条，支持这几种写法：<br>
        <code>in light of 鉴于；考虑到</code><br>
        <code>account for　解释；占（比例）</code><br>
        <code>resilient | 有韧性的</code><br>
        只有英文也行，导入后可在词库补释义；重复的词自动跳过。</p>
      <textarea id="impText" placeholder="in light of 鉴于&#10;resilient 有韧性的"></textarea>
      <button class="btn-primary" id="btnParseText">解析</button>
    </div>
    <div class="tab-body hidden" id="tab-pdf">
      <p class="hint">上传 PDF，自动抽取里面的英文词条与中文释义。扫描版 PDF 请改用拍照。</p>
      <input type="file" id="pdfFile" accept="application/pdf">
      <p class="hint" id="pdfStatus"></p>
    </div>
    <div class="tab-body hidden" id="tab-image">
      <p class="hint">拍词表的照片（或从相册选），本机 OCR 识别，不用联网。</p>
      <input type="file" id="imgFile" accept="image/*" capture="environment">
      <p class="hint" id="imgStatus"></p>
    </div>
    <div class="tab-body hidden" id="tab-manual">
      <label>单词 / 词组<input id="mHead" placeholder="e.g. in light of"></label>
      <label>中文释义<input id="mGloss" placeholder="鉴于；考虑到"></label>
      <label>类别<select id="mCat"><option>逻辑连接词</option><option>态度评价词</option><option>高频动词短语</option><option>熟词生义</option></select></label>
      <label>例句 1（可选）<textarea id="mEx1" rows="2"></textarea></label>
      <label>例句 2（可选）<textarea id="mEx2" rows="2"></textarea></label>
      <button class="btn-primary" id="btnManualAdd">添加</button>
    </div>
    <div class="preview hidden" id="preview">
      <div class="preview-head"><span id="previewInfo">解析到 0 条</span>
        <label class="checkall"><input type="checkbox" id="checkAll" checked> 全选</label></div>
      <div class="preview-list" id="previewList"></div>
      <button class="btn-primary" id="btnImport">导入所选</button>
    </div>`;
  $('modal').querySelector('.modal-card').innerHTML = body;
  $('modal').classList.remove('hidden');

  $('closeModal').addEventListener('click', () => $('modal').classList.add('hidden'));
  $('impTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    $('impTabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    ['text', 'pdf', 'image', 'manual'].forEach(t => $('tab-' + t).classList.toggle('hidden', t !== b.dataset.tab));
    $('preview').classList.add('hidden');
  });

  $('btnParseText').addEventListener('click', async () => {
    const text = $('impText').value;
    if (!text.trim()) return toast('先粘贴词表文本');
    const r = await fetch('/api/parse_text', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).then(x => x.json());
    if (!r.candidates.length) return toast('没解析出词条，检查一下格式');
    showPreview(r.candidates, 'text');
  });

  $('pdfFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    $('pdfStatus').textContent = '正在解析 PDF…';
    const r = await fetch('/api/parse_pdf', { method: 'POST', body: f }).then(x => x.json());
    if (r.error) { $('pdfStatus').textContent = r.error; return; }
    $('pdfStatus').textContent = `解析到 ${r.candidates.length} 条`;
    if (r.candidates.length) showPreview(r.candidates, 'pdf');
  });

  $('imgFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    $('imgStatus').textContent = '正在识别图片…';
    const r = await fetch('/api/parse_image', { method: 'POST', body: f }).then(x => x.json());
    if (r.error) { $('imgStatus').textContent = r.error; return; }
    $('imgStatus').textContent = `识别到 ${r.candidates.length} 条`;
    if (r.candidates.length) showPreview(r.candidates, 'image');
  });

  $('btnManualAdd').addEventListener('click', async () => {
    const head = $('mHead').value.trim();
    const gloss = $('mGloss').value.trim();
    if (!head) return toast('先填单词或词组');
    const ex = [];
    [1, 2].forEach(k => {
      const t = $('mEx' + k).value.trim();
      if (t) {
        const sp = findSpan(t, '', head);
        ex.push({ t, hit: sp ? t.slice(sp[0], sp[1]) : '', topic: '', note: '' });
      }
    });
    const r = await fetch('/api/add', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards: [{ head, gloss, cat: $('mCat').value, sub: '', ex, src: 'import' }] })
    }).then(x => x.json());
    if (r.added) { toast('已添加'); await loadBank(); renderBank(); renderHome(); $('modal').classList.add('hidden'); }
    else toast('词库已有这个词，已跳过');
  });

  $('checkAll').addEventListener('change', e => {
    const on = e.target.checked;
    importState.items.forEach(x => { if (!x.dup) x.sel = on; });
    $('previewList').querySelectorAll('input[type=checkbox]').forEach(cb => {
      const it = importState.items[+cb.dataset.i];
      if (!it.dup) cb.checked = on;
    });
  });
  $('btnImport').addEventListener('click', doImport);
}

/* ---------------- 事件绑定 ---------------- */
/* ---------- IndexedDB 缓存（词库 4.6MB，缓存后打开更快） ---------- */
function idbOpen() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('no idb'));
    const req = indexedDB.open('vkw', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
function idbGet(k) {
  return idbOpen().then(db => new Promise((res) => {
    const tx = db.transaction('kv', 'readonly').objectStore('kv').get(k);
    tx.onsuccess = () => res(tx.result || null);
    tx.onerror = () => res(null);
  })).catch(() => null);
}
function idbPut(k, v) {
  return idbOpen().then(db => new Promise((res) => {
    const os = db.transaction('kv', 'readwrite').objectStore('kv');
    os.put(v, k);
    os.transaction.oncomplete = () => res(true);
    os.transaction.onerror = () => res(false);
  })).catch(() => false);
}

function applyBank(b) {
  S.bank = b;
  S.cards = b.cards || [];
  S.byId = {};
  S.cards.forEach(c => { S.byId[c.id] = c; });
}

function withTimeout(p, ms, fallback) {
  return Promise.race([
    p.catch(() => fallback),
    new Promise(res => setTimeout(() => res(fallback), ms)),
  ]);
}

async function loadBank() {
  if (window.__BANK__ && window.__BANK__.cards) {   // 单文件离线版：词库已内联
    applyBank(window.__BANK__);
    S.cacheState = 'inline';
    return;
  }
  if (STATIC_BASE) {                                 // 托管版：CDN 取不到就回退到 Pages
    const b = await fetchJsonAny([STATIC_BASE + '/bank.json', FALLBACK_BASE + '/bank.json']);
    if (b) { S.cacheState = 'cdn'; applyBank(b); return; }
    throw new Error('bank unavailable');
  }
  let ver = null;
  try { ver = (await fetch('/api/version').then(r => r.json())).v; } catch (e) {}
  // 只有在确认过 IDB 可用的设备上才走缓存（避免某些浏览器卡在 open 上）
  let idbOK = false;
  try { idbOK = localStorage.getItem('vkw_idbok') === '1'; } catch (e) {}
  if (ver && idbOK) {
    const cached = await withTimeout(idbGet('bank:' + ver), 900, null);
    if (cached && cached.cards && cached.cards.length) { applyBank(cached); S.cacheState = 'hit'; return; }
  }
  const b = await fetch('/api/bank').then(r => r.json());
  S.cacheState = 'miss';
  applyBank(b);
  if (ver) {
    withTimeout(idbPut('bank:' + ver, b), 12000, false).then(ok => {
      try { ok ? localStorage.setItem('vkw_idbok', '1') : localStorage.removeItem('vkw_idbok'); } catch (e) {}
      if (!ok) return;
      // 清掉旧版本，避免占空间
      withTimeout(idbOpen().then(db => {
        const os = db.transaction('kv', 'readwrite').objectStore('kv');
        os.getAllKeys().onsuccess = (e) => {
          e.target.result.forEach(k => { if (k !== 'bank:' + ver) os.delete(k); });
        };
        return true;
      }), 4000, false);
    });
  }
}

async function loadRoots() {
  if (window.__ROOTS__) {
    ROOTS.roots = window.__ROOTS__.roots || {};
    ROOTS.map = window.__ROOTS__.map || {};
    ROOTS_READY = true;
    return;
  }
  try {
    const d = await fetchJsonAny([(STATIC_BASE || '') + '/static/roots.json', FALLBACK_BASE + '/static/roots.json']);
    if (!d) return;
    ROOTS.roots = d.roots || {};
    ROOTS.map = d.map || {};
    ROOTS_READY = true;
  } catch (e) { /* 没有词根数据也不影响其它功能 */ }
}

async function loadDict() {
  if (window.__DICT__) { Object.assign(DICT, window.__DICT__); DICT_READY = true; return; }
  try {
    const d = await fetchJsonAny([(STATIC_BASE || '') + '/static/dict.json', FALLBACK_BASE + '/static/dict.json']);
    if (!d) return;
    Object.keys(d).forEach(k => { DICT[k] = d[k]; });
    DICT_READY = true;
  } catch (e) { /* 没有词典就只做目标词高亮 */ }
}

function bind() {
  $('mixBtn').addEventListener('click', () => startQuiz(S.cards, '混合复习'));
  $('goBank').addEventListener('click', () => { S.ui.limit = 60; show('bank'); renderBank(); });
  $('closeBank').addEventListener('click', () => { show('home'); renderHome(); });
  $('goStats').addEventListener('click', () => { show('stats'); renderStats(); });
  $('closeStats').addEventListener('click', () => { show('home'); renderHome(); });
  $('openImport').addEventListener('click', renderImportModal);
  if (OFFLINE_MODE) {
    const oi = $('openImport');
    if (oi) oi.classList.add('hidden');
  }
  $('loadMore').addEventListener('click', () => { S.ui.limit += 60; renderBank(); });

  $('bankSearch').addEventListener('input', e => { S.ui.q = e.target.value; S.ui.limit = 60; renderBank(); });

  $('segCount').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S.settings.count = Number(b.dataset.v); saveSettings(); syncSegs();
  });
  $('segSource').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S.settings.source = b.dataset.v; saveSettings(); syncSegs();
  });
  $('segMode').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S.settings.mode = b.dataset.v; saveSettings(); syncSegs();
  });

  $('quitQuiz').addEventListener('click', () => {
    if (S.session && S.session.i > 0 && !confirm('退出本轮？已答的会记进进度')) return;
    S.session = null; show('home'); renderHome();
  });
  $('nextBtn').addEventListener('click', nextQuestion);
  $('again').addEventListener('click', () => startQuiz(S.cards, '混合复习'));
  $('backHome').addEventListener('click', () => { show('home'); renderHome(); });
  $('retryWrong').addEventListener('click', () => {
    const ids = (S.session && S.session.wrong) || [];
    const list = ids.map(id => S.byId[id]).filter(Boolean);
    if (list.length) startQuiz(list, '错题重练');
  });
  $('resetProgress').addEventListener('click', () => {
    if (!confirm('清空所有练习记录？（词库和斩杀记录保留）')) return;
    S.progress = {}; saveProgress();
    S.daily = { d: {} }; saveDaily();
    renderStats(); renderHome(); toast('已清空练习记录');
  });

  $('killBtn').addEventListener('click', killCurrent);
  $('zhBtn').addEventListener('click', e => {
    e.stopPropagation();
    S.showZh = !S.showZh;
    saveSettings();
    applyZh();
  });
  $('qZh').addEventListener('click', () => { S.showZh = false; saveSettings(); applyZh(); });
  $('segAnno').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    S.settings.anno = b.dataset.v === '1';
    saveSettings(); syncSegs();
    const legend = $('qLegend');
    if (legend) legend.classList.toggle('hidden', !S.settings.anno);
    toast(S.settings.anno ? '已开启考纲词标注' : '已关闭考纲词标注');
  });

  $('wsClose').addEventListener('click', closeWordSheet);
  $('sheetMask').addEventListener('click', closeWordSheet);
  $('rvClose').addEventListener('click', () => $('rootView').classList.add('hidden'));
  $('rootView').addEventListener('click', e => {
    if (e.target.id === 'rootView') $('rootView').classList.add('hidden');
  });
  document.addEventListener('click', e => {
    const el = e.target.closest('.exw');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    openWordSheet(el.dataset.w);
  });
  $('segGroups').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    S.settings.dailyGroups = Number(b.dataset.v);
    saveSettings(); renderPlan(); renderHome();
    toast(`每日目标：${S.settings.dailyGroups} 组（${goalWords()} 题）`);
  });

  document.addEventListener('keydown', e => {
    if ($('view-quiz').classList.contains('hidden')) return;
    if (e.key >= '1' && e.key <= '4') {
      const b = $('qOptions').querySelectorAll('.opt')[+e.key - 1];
      if (b && !b.disabled) b.click();
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (!$('nextBtn').disabled) { e.preventDefault(); nextQuestion(); }
    }
  });
}

async function main() {
  loadProgress(); loadDaily(); loadSettings();
  await Promise.all([loadBank(), loadDict(), loadRoots()]);
  bind();
  renderHome();
  if (!S.cards.length) toast('词库是空的，点「词库管理」导入词表', 4000);

  // 调试/演示入口：?auto=quiz&ans=2 自动开一轮并作答；?auto=result 跑到结算页
  const qs = new URLSearchParams(location.search);
  const auto = qs.get('auto');
  if (qs.get('mode')) { S.settings.mode = qs.get('mode'); syncSegs(); }
  if (qs.get('selftest')) {
    const badSpan = [], badOpt = [];
    S.cards.forEach(c => {
      (c.ex || []).forEach(e => { if (!findSpan(e.t, e.hit, c.head)) badSpan.push(c.head); });
      if (!eligible(c)) return;
      const o = buildOptions(c);
      if (o.length !== 4 || o.filter(x => x.correct).length !== 1) { badOpt.push(c.head + ':count'); return; }
      const texts = o.map(x => optText(x.gloss).trim());
      if (new Set(texts).size !== 4) badOpt.push(c.head + ':dup');
      if (texts.filter(t => t === optText(c.gloss).trim()).length !== 1) badOpt.push(c.head + ':correct');
      if (texts.includes('（暂无）')) badOpt.push(c.head + ':empty');
    });
    document.title = `selftest span=${badSpan.length} opt=${badOpt.length} | ${badSpan.slice(0, 6).join(',')} | ${badOpt.slice(0, 6).join(',')}`;
  }
  if (auto === 'bank') { if (qs.get('filter')) S.ui.filter = qs.get('filter'); S.ui.limit = 60; show('bank'); renderBank(); }
  if (qs.get('idbtest')) { withTimeout(idbPut('t',{x:7}),3000,false).then(async ok => { const v = await withTimeout(idbGet('t'),2000,null); document.title = 'idb write=' + ok + ' read=' + (v && v.x); }); }

  if (qs.get('scrolltest')) {
    setTimeout(() => {
      const de = document.documentElement, b = document.body;
      const before = window.scrollY;
      window.scrollTo(0, 400);
      const after = window.scrollY;
      document.title = 'sh=' + de.scrollHeight + ' ih=' + innerHeight +
        ' scrollY ' + before + '->' + after +
        ' htmlOv=' + getComputedStyle(de).overflowY + '/' + getComputedStyle(de).overflowX +
        ' bodyOv=' + getComputedStyle(b).overflowY + '/' + getComputedStyle(b).overflowX;
    }, 1500);
  }

  if (qs.get('hitprobe')) {
    setTimeout(() => {
      const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      const chain = []; let n = el;
      while (n && n !== document.documentElement) {
        const cs = getComputedStyle(n);
        if (cs.position === 'fixed' || cs.position === 'absolute') {
          const r = n.getBoundingClientRect();
          if (r.width > innerWidth * 0.8 && r.height > innerHeight * 0.8) {
            chain.push(n.tagName + '#' + n.id + '.' + n.className + ' ov=' + cs.overflowY);
          }
        }
        n = n.parentElement;
      }
      document.title = 'at=' + (el ? el.tagName + '#' + el.id + '.' + el.className : '?') +
        ' scroller=' + (document.scrollingElement === document.documentElement ? 'html' : 'body') +
        ' covers=[' + chain.join(' ; ') + ']';
    }, 1500);
  }
  if (qs.get('dbg')) {
    const wide = [...document.querySelectorAll('body *')]
      .filter(n => n.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 8)
      .map(n => n.tagName + '.' + (n.className || '') + ':' + Math.round(n.getBoundingClientRect().right));
    document.title = document.documentElement.scrollWidth + 'x' + innerWidth + ' cache=' + S.cacheState + ' | ' + wide.join(' ; ');
  }
  if (auto === 'import') { renderImportModal(); if (qs.get('tab')) { const b = $('impTabs').querySelector(`[data-tab="${qs.get('tab')}"]`); if (b) b.click(); } }
  if (auto === 'stats') { show('stats'); renderStats(); }
  if (qs.get('zh')) {
    setTimeout(() => { const b = $('zhBtn'); if (b && !b.classList.contains('hidden')) b.click(); }, 1000);
  }
  if (qs.get('root')) { setTimeout(() => openRootView(qs.get('root')), 900); }
  if (qs.get('tap')) {
    setTimeout(() => { const els=[...document.querySelectorAll('.exw')]; const el=els.find(x=>ROOTS.map[x.dataset.w])||els[0]; if (el) el.click(); }, 1200);
    setTimeout(() => { const b = document.getElementById('wsRootMore'); if (b && !b.closest('.hidden')) b.click(); }, 2200);
  }
  if (auto === 'quiz' || auto === 'result') {
    let list = S.cards;
    if (qs.get('head')) {
      const c = S.cards.find(x => x.head.toLowerCase() === qs.get('head').toLowerCase());
      if (c) list = [c].concat(S.cards.filter(x => x.id !== c.id));
    }
    startQuiz(list, '演示');
    if (qs.get('head') && S.session) {
      const c = S.cards.find(x => x.head.toLowerCase() === qs.get('head').toLowerCase());
      if (c) { S.session.queue[0] = c; S.session.i = -1; nextQuestion(); }
    }
    const ans = Number(qs.get('ans') || 0);
    if (ans) {
      setTimeout(() => {
        const b = $('qOptions').querySelectorAll('.opt')[Math.max(0, Math.min(3, ans - 1))];
        if (b) b.click();
      }, 120);
    }
    if (qs.get('kill')) {
      setTimeout(() => { const b = $('killBtn'); if (b) b.click(); }, 900);
      setTimeout(() => {
        const dead = S.cards.filter(isDead);
        document.title = `dead=${dead.length} [${dead.map(c => c.head).join(',')}] queue=${S.session ? S.session.queue.length : 0}`;
      }, 2000);
    }
    if (qs.get('expand')) {
      setTimeout(() => { const b = document.querySelector('.more-ex'); if (b) b.click(); }, 600);
    }
    if (auto === 'result') {
      let k = 0, done = false;
      const clickOne = () => {
        const bs = $('qOptions').querySelectorAll('.opt');
        const right = Array.from(bs).find(b => b.dataset.correct === '1');
        if (right && k % 2 === 0) right.click(); else if (bs[0]) bs[0].click();
      };
      const step = () => {
        if (done || !S.session) return;
        if (!S.session.answered) clickOne();
        setTimeout(() => {
          if (done) return;
          k++;
          if (k >= 6) { done = true; return finishQuiz(); }
          nextQuestion();
          step();
        }, 70);
      };
      setTimeout(step, 250);
    }
  }
}

main();
})();
