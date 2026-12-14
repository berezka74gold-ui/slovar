// Словарик: общий код для казахского и английского словарей.
// Настройки словаря задаются в window.SLOVAR в index.html папки kz/ или en/.
//
// Два режима:
//  - на телефоне (и по ссылке ?view=child) — режим ребёнка: тесты, успехи, список слов;
//    слова сами берутся из words.json на GitHub, успехи хранятся в телефоне;
//  - на компьютере (localhost, через «Ввод слов») — режим взрослого: ввод слов
//    и кнопка «Отправить на телефон» (там же слова озвучиваются).
(function () {
  'use strict';

  const C = window.SLOVAR;
  const $app = document.getElementById('app');
  const QUIZ_SIZE = 10;
  const NEW_DAYS = 7;      // «новые слова» — добавленные за последнюю неделю
  const NEW_FALLBACK = 10; // если за неделю ничего — последние 10
  const LEARNED_BOX = 3;   // угадал 3 раза подряд — выучено
  const AUDIO_CACHE = 'slovarik-audio';
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const EDITOR = isLocal && new URLSearchParams(location.search).get('view') !== 'child';

  // ---------- Мелочи ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  // Поиск: без разницы большие/маленькие, е/ё, и казахские буквы ищутся обычными (а → ә, к → қ…).
  const FOLD = { 'ё': 'е', 'ә': 'а', 'і': 'и', 'ң': 'н', 'ғ': 'г', 'ү': 'у', 'ұ': 'у', 'қ': 'к', 'ө': 'о', 'һ': 'х' };
  function fold(s) {
    return String(s || '').toLowerCase().replace(/[ёәіңғүұқөһ]/g, (c) => FOLD[c]).replace(/\s+/g, ' ').trim();
  }
  function matches(x, q) {
    return !q || fold(x.w).includes(q) || fold(x.t).includes(q);
  }
  function searchBoxHtml(value) {
    return '<div class="search-box"><span class="search-ico">🔍</span>' +
      '<input id="search" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Найти слово…" value="' + esc(value) + '">' +
      '<button type="button" class="search-clear" id="search-clear" aria-label="Очистить"' + (value ? '' : ' hidden') + '>✕</button></div>';
  }
  function bindSearch(onChange) {
    const inp = document.getElementById('search');
    const clr = document.getElementById('search-clear');
    if (!inp) return;
    inp.addEventListener('input', () => { clr.hidden = !inp.value; onChange(inp.value); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    clr.addEventListener('click', () => { inp.value = ''; clr.hidden = true; onChange(''); inp.focus(); });
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }
  function stars(box) {
    const b = Math.max(0, Math.min(5, box || 0));
    return '<span class="stars" title="Насколько выучено">' + '★'.repeat(b) + '<span class="dim">' + '★'.repeat(5 - b) + '</span></span>';
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return n + ' ' + one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' ' + few;
    return n + ' ' + many;
  }
  const wordsCountText = (n) => plural(n, 'слово', 'слова', 'слов');
  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function dayStr(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function today() {
    return dayStr(new Date());
  }
  function daysAgo(s) {
    if (!s) return Infinity;
    const [y, m, d] = s.split('-').map(Number);
    const t = new Date();
    return Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(y, m - 1, d)) / 86400000);
  }
  function header(title, back) {
    return (
      '<header>' +
      (back ? '<button class="back" data-act="back" aria-label="Назад">←</button>' : '') +
      '<h1>' + esc(title) + '</h1></header>'
    );
  }
  async function fetchServerWords() {
    const r = await fetch('words.json?t=' + Date.now(), { cache: 'no-store' });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return (d && Array.isArray(d.words) ? d.words : []).filter((y) => y && y.id && y.w && y.t);
  }

  // ---------- Голос ----------
  let voice = null;
  let voicesLoaded = false;
  const hasTTS = 'speechSynthesis' in window;

  function pickVoice() {
    if (!hasTTS) return;
    const vs = speechSynthesis.getVoices();
    voicesLoaded = vs.length > 0;
    const norm = (l) => (l || '').toLowerCase().replace('_', '-');
    const want = norm(C.ttsLang);
    voice =
      vs.find((v) => norm(v.lang) === want) ||
      vs.find((v) => norm(v.lang).startsWith(C.lang + '-') || norm(v.lang) === C.lang) ||
      null;
  }
  if (hasTTS) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }

  let currentAudio = null;
  function stopSound() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if (hasTTS) speechSynthesis.cancel();
  }
  function playUrl(url) {
    stopSound();
    const a = new Audio(url);
    currentAudio = a;
    // AbortError — звук просто прервали следующим нажатием, это не ошибка.
    return a.play().then(() => true, (e) => !!e && e.name === 'AbortError');
  }
  function speakTTS(text) {
    if (!hasTTS || !text) return false;
    pickVoice();
    if (!voice && voicesLoaded) return false;
    stopSound();
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : C.ttsLang;
    u.rate = 0.85;
    speechSynthesis.speak(u);
    return true;
  }
  // У слова есть звук (Айгуль/Даулет) — играем его, иначе голос телефона.
  async function speakWord(wd) {
    if (wd.audio && (await playUrl(wd.audio))) return true;
    if (speakTTS(wd.w)) return true;
    toast(wd.audio ? 'Звук не загрузился. Нужен интернет один раз.' : 'Слово ещё не озвучено.');
    return false;
  }

  // =====================================================================
  //  РЕЖИМ РЕБЁНКА
  // =====================================================================
  let words = [];
  let stats = {};

  function loadState() {
    let d = {};
    try {
      d = JSON.parse(localStorage.getItem(C.storeKey) || '{}') || {};
    } catch (e) { /* пусто */ }
    words = Array.isArray(d.words) ? d.words : [];
    stats = Object.assign({ dir: 'ru', mode: 'pick', tests: 0, best: 0, perfect: 0, right: 0, wrong: 0, streak: 0, lastDay: '' }, d.stats || {});
  }
  function saveState() {
    localStorage.setItem(C.storeKey, JSON.stringify({ words, stats }));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }
  function byId(id) {
    return words.find((x) => x.id === id);
  }
  const isLearned = (x) => (x.box || 0) >= LEARNED_BOX;
  const isHard = (x) => (x.wrong || 0) > 0 && !isLearned(x);
  const neverAsked = (x) => !(x.right || x.wrong);
  // Новые слова: за неделю, а если за неделю ничего — последние 10.
  function newWords() {
    const week = words.filter((x) => daysAgo(x.added) <= NEW_DAYS);
    if (week.length) return { list: week, label: 'за неделю: ' + wordsCountText(week.length) };
    const last = words.slice(-NEW_FALLBACK);
    return { list: last, label: 'последние ' + wordsCountText(last.length) };
  }
  function streakNow() {
    const a = daysAgo(stats.lastDay);
    return a <= 1 ? stats.streak || 0 : 0;
  }

  // Берём свежий список слов с GitHub; звёздочки (успехи) остаются из телефона.
  async function syncWords() {
    let server;
    try {
      server = await fetchServerWords();
    } catch (e) {
      return; // нет интернета — учим то, что уже есть
    }
    const old = {};
    words.forEach((x) => (old[x.id] = x));
    const next = server.map((y) => {
      const o = old[y.id] || {};
      return {
        id: y.id, w: y.w, t: y.t, audio: y.audio || '', added: y.added || '',
        box: o.box || 0, right: o.right || 0, wrong: o.wrong || 0, last: o.last || 0,
      };
    });
    cacheAudio(next);
    if (JSON.stringify(next) === JSON.stringify(words)) return;
    const hadWords = words.length > 0;
    const added = next.filter((x) => !old[x.id]).length;
    words = next;
    saveState();
    if (added && hadWords) toast('Новых слов: ' + added + ' 🎉');
    const h = location.hash.replace(/^#/, '');
    if (h === '' || h === 'list' || h === 'stats') render();
  }
  // Заранее скачиваем звуки слов в телефон — чтобы говорили и без интернета.
  async function cacheAudio(list) {
    if (!('caches' in window)) return;
    try {
      const c = await caches.open(AUDIO_CACHE + '-' + C.lang);
      const want = new Set(list.filter((x) => x.audio).map((x) => new URL(x.audio, location.href).href));
      for (const req of await c.keys()) if (!want.has(req.url)) await c.delete(req);
      for (const url of want) if (!(await c.match(url))) await c.add(url).catch(() => {});
    } catch (e) { /* не страшно */ }
  }

  function renderHome() {
    const n = words.length;
    const dirRu = stats.dir !== 'fw';
    const isPick = stats.mode !== 'self';
    let body;
    if (!n) {
      body =
        '<div class="count">Словарь пока пустой</div>' +
        '<p class="hint">Слова появятся, когда взрослый добавит их на компьютере. Нужен интернет.</p>' +
        '<button class="big light" data-act="refresh">🔄 Проверить новые слова</button>';
    } else {
      const nw = newWords();
      const fresh = nw.list.filter(neverAsked).length;
      const hard = words.filter(isHard).length;
      const learned = words.filter(isLearned).length;
      const streak = streakNow();
      body =
        '<div class="dir-switch">' +
        '<button data-act="dir" data-dir="ru" class="' + (dirRu ? 'on' : '') + '">русское → ' + esc(C.langNameShort) + '</button>' +
        '<button data-act="dir" data-dir="fw" class="' + (dirRu ? '' : 'on') + '">' + esc(C.langNameShort) + ' → русское</button>' +
        '</div>' +
        '<div class="dir-switch mode-switch">' +
        '<button data-act="mode" data-mode="pick" class="' + (isPick ? 'on' : '') + '">🎯 Тест</button>' +
        '<button data-act="mode" data-mode="self" class="' + (isPick ? '' : 'on') + '">📖 Учёба</button>' +
        '</div>' +
        '<p class="mode-hint">' + (isPick
          ? 'Выбери правильный ответ из пяти. Идёт в «Успехи».'
          : 'Вспомни сам и проверь себя. Это тренировка — в «Успехи» не идёт.') + '</p>' +
        '<button class="big main" data-act="quiz" data-set="new">🆕 Новые слова<small>' + esc(nw.label) + '</small>' +
        (fresh ? '<span class="badge">Новые! ' + fresh + '</span>' : '') + '</button>' +
        '<button class="big second" data-act="quiz" data-set="all">📚 Все слова<small>' + Math.min(QUIZ_SIZE, n) + ' из ' + wordsCountText(n) + '</small></button>' +
        (hard ? '<button class="big hard" data-act="quiz" data-set="hard">🔥 Трудные слова<small>' + wordsCountText(hard) + '</small></button>' : '') +
        '<div class="progress-box">' +
        '<div class="pb-title">Выучено ' + learned + ' из ' + wordsCountText(n) + '</div>' +
        '<div class="progress"><div style="width:' + Math.round((learned / n) * 100) + '%"></div></div>' +
        (streak ? '<div class="streak">🔥 Занимаешься ' + plural(streak, 'день', 'дня', 'дней') + ' подряд!</div>' : '') +
        '</div>' +
        '<div class="two">' +
        '<button class="big light" data-act="list">📖 Слова</button>' +
        '<button class="big light" data-act="stats">🏆 Успехи</button>' +
        '</div>';
      if (hasTTS && voicesLoaded && !voice && words.some((x) => !x.audio)) {
        body += '<div class="voice warn">Часть слов ещё не озвучена: их озвучит компьютер при отправке.</div>';
      }
    }
    $app.innerHTML = header(C.title, false) + '<main class="home">' + body + '</main>';
  }

  // --- Список слов ---
  let listTab = 'new';
  let listFilter = '';
  const TABS = [
    ['new', 'Новые'],
    ['all', 'Все'],
    ['learned', 'Выученные'],
    ['hard', 'Трудные'],
  ];
  function tabWords(tab) {
    if (tab === 'new') return newWords().list;
    if (tab === 'learned') return words.filter(isLearned);
    if (tab === 'hard') return words.filter(isHard);
    return words;
  }
  function renderList() {
    $app.innerHTML =
      header('Слова', true) +
      '<main class="list">' +
      '<div class="tabs">' +
      TABS.map(([k, name]) => '<button data-act="tab" data-tab="' + k + '" class="' + (k === listTab ? 'on' : '') + '">' + name + ' <i>' + tabWords(k).length + '</i></button>').join('') +
      '</div>' +
      (words.length ? searchBoxHtml(listFilter) : '') +
      '<div id="list-items"></div>' +
      '</main>';
    renderListItems();
    bindSearch((v) => { listFilter = v; renderListItems(); });
  }
  function renderListItems() {
    const box = document.getElementById('list-items');
    if (!box) return;
    const q = fold(listFilter);
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', !q && b.dataset.tab === listTab));
    if (q) {
      // Ищем по всему словарю, какая бы вкладка ни была открыта.
      const found = words.filter((x) => matches(x, q)).slice().reverse();
      box.innerHTML = found.length
        ? '<p class="found">Найдено: ' + found.length + '</p>' + found.map(itemHtml).join('')
        : '<p class="hint">Такого слова нет.</p>';
      return;
    }
    const items = tabWords(listTab).slice().reverse(); // новые сверху
    if (!items.length) {
      const empty = { new: 'Новых слов нет.', learned: 'Пока нет выученных слов. Слово выучено, если угадал его 3 раза подряд.', hard: 'Трудных слов нет. Молодец! 👍', all: words.length ? 'Ничего не найдено.' : 'Пока нет ни одного слова.' };
      box.innerHTML = '<p class="hint">' + empty[listTab] + '</p>';
      return;
    }
    box.innerHTML = items.map(itemHtml).join('');
  }
  function itemHtml(x) {
    return (
      '<div class="item">' +
      '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' +
      '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span>' + stars(x.box) + '</div>' +
      '</div>'
    );
  }

  // --- Успехи ---
  function renderStats() {
    const n = words.length;
    const learned = words.filter(isLearned).length;
    const hard = words.filter(isHard);
    const total = (stats.right || 0) + (stats.wrong || 0);
    const cell = (big, small) => '<div class="st"><b>' + big + '</b><span>' + small + '</span></div>';
    $app.innerHTML =
      header('Мои успехи', true) +
      '<main class="stats">' +
      '<div class="st-grid">' +
      cell(learned + ' / ' + n, 'слов выучено') +
      cell(stats.tests || 0, 'тестов пройдено') +
      cell(stats.perfect || 0, 'тестов без ошибок') +
      cell((stats.best ? Math.round(stats.best * 100) : 0) + '%', 'лучший результат') +
      cell(streakNow(), 'дней подряд 🔥') +
      cell(total ? Math.round(((stats.right || 0) / total) * 100) + '%' : '—', 'правильных ответов') +
      '</div>' +
      '<p class="hint">Считаются только ответы в режиме «🎯 Тест».</p>' +
      '<h2>Трудные слова</h2>' +
      (hard.length ? hard.map(itemHtml).join('') : '<p class="hint">Трудных слов нет. Молодец! 👍</p>') +
      '</main>';
  }

  // --- Тест ---
  let quiz = null;
  function poolFor(set) {
    if (set === 'new') return newWords().list;
    if (set === 'hard') return words.filter(isHard);
    return words;
  }
  function startQuiz(set) {
    const source = poolFor(set);
    if (!source.length) return go('#');
    const n = Math.min(QUIZ_SIZE, source.length);
    const pool = source.slice();
    const chosen = [];
    while (chosen.length < n) {
      // Плохо выученные и ещё не встречавшиеся слова выпадают чаще.
      const weights = pool.map((x) => Math.pow(6 - Math.min(5, x.box || 0), 2) * (neverAsked(x) ? 2 : 1));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      let i = 0;
      while (i < pool.length - 1 && r >= weights[i]) { r -= weights[i]; i++; }
      chosen.push(pool[i].id);
      pool.splice(i, 1);
    }
    quiz = {
      set, dir: stats.dir === 'fw' ? 'fw' : 'ru', mode: stats.mode === 'self' ? 'self' : 'pick',
      queue: chosen, pos: 0, first: n, right: 0, wrongIds: [], retried: {},
      revealed: false, answered: null, opts: null, spokenPos: -1, done: false,
    };
    go('#quiz');
  }
  // Варианты ответа: правильный + до 4 других слов из словаря, вперемешку.
  function makeOptions(x) {
    const text = (y) => (quiz.dir === 'fw' ? y.t : y.w);
    const seen = new Set([text(x).toLowerCase()]);
    const others = words.filter((y) => y.id !== x.id).sort(() => Math.random() - 0.5);
    const opts = [x.id];
    for (const y of others) {
      if (opts.length >= 5) break;
      const k = text(y).toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      opts.push(y.id);
    }
    return opts.sort(() => Math.random() - 0.5);
  }
  function renderQuiz() {
    if (!quiz) return go('#');
    if (quiz.pos >= quiz.queue.length) return renderResult();
    const x = byId(quiz.queue[quiz.pos]);
    if (!x) { quiz.pos++; return renderQuiz(); }
    const isRetry = quiz.pos >= quiz.first;
    const fw = quiz.dir === 'fw';
    const pickMode = quiz.mode === 'pick';
    const q = fw ? x.w : x.t;
    const a = fw ? x.t : x.w;
    const done = Math.min(quiz.pos, quiz.first);
    let body;
    if (pickMode) {
      if (!quiz.opts) quiz.opts = makeOptions(x);
      const ans = quiz.answered;
      body =
        '<div class="opts">' +
        quiz.opts.map((id) => {
          const y = byId(id);
          let cls = 'opt';
          if (ans) {
            if (id === x.id) cls += ' ok';
            else if (id === ans.id) cls += ' bad';
            else cls += ' dim';
          }
          return '<button class="' + cls + '" data-act="pick" data-id="' + id + '"' + (ans ? ' disabled' : '') + '>' + esc(fw ? y.t : y.w) + '</button>';
        }).join('') +
        '</div>' +
        (ans
          ? '<div class="pick-res ' + (ans.ok ? 'ok' : 'bad') + '">' + (ans.ok ? '✓ Правильно!' : '✗ Правильно: ' + esc(a)) +
            '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button></div>' +
            '<button class="big main" data-act="next">Дальше →</button>'
          : '');
    } else {
      body = quiz.revealed
        ? '<div class="card a">' + esc(a) +
          '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать ещё раз">🔊</button></div>' +
          '<div class="answer-btns">' +
          '<button class="big no" data-act="ans" data-ok="0">✗ Не знал</button>' +
          '<button class="big yes" data-act="ans" data-ok="1">✓ Знал</button>' +
          '</div>'
        : '<button class="big main reveal" data-act="reveal">Показать ответ</button>' +
          '<p class="hint">Сначала скажи слово вслух, потом нажми.</p>';
    }
    $app.innerHTML =
      header(pickMode ? '🎯 Тест' : '📖 Учёба', true) +
      '<main class="quiz">' +
      '<div class="progress"><div style="width:' + Math.round((done / quiz.first) * 100) + '%"></div></div>' +
      '<div class="qnum">' + (isRetry ? 'Повторяем ошибку' : 'Слово ' + (quiz.pos + 1) + ' из ' + quiz.first) +
      ' · ✓ ' + quiz.right + '</div>' +
      '<div class="ask">' + (fw ? 'Как это по-русски?' : 'Как это ' + esc(C.askHow) + '?') + '</div>' +
      '<div class="card q' + (pickMode ? ' small-card' : '') + '">' + esc(q) +
      (fw ? '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' : '') +
      '</div>' +
      body +
      '</main>';
    // Казахское (английское) слово на карточке — сразу произносим один раз.
    if (fw && quiz.spokenPos !== quiz.pos) {
      quiz.spokenPos = quiz.pos;
      speakWord(x);
    }
  }
  // Засчитать ответ. В «Учёбе» звёзды и успехи не меняются — это тренировка.
  function recordAnswer(x, ok) {
    const isRetry = quiz.pos >= quiz.first;
    if (!isRetry) {
      if (ok) quiz.right++;
      else if (!quiz.wrongIds.includes(x.id)) quiz.wrongIds.push(x.id);
      if (quiz.mode === 'pick') {
        if (ok) {
          x.box = Math.min(5, (x.box || 0) + 1);
          x.right = (x.right || 0) + 1;
          stats.right = (stats.right || 0) + 1;
        } else {
          x.box = 0;
          x.wrong = (x.wrong || 0) + 1;
          stats.wrong = (stats.wrong || 0) + 1;
        }
        x.last = Date.now();
        saveState();
      }
    }
    // Ошибку повторяем ещё раз в конце (один раз).
    if (!ok && !quiz.retried[x.id]) {
      quiz.retried[x.id] = true;
      quiz.queue.push(x.id);
    }
  }
  function nextCard() {
    clearTimeout(quiz.timer);
    quiz.pos++;
    quiz.revealed = false;
    quiz.answered = null;
    quiz.opts = null;
    stopSound();
    renderQuiz();
  }
  function answer(ok) {
    const x = byId(quiz.queue[quiz.pos]);
    if (x) recordAnswer(x, ok);
    nextCard();
  }
  async function pickAnswer(id) {
    if (quiz.answered) return;
    const x = byId(quiz.queue[quiz.pos]);
    if (!x) return;
    const ok = id === x.id;
    quiz.answered = { id, ok };
    recordAnswer(x, ok);
    renderQuiz();
    const pos = quiz.pos;
    const q = quiz;
    const goNext = () => { if (quiz === q && quiz.pos === pos && quiz.answered && location.hash === '#quiz') nextCard(); };
    if (quiz.dir === 'ru') {
      // Произносим правильное слово; если ответ верный — дальше сами, когда слово прозвучит.
      await speakWord(x);
      if (ok) {
        const a = currentAudio;
        if (a && !a.paused && !a.ended) a.addEventListener('ended', () => (quiz.timer = setTimeout(goNext, 300)), { once: true });
        else quiz.timer = setTimeout(goNext, 1500);
      }
    } else if (ok) {
      quiz.timer = setTimeout(goNext, 1000);
    }
  }
  function finishQuiz() {
    // Засчитываем тест один раз (а не при каждом показе итога).
    if (quiz.done) return;
    quiz.done = true;
    const pct = quiz.right / quiz.first;
    if (quiz.mode === 'pick') {
      stats.tests = (stats.tests || 0) + 1;
      stats.best = Math.max(stats.best || 0, pct);
      if (pct === 1) stats.perfect = (stats.perfect || 0) + 1;
      const t = today();
      if (stats.lastDay !== t) {
        stats.streak = daysAgo(stats.lastDay) === 1 ? (stats.streak || 0) + 1 : 1;
        stats.lastDay = t;
      }
      saveState();
    }
    const level = pct === 1 ? 'great' : pct >= 0.7 ? 'good' : pct >= 0.4 ? 'ok' : 'try';
    quiz.level = level;
    playUrl('praise/' + level + '_' + (Math.random() < 0.5 ? 0 : 1) + '.mp3');
    if (pct >= 0.7) confetti();
  }
  const PRAISE_TEXT = {
    great: ['🏆', 'Отлично! Всё правильно!'],
    good: ['🌟', 'Молодец!'],
    ok: ['👍', 'Хорошо! Продолжай!'],
    try: ['💪', 'Ничего, давай ещё раз!'],
  };
  function renderResult() {
    finishQuiz();
    const n = quiz.first;
    const r = quiz.right;
    const pct = r / n;
    const starN = pct === 1 ? 3 : pct >= 0.7 ? 2 : 1;
    const [face, word] = PRAISE_TEXT[quiz.level];
    const wrong = quiz.wrongIds.map(byId).filter(Boolean);
    const streak = streakNow();
    $app.innerHTML =
      header('Итог', true) +
      '<main class="result">' +
      '<div class="face">' + face + '</div>' +
      '<div class="res-stars">' + '<span>★</span>'.repeat(starN) + '<span class="dim">★</span>'.repeat(3 - starN) + '</div>' +
      '<div class="score">' + word + '</div>' +
      '<div class="score-num">Знал ' + r + ' из ' + wordsCountText(n) + '</div>' +
      (quiz.mode === 'self'
        ? '<p class="hint">Это была учёба (тренировка) — в «Успехи» не идёт. Для оценки выбери «🎯 Тест».</p>'
        : streak > 1 ? '<div class="streak">🔥 ' + plural(streak, 'день', 'дня', 'дней') + ' подряд!</div>' : '') +
      (wrong.length
        ? '<h2>Надо повторить:</h2><div class="wrong">' + wrong.map(itemHtml).join('') + '</div>'
        : '') +
      '<button class="big main" data-act="quiz" data-set="' + quiz.set + '">▶ Ещё раз</button>' +
      '<button class="big light" data-act="home">На главную</button>' +
      '</main>';
  }
  function confetti() {
    const colors = ['#fec50c', '#e8474c', '#2fb36a', '#0a8fa8', '#2b4aa8', '#ff8bd0'];
    const box = document.createElement('div');
    box.className = 'confetti';
    for (let i = 0; i < 70; i++) {
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 0.8 + 's';
      p.style.animationDuration = 2 + Math.random() * 1.5 + 's';
      p.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4500);
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  function render() {
    stopSound();
    const h = location.hash.replace(/^#/, '');
    if (h === 'list') renderList();
    else if (h === 'stats') renderStats();
    else if (h === 'quiz') renderQuiz();
    else renderHome();
    window.scrollTo(0, 0);
  }

  function childClick(b) {
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case 'back': history.length > 1 ? history.back() : go('#'); break;
      case 'home': go('#'); break;
      case 'list': go('#list'); break;
      case 'stats': go('#stats'); break;
      case 'tab': listTab = b.dataset.tab; listFilter = ''; renderList(); break;
      case 'dir': stats.dir = b.dataset.dir; saveState(); renderHome(); break;
      case 'mode': stats.mode = b.dataset.mode; saveState(); renderHome(); break;
      case 'pick': pickAnswer(id); break;
      case 'next': nextCard(); break;
      case 'refresh': toast('Проверяю…'); syncWords(); break;
      case 'say': { const x = byId(id); if (x) speakWord(x); break; }
      case 'quiz': startQuiz(b.dataset.set); break;
      case 'reveal': {
        quiz.revealed = true;
        renderQuiz();
        const x = byId(quiz.queue[quiz.pos]);
        if (x && quiz.dir === 'ru') speakWord(x);
        break;
      }
      case 'ans': answer(b.dataset.ok === '1'); break;
    }
  }

  function startChild() {
    loadState();
    window.addEventListener('hashchange', render);
    $app.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) childClick(b);
    });
    render();
    syncWords();
    // Вернулись в приложение — проверить, не добавили ли слов.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncWords();
    });
    if ('serviceWorker' in navigator && !isLocal) {
      navigator.serviceWorker.register('../sw.js').catch(() => {});
    }
  }

  // =====================================================================
  //  РЕЖИМ ВЗРОСЛОГО (компьютер): ввод слов и отправка на телефон
  // =====================================================================
  const ed = { words: [], editingId: null, filter: '', status: null, sending: false };

  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    return r.json();
  }
  async function edRefreshStatus() {
    try {
      ed.status = (await api('/api/status'))[C.lang];
    } catch (e) {
      ed.status = null;
    }
    renderEdStatus();
  }
  async function edPersist() {
    try {
      const r = await api('/api/save', { lang: C.lang, words: ed.words });
      if (!r.ok) throw new Error(r.msg);
    } catch (e) {
      toast('Не сохранилось! Окно программы «Ввод слов» закрыто? ' + (e.message || ''));
      return false;
    }
    await edRefreshStatus();
    return true;
  }
  async function edLoadWords() {
    try {
      ed.words = (await fetchServerWords()).map((y) => Object.assign({ id: y.id, w: y.w, t: y.t }, y.added ? { added: y.added } : {}, y.audio ? { audio: y.audio } : {}));
    } catch (e) {
      ed.words = [];
    }
  }

  function renderEditor() {
    const letters = (C.extraLetters || '').split('').filter(Boolean);
    $app.innerHTML =
      header(C.title + ' — ввод слов', false) +
      '<main class="editor">' +
      '<div class="ed-form">' +
      '<div class="ed-fields">' +
      '<label>' + esc(C.wordLabel) + '<input id="f-w" autocomplete="off" spellcheck="false" lang="' + esc(C.lang) + '"></label>' +
      '<label>Перевод на русский<input id="f-t" autocomplete="off" lang="ru"></label>' +
      '</div>' +
      (letters.length
        ? '<div class="letters">' + letters.map((l) => '<button type="button" data-letter="' + l + '" tabindex="-1">' + l + '</button>').join('') + '</div>'
        : '') +
      '<div id="ed-form-btns"></div>' +
      '<p class="hint">Enter — к переводу, ещё раз Enter — добавить. Каждое слово сразу сохраняется на компьютере.</p>' +
      '</div>' +
      '<div id="ed-status"></div>' +
      '<div class="row-tools">' +
      searchBoxHtml(ed.filter) +
      '<button class="small light" data-act="ed-child">👀 Как у ребёнка</button>' +
      '</div>' +
      '<div class="count" id="ed-count"></div>' +
      '<div id="list-items"></div>' +
      '</main>';
    renderEdFormBtns();
    renderEdStatus();
    renderEdList();
    bindSearch((v) => { ed.filter = v; renderEdList(); });
    document.getElementById('f-w').focus();
  }
  function renderEdFormBtns() {
    document.getElementById('ed-form-btns').innerHTML = ed.editingId
      ? '<button class="small main" data-act="ed-save">✔ Сохранить изменение</button><button class="small light" data-act="ed-cancel">Отмена</button>'
      : '<button class="small main" data-act="ed-save">＋ Добавить слово</button>';
  }
  function renderEdStatus() {
    const el = document.getElementById('ed-status');
    if (!el) return;
    const s = ed.status;
    let html;
    if (ed.sending) {
      html = '<div class="ed-st warn"><span>⏳ Озвучиваю новые слова и отправляю на телефон… Подождите.</span></div>';
    } else if (!s) {
      html = '<div class="ed-st warn">Нет связи с программой «Ввод слов». Запустите её значком на рабочем столе.</div>';
    } else if (!s.remote) {
      html = '<div class="ed-st warn">Слова сохраняются на компьютере. GitHub ещё не подключён — на телефон отправить пока нельзя.</div>';
    } else if (s.dirty) {
      html = '<div class="ed-st warn"><span>Есть изменения, которые ещё не на телефоне.</span>' +
        '<button class="small main" data-act="ed-send">📤 Отправить на телефон</button></div>';
    } else {
      html = '<div class="ed-st ok">✓ Все слова отправлены и озвучены. На телефоне появятся через 1–2 минуты, когда словарик открыт с интернетом.</div>';
    }
    el.innerHTML = html;
  }
  function fmtDate(s) {
    if (!s) return '';
    const [y, m, d] = s.split('-');
    return d + '.' + m;
  }
  function renderEdList() {
    const f = fold(ed.filter);
    const items = ed.words.filter((x) => matches(x, f)).slice().reverse();
    document.getElementById('ed-count').textContent = !ed.words.length ? '' : f ? 'Найдено: ' + items.length + ' из ' + ed.words.length : 'В словаре ' + wordsCountText(ed.words.length) + ' (новые сверху)';
    const box = document.getElementById('list-items');
    if (!items.length) {
      box.innerHTML = '<p class="hint">' + (ed.words.length ? 'Такого слова нет.' : 'Слов пока нет. Введите первое слово сверху.') + '</p>';
      return;
    }
    box.innerHTML = items
      .map(
        (x) =>
          '<div class="item' + (x.id === ed.editingId ? ' editing' : '') + '">' +
          '<button class="icon" data-act="ed-say" data-id="' + x.id + '" title="' + (x.audio ? 'Послушать' : 'Ещё не озвучено — озвучится при отправке') + '">' + (x.audio ? '🔊' : '🔈') + '</button>' +
          '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span></div>' +
          '<span class="date">' + fmtDate(x.added) + '</span>' +
          '<button class="icon" data-act="ed-edit" data-id="' + x.id + '" title="Исправить">✏️</button>' +
          '<button class="icon" data-act="ed-del" data-id="' + x.id + '" title="Удалить">🗑</button>' +
          '</div>'
      )
      .join('');
  }
  function edClearForm() {
    ed.editingId = null;
    document.getElementById('f-w').value = '';
    document.getElementById('f-t').value = '';
    renderEdFormBtns();
    renderEdList();
    document.getElementById('f-w').focus();
  }
  async function edSave() {
    const w = document.getElementById('f-w').value.trim().replace(/\s+/g, ' ');
    const t = document.getElementById('f-t').value.trim().replace(/\s+/g, ' ');
    if (!w || !t) {
      toast('Заполните оба поля: слово и перевод.');
      document.getElementById(w ? 'f-t' : 'f-w').focus();
      return;
    }
    const dup = ed.words.find((x) => x.id !== ed.editingId && x.w.toLowerCase() === w.toLowerCase() && x.t.toLowerCase() === t.toLowerCase());
    if (dup) {
      toast('Такое слово уже есть.');
      return;
    }
    const before = JSON.stringify(ed.words);
    if (ed.editingId) {
      const x = ed.words.find((y) => y.id === ed.editingId);
      if (x) {
        if (x.w !== w) delete x.audio; // слово поменялось — озвучим заново
        x.w = w;
        x.t = t;
      }
    } else {
      ed.words.push({ id: newId(), w, t, added: today() });
    }
    if (await edPersist()) {
      toast(ed.editingId ? 'Исправлено' : 'Добавлено: ' + w + ' — ' + t);
      edClearForm();
    } else {
      ed.words = JSON.parse(before);
    }
  }
  async function edDelete(id) {
    const x = ed.words.find((y) => y.id === id);
    if (!x || !confirm('Удалить слово «' + x.w + ' — ' + x.t + '»?')) return;
    const before = ed.words;
    ed.words = ed.words.filter((y) => y.id !== id);
    if (await edPersist()) {
      if (ed.editingId === id) edClearForm();
      else renderEdList();
    } else {
      ed.words = before;
    }
  }
  function edEdit(id) {
    const x = ed.words.find((y) => y.id === id);
    if (!x) return;
    ed.editingId = id;
    document.getElementById('f-w').value = x.w;
    document.getElementById('f-t').value = x.t;
    renderEdFormBtns();
    renderEdList();
    window.scrollTo(0, 0);
    document.getElementById('f-w').focus();
  }
  async function edSend() {
    ed.sending = true;
    renderEdStatus();
    let r;
    try {
      r = await api('/api/send', { lang: C.lang });
    } catch (e) {
      r = { ok: false, msg: 'нет связи с программой «Ввод слов»' };
    }
    ed.sending = false;
    if (r.ok) toast('Отправлено на телефон ✓');
    else alert('Не получилось отправить:\n\n' + (r.msg || ''));
    await edLoadWords(); // теперь у слов есть звук
    renderEdList();
    edRefreshStatus();
  }

  async function startEditor() {
    document.body.classList.add('is-editor');
    $app.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      switch (b.dataset.act) {
        case 'ed-save': edSave(); break;
        case 'ed-cancel': edClearForm(); break;
        case 'ed-edit': edEdit(id); break;
        case 'ed-del': edDelete(id); break;
        case 'ed-say': {
          const x = ed.words.find((y) => y.id === id);
          if (x && x.audio) playUrl(x.audio);
          else toast('Слово озвучится при отправке на телефон.');
          break;
        }
        case 'ed-send': if (!ed.sending) edSend(); break;
        case 'ed-child': window.open('./?view=child', 'child-' + C.lang, 'width=420,height=840'); break;
      }
    });
    $app.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.id === 'f-w') { e.preventDefault(); document.getElementById('f-t').focus(); }
      else if (e.key === 'Enter' && e.target.id === 'f-t') { e.preventDefault(); edSave(); }
      else if (e.key === 'Escape' && ed.editingId) edClearForm();
    });
    await edLoadWords();
    renderEditor();
    edRefreshStatus();
  }

  // Кнопки особых букв: вставляют букву в поле слова, не уводя курсор.
  $app.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-letter]')) e.preventDefault();
  });
  $app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-letter]');
    if (!b) return;
    const inp = document.getElementById('f-w');
    const s = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
    const en = inp.selectionEnd != null ? inp.selectionEnd : s;
    inp.value = inp.value.slice(0, s) + b.dataset.letter + inp.value.slice(en);
    inp.focus();
    inp.setSelectionRange(s + 1, s + 1);
  });

  if (EDITOR) startEditor();
  else startChild();
})();
