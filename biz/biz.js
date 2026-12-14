// Business English: словарь терминов для взрослого ученика.
// Слова вводятся в браузере на ноутбуке и хранятся в закрытом хранилище на GitHub
// (slovar-biz-data). Телефон берёт их оттуда при каждом открытии. Доступ — по ключу,
// который приходит в ссылке (#k=…) и запоминается в браузере; на сервер сайта ключ
// не уходит (часть адреса после # браузер никуда не отправляет).
// Успехи (звёздочки, тесты) хранятся в каждом устройстве свои.
(function () {
  'use strict';

  const OWNER = 'berezka74gold-ui';
  const REPO = 'slovar-biz-data';
  const FILE = 'words.json';
  const API = 'https://api.github.com/repos/' + OWNER + '/' + REPO;
  const KEY_STORE = 'slovar_biz_key';
  const DATA_STORE = 'slovar_biz';
  const SITE = location.origin + location.pathname.replace(/index\.html$/, '');

  const $app = document.getElementById('app');
  const QUIZ_SIZE = 10;
  const NEW_DAYS = 7;
  const NEW_FALLBACK = 10;
  const LEARNED_BOX = 3;

  // ---------- Мелочи ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fold(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }
  function matches(x, q) {
    return !q || fold(x.w).includes(q) || fold(x.t).includes(q) || fold(x.n).includes(q);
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
  const today = () => dayStr(new Date());
  function daysAgo(s) {
    if (!s) return Infinity;
    const [y, m, d] = s.split('-').map(Number);
    const t = new Date();
    return Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(y, m - 1, d)) / 86400000);
  }
  function fmtDate(s) {
    if (!s) return '';
    const [, m, d] = s.split('-');
    return d + '.' + m;
  }
  function header(title, back, extra) {
    return '<header>' +
      (back ? '<button class="back" data-act="back" aria-label="Назад">←</button>' : '') +
      '<h1>' + esc(title) + '</h1>' + (extra || '') + '</header>';
  }
  const isWide = () => window.matchMedia('(min-width: 900px)').matches;

  // ---------- Голос (английский голос есть в самом телефоне/ноутбуке) ----------
  const hasTTS = 'speechSynthesis' in window;
  let voice = null;
  function pickVoice() {
    if (!hasTTS) return;
    const vs = speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
    const score = (v) =>
      (/en[-_]us/i.test(v.lang) ? 4 : /en[-_]gb/i.test(v.lang) ? 3 : 0) +
      (/natural|online|google/i.test(v.name) ? 5 : 0);
    vs.sort((a, b) => score(b) - score(a));
    voice = vs[0] || null;
  }
  if (hasTTS) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }
  function stopSound() {
    if (hasTTS) speechSynthesis.cancel();
  }
  // Возвращает обещание: закончилось произношение (или не получилось).
  function speak(text) {
    return new Promise((resolve) => {
      if (!hasTTS || !text) return resolve(false);
      pickVoice();
      stopSound();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : 'en-US';
      u.rate = 0.9;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      speechSynthesis.speak(u);
    });
  }
  const speakWord = (x) => speak(x.w);

  // ---------- Данные ----------
  let token = localStorage.getItem(KEY_STORE) || '';
  let words = [];
  let stats = {};
  let sha = null;   // версия файла на GitHub
  let dirty = false; // есть правки, ещё не ушедшие на GitHub
  let rev = 0;       // номер правки (чтобы не потерять правку, сделанную во время отправки)

  function loadState() {
    let d = {};
    try {
      d = JSON.parse(localStorage.getItem(DATA_STORE) || '{}') || {};
    } catch (e) { /* пусто */ }
    words = Array.isArray(d.words) ? d.words : [];
    stats = Object.assign({ dir: 'ru', mode: 'pick', tests: 0, best: 0, perfect: 0, right: 0, wrong: 0, streak: 0, lastDay: '' }, d.stats || {});
    sha = d.sha || null;
    dirty = !!d.dirty;
  }
  function saveState() {
    localStorage.setItem(DATA_STORE, JSON.stringify({ words, stats, sha, dirty }));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }
  const byId = (id) => words.find((x) => x.id === id);
  const isLearned = (x) => (x.box || 0) >= LEARNED_BOX;
  const isHard = (x) => (x.wrong || 0) > 0 && !isLearned(x);
  const neverAsked = (x) => !(x.right || x.wrong);
  function newWords() {
    const week = words.filter((x) => daysAgo(x.added) <= NEW_DAYS);
    if (week.length) return { list: week, label: 'за неделю: ' + wordsCountText(week.length) };
    const last = words.slice(-NEW_FALLBACK);
    return { list: last, label: 'последние ' + wordsCountText(last.length) };
  }
  function streakNow() {
    return daysAgo(stats.lastDay) <= 1 ? stats.streak || 0 : 0;
  }

  // ---------- GitHub ----------
  function b64encode(s) {
    const b = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(s) {
    const bin = atob(String(s || '').replace(/\s/g, ''));
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(b);
  }
  function gh(path, opt, key) {
    opt = opt || {};
    const headers = { Authorization: 'Bearer ' + (key || token), Accept: 'application/vnd.github+json' };
    if (opt.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opt.method || 'GET', cache: 'no-store', headers, body: opt.body ? JSON.stringify(opt.body) : undefined });
  }
  function serialize() {
    const lines = words.map((x) => JSON.stringify(Object.assign({ id: x.id, w: x.w, t: x.t }, x.n ? { n: x.n } : {}, x.added ? { added: x.added } : {})));
    return '{"words": [\n' + lines.map((l) => '  ' + l).join(',\n') + '\n]}\n';
  }

  // Состояние связи: ok, loading, saving, offline, badkey, noaccess, error
  let net = token ? 'loading' : 'nokey';
  function setNet(s) {
    net = s;
    renderNet();
  }
  function errState(status) {
    if (status === 401) return 'badkey';
    if (status === 403 || status === 404) return 'noaccess';
    return 'error';
  }

  // Взять слова с GitHub; успехи остаются свои.
  async function pull() {
    if (!token) return;
    if (dirty) return push();
    setNet('loading');
    let r;
    try {
      r = await gh('/contents/' + FILE);
    } catch (e) {
      return setNet('offline');
    }
    let remote;
    if (r.status === 404) {
      // Файла ещё нет — значит, слов пока не вводили (если хранилище доступно).
      let rr;
      try { rr = await gh(''); } catch (e) { return setNet('offline'); }
      if (!rr.ok) return setNet(errState(rr.status));
      sha = null;
      remote = [];
    } else if (!r.ok) {
      return setNet(errState(r.status));
    } else {
      const d = await r.json();
      sha = d.sha;
      try {
        const j = JSON.parse(b64decode(d.content));
        remote = (j && Array.isArray(j.words) ? j.words : []).filter((y) => y && y.id && y.w && y.t);
      } catch (e) {
        return setNet('error');
      }
    }
    if (dirty) return push(); // пока скачивали, успели что-то поправить
    applyRemote(remote);
    setNet('ok');
  }
  function applyRemote(remote) {
    const old = {};
    words.forEach((x) => (old[x.id] = x));
    const next = remote.map((y) => {
      const o = old[y.id] || {};
      return {
        id: y.id, w: y.w, t: y.t, n: y.n || '', added: y.added || '',
        box: o.box || 0, right: o.right || 0, wrong: o.wrong || 0, last: o.last || 0,
      };
    });
    const same = JSON.stringify(next) === JSON.stringify(words);
    const hadWords = words.length > 0;
    const added = next.filter((x) => !old[x.id]).length;
    words = next;
    saveState();
    if (same) return;
    if (added && hadWords) toast('Новых слов: ' + added);
    const h = route();
    if (h === '' || h === 'list' || h === 'stats') render();
    else if (h === 'edit') renderEdList();
  }

  let pushTimer = null;
  let pushing = false;
  let pushAgain = false;
  function changed() {
    dirty = true;
    rev++;
    saveState();
    renderNet();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 700);
  }
  async function push() {
    if (!token || !dirty) return;
    if (pushing) { pushAgain = true; return; }
    pushing = true;
    setNet('saving');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const myRev = rev;
        const body = { message: 'Слова: ' + words.length, content: b64encode(serialize()) };
        if (sha) body.sha = sha;
        let r;
        try {
          r = await gh('/contents/' + FILE, { method: 'PUT', body });
        } catch (e) {
          return setNet('offline');
        }
        if (r.ok) {
          const d = await r.json();
          sha = d.content && d.content.sha;
          if (rev === myRev) dirty = false;
          else pushAgain = true;
          saveState();
          return setNet('ok');
        }
        if (r.status === 409 || r.status === 422) {
          // Версия файла устарела — узнаём новую и пробуем ещё раз.
          try {
            const g = await gh('/contents/' + FILE);
            sha = g.ok ? (await g.json()).sha : null;
          } catch (e) {
            return setNet('offline');
          }
          continue;
        }
        return setNet(errState(r.status));
      }
      setNet('error');
    } finally {
      pushing = false;
      if (pushAgain) { pushAgain = false; push(); }
    }
  }
  function sync() {
    if (dirty) push();
    else pull();
  }

  // Проверить ключ: есть ли доступ к хранилищу.
  async function checkKey(k) {
    try {
      const r = await gh('', {}, k);
      if (r.ok) return 'ok';
      return errState(r.status);
    } catch (e) {
      return 'offline';
    }
  }
  function keyFromText(s) {
    s = String(s || '').trim();
    const m = s.match(/[#&?]k=([^&\s]+)/);
    if (m) return decodeURIComponent(m[1]);
    if (/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(s)) return s;
    return '';
  }
  const deviceLink = () => SITE + '#k=' + encodeURIComponent(token);

  // ---------- Строка связи ----------
  function netHtml(where) {
    const ed = where === 'edit';
    let cls = 'muted', text = '', btn = '';
    if (net === 'badkey' || net === 'noaccess') {
      cls = 'warn';
      text = net === 'badkey' ? 'Ключ доступа не подходит или отключён. Нужна новая ссылка.' : 'Нет доступа к хранилищу слов. Нужна новая ссылка.';
      btn = '<button class="small light" data-act="forget">Ввести новую ссылку</button>';
    } else if (net === 'offline') {
      cls = 'warn';
      text = dirty ? 'Нет интернета. Правки сохранены на этом устройстве и отправятся, когда появится интернет.' : 'Нет интернета — учим слова, которые уже есть.';
      btn = '<button class="small light" data-act="sync">🔄 Повторить</button>';
    } else if (net === 'error') {
      cls = 'warn';
      text = 'Не получилось связаться с хранилищем.';
      btn = '<button class="small light" data-act="sync">🔄 Повторить</button>';
    } else if (net === 'saving' || (ed && dirty)) {
      text = '⏳ Сохраняю…';
    } else if (net === 'loading') {
      text = ed ? '⏳ Загружаю слова…' : '';
    } else if (ed) {
      cls = 'ok';
      text = '✓ Всё сохранено. На телефоне слова появятся, когда откроете там словарь.';
    }
    if (!text) return '';
    return '<div class="ed-st ' + cls + '"><span>' + text + '</span>' + btn + '</div>';
  }
  function renderNet() {
    const el = document.getElementById('net');
    if (el) el.innerHTML = netHtml(route());
  }

  // =====================================================================
  //  Экраны
  // =====================================================================
  function route() {
    return location.hash.replace(/^#/, '');
  }
  function go(hash) {
    if (location.hash === hash || (hash === '#' && !location.hash)) render();
    else location.hash = hash;
  }
  function render() {
    stopSound();
    document.body.classList.toggle('is-editor', route() === 'edit');
    if (!token) return renderConnect();
    const h = route();
    if (h === 'list') renderList();
    else if (h === 'stats') renderStats();
    else if (h === 'quiz') renderQuiz();
    else if (h === 'edit') renderEditor();
    else if (h === 'phone') renderPhone();
    else renderHome();
    window.scrollTo(0, 0);
  }

  // --- Подключение (нет ключа) ---
  let connectMsg = '';
  function renderConnect() {
    $app.innerHTML =
      header('Business English', false) +
      '<main class="connect">' +
      '<div class="face">🔑</div>' +
      '<p>Чтобы открыть свой словарь, откройте ссылку, которую вам прислали.</p>' +
      '<p class="hint">Или скопируйте эту ссылку и вставьте сюда:</p>' +
      '<input id="key-in" type="text" autocomplete="off" spellcheck="false" placeholder="Ссылка или ключ">' +
      '<button class="big main" data-act="connect">Подключить</button>' +
      (connectMsg ? '<div class="ed-st warn">' + esc(connectMsg) + '</div>' : '') +
      '</main>';
  }
  async function connect(k) {
    if (!k) {
      connectMsg = 'Это не похоже на ссылку словаря. Скопируйте ссылку целиком.';
      return renderConnect();
    }
    toast('Проверяю…');
    const res = await checkKey(k);
    if (res !== 'ok') {
      connectMsg = res === 'offline' ? 'Нет интернета. Подключитесь к интернету и попробуйте ещё раз.' : 'Ссылка не подходит или устарела. Попросите новую.';
      if (token) { toast(connectMsg); connectMsg = ''; return render(); }
      return renderConnect();
    }
    connectMsg = '';
    if (k !== token) {
      // Новый словарь на этом устройстве — старые слова (если были) не смешиваем.
      localStorage.removeItem(DATA_STORE);
      loadState();
    }
    token = k;
    localStorage.setItem(KEY_STORE, token);
    toast('Словарь подключён ✓');
    go(isWide() ? '#edit' : '#');
    pull();
  }

  // --- Главная ---
  function renderHome() {
    const n = words.length;
    const dirRu = stats.dir !== 'fw';
    const isPick = stats.mode !== 'self';
    let body;
    if (!n) {
      body =
        '<div class="count">Словарь пока пустой</div>' +
        '<p class="hint">Слова добавляются на ноутбуке: кнопка «✏️ Ввод слов». На телефоне они появятся сами.</p>' +
        '<button class="big light" data-act="sync">🔄 Проверить новые слова</button>';
    } else {
      const nw = newWords();
      const fresh = nw.list.filter(neverAsked).length;
      const hard = words.filter(isHard).length;
      const learned = words.filter(isLearned).length;
      const streak = streakNow();
      body =
        '<div class="dir-switch">' +
        '<button data-act="dir" data-dir="ru" class="' + (dirRu ? 'on' : '') + '">русский → англ</button>' +
        '<button data-act="dir" data-dir="fw" class="' + (dirRu ? '' : 'on') + '">англ → русский</button>' +
        '</div>' +
        '<div class="dir-switch mode-switch">' +
        '<button data-act="mode" data-mode="pick" class="' + (isPick ? 'on' : '') + '">🎯 Тест</button>' +
        '<button data-act="mode" data-mode="self" class="' + (isPick ? '' : 'on') + '">📖 Учёба</button>' +
        '</div>' +
        '<p class="mode-hint">' + (isPick
          ? 'Выберите правильный ответ из пяти. Идёт в «Успехи».'
          : 'Вспомните сами и проверьте себя. Тренировка — в «Успехи» не идёт.') + '</p>' +
        '<button class="big main" data-act="quiz" data-set="new">🆕 Новые слова<small>' + esc(nw.label) + '</small>' +
        (fresh ? '<span class="badge">Новые! ' + fresh + '</span>' : '') + '</button>' +
        '<button class="big second" data-act="quiz" data-set="all">📚 Все слова<small>' + Math.min(QUIZ_SIZE, n) + ' из ' + wordsCountText(n) + '</small></button>' +
        (hard ? '<button class="big hard" data-act="quiz" data-set="hard">🔥 Трудные слова<small>' + wordsCountText(hard) + '</small></button>' : '') +
        '<div class="progress-box">' +
        '<div class="pb-title">Выучено ' + learned + ' из ' + wordsCountText(n) + '</div>' +
        '<div class="progress"><div style="width:' + Math.round((learned / n) * 100) + '%"></div></div>' +
        (streak ? '<div class="streak">🔥 ' + plural(streak, 'день', 'дня', 'дней') + ' подряд</div>' : '') +
        '</div>' +
        '<div class="two">' +
        '<button class="big light" data-act="list">📖 Слова</button>' +
        '<button class="big light" data-act="stats">🏆 Успехи</button>' +
        '</div>';
    }
    body += '<button class="big light" data-act="edit">✏️ Ввод слов</button>';
    if (hasTTS && !voice && speechSynthesis.getVoices().length) {
      body += '<div class="voice warn">На этом устройстве нет английского голоса — слова не будут озвучиваться.</div>';
    }
    $app.innerHTML = header('Business English', false) + '<main class="home"><div id="net">' + netHtml('') + '</div>' + body + '</main>';
  }

  // --- Список слов ---
  let listTab = 'new';
  let listFilter = '';
  const TABS = [['new', 'Новые'], ['all', 'Все'], ['learned', 'Выученные'], ['hard', 'Трудные']];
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
      const found = words.filter((x) => matches(x, q)).slice().reverse();
      box.innerHTML = found.length
        ? '<p class="found">Найдено: ' + found.length + '</p>' + found.map(itemHtml).join('')
        : '<p class="hint">Такого слова нет.</p>';
      return;
    }
    const items = tabWords(listTab).slice().reverse();
    if (!items.length) {
      const empty = { new: 'Новых слов нет.', learned: 'Пока нет выученных слов. Слово выучено, если в тесте угадали его 3 раза подряд.', hard: 'Трудных слов нет 👍', all: 'Пока нет ни одного слова.' };
      box.innerHTML = '<p class="hint">' + empty[listTab] + '</p>';
      return;
    }
    box.innerHTML = items.map(itemHtml).join('');
  }
  function itemHtml(x) {
    return '<div class="item">' +
      '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' +
      '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span>' +
      (x.n ? '<small class="note">' + esc(x.n) + '</small>' : '') + stars(x.box) + '</div>' +
      '</div>';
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
      '<p class="hint">Считаются только ответы в режиме «🎯 Тест». Успехи хранятся на этом устройстве.</p>' +
      '<h2>Трудные слова</h2>' +
      (hard.length ? hard.map(itemHtml).join('') : '<p class="hint">Трудных слов нет 👍</p>') +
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
  const noteHtml = (x) => (x.n ? '<div class="q-note">' + esc(x.n) + '</div>' : '');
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
            noteHtml(x) +
            '<button class="big main" data-act="next">Дальше →</button>'
          : '');
    } else {
      body = quiz.revealed
        ? '<div class="card a' + (a.split(' ').some((p) => p.length > 11) || a.length > 22 ? ' long' : '') + '">' + esc(a) +
          '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать ещё раз">🔊</button></div>' +
          noteHtml(x) +
          '<div class="answer-btns">' +
          '<button class="big no" data-act="ans" data-ok="0">✗ Не знала</button>' +
          '<button class="big yes" data-act="ans" data-ok="1">✓ Знала</button>' +
          '</div>'
        : '<button class="big main reveal" data-act="reveal">Показать ответ</button>' +
          '<p class="hint">Сначала вспомните, потом нажмите.</p>';
    }
    $app.innerHTML =
      header(pickMode ? '🎯 Тест' : '📖 Учёба', true) +
      '<main class="quiz">' +
      '<div class="progress"><div style="width:' + Math.round((done / quiz.first) * 100) + '%"></div></div>' +
      '<div class="qnum">' + (isRetry ? 'Повторяем ошибку' : 'Слово ' + (quiz.pos + 1) + ' из ' + quiz.first) + ' · ✓ ' + quiz.right + '</div>' +
      '<div class="ask">' + (fw ? 'Перевод на русский?' : 'Как это по-английски?') + '</div>' +
      '<div class="card q' + (pickMode ? ' small-card' : '') + (q.split(' ').some((p) => p.length > 11) || q.length > 22 ? ' long' : '') + '">' + esc(q) +
      (fw ? '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' : '') +
      '</div>' +
      body +
      '</main>';
    if (fw && quiz.spokenPos !== quiz.pos) {
      quiz.spokenPos = quiz.pos;
      speakWord(x);
    }
  }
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
    // У слова с пояснением даём время прочитать: дальше — кнопкой.
    const auto = ok && !x.n;
    if (quiz.dir === 'ru') {
      const t0 = Date.now();
      await speakWord(x);
      if (auto) quiz.timer = setTimeout(goNext, Math.max(300, 1200 - (Date.now() - t0)));
    } else if (auto) {
      quiz.timer = setTimeout(goNext, 1000);
    }
  }
  function finishQuiz() {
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
  }
  function renderResult() {
    finishQuiz();
    const n = quiz.first;
    const r = quiz.right;
    const pct = r / n;
    const [face, word] = pct === 1 ? ['🏆', 'Отлично, всё верно!'] : pct >= 0.7 ? ['👍', 'Хороший результат'] : pct >= 0.4 ? ['📈', 'Неплохо, есть что повторить'] : ['💪', 'Стоит повторить ещё раз'];
    const wrong = quiz.wrongIds.map(byId).filter(Boolean);
    $app.innerHTML =
      header('Итог', true) +
      '<main class="result">' +
      '<div class="face">' + face + '</div>' +
      '<div class="score">' + word + '</div>' +
      '<div class="score-num">Верно ' + r + ' из ' + n + ' (' + Math.round(pct * 100) + '%)</div>' +
      (quiz.mode === 'self' ? '<p class="hint">Это была учёба (тренировка) — в «Успехи» не идёт.</p>' : '') +
      (wrong.length ? '<h2>Повторить:</h2><div class="wrong">' + wrong.map(itemHtml).join('') + '</div>' : '') +
      '<button class="big main" data-act="quiz" data-set="' + quiz.set + '">▶ Ещё раз</button>' +
      '<button class="big light" data-act="home">На главную</button>' +
      '</main>';
  }

  // =====================================================================
  //  Ввод слов
  // =====================================================================
  const ed = { editingId: null, filter: '' };
  function renderEditor() {
    $app.innerHTML =
      header('Ввод слов', true, '<button class="hdr-btn" data-act="phone">📱 Подключить телефон</button>') +
      '<main class="editor">' +
      '<div class="ed-form">' +
      '<div class="ed-fields">' +
      '<label>English<input id="f-w" autocomplete="off" spellcheck="true" lang="en"></label>' +
      '<label>Перевод<input id="f-t" autocomplete="off" lang="ru"></label>' +
      '</div>' +
      '<label class="note-label">Пояснение <span>(не обязательно)</span><input id="f-n" autocomplete="off" lang="ru" placeholder="Например: деньги, которые нам должны покупатели"></label>' +
      '<div id="ed-form-btns"></div>' +
      '<p class="hint">Enter — к следующему полю, в последнем Enter — сохранить. Слова сразу сохраняются и уходят на телефон.</p>' +
      '</div>' +
      '<div id="net">' + netHtml('edit') + '</div>' +
      searchBoxHtml(ed.filter) +
      '<div class="count" id="ed-count"></div>' +
      '<div id="list-items"></div>' +
      '</main>';
    renderEdFormBtns();
    renderEdList();
    bindSearch((v) => { ed.filter = v; renderEdList(); });
    if (isWide()) document.getElementById('f-w').focus();
  }
  function renderEdFormBtns() {
    const el = document.getElementById('ed-form-btns');
    if (!el) return;
    el.innerHTML = ed.editingId
      ? '<button class="small main" data-act="ed-save">✔ Сохранить изменение</button><button class="small light" data-act="ed-cancel">Отмена</button>'
      : '<button class="small main" data-act="ed-save">＋ Добавить слово</button>';
  }
  function renderEdList() {
    const box = document.getElementById('list-items');
    if (!box || route() !== 'edit') return;
    const f = fold(ed.filter);
    const items = words.filter((x) => matches(x, f)).slice().reverse();
    document.getElementById('ed-count').textContent = !words.length ? '' : f ? 'Найдено: ' + items.length + ' из ' + words.length : 'В словаре ' + wordsCountText(words.length) + ' (новые сверху)';
    if (!items.length) {
      box.innerHTML = '<p class="hint">' + (words.length ? 'Такого слова нет.' : 'Слов пока нет. Введите первое слово сверху.') + '</p>';
      return;
    }
    box.innerHTML = items.map((x) =>
      '<div class="item' + (x.id === ed.editingId ? ' editing' : '') + '">' +
      '<button class="icon" data-act="say" data-id="' + x.id + '" title="Послушать">🔊</button>' +
      '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span>' + (x.n ? '<small class="note">' + esc(x.n) + '</small>' : '') + '</div>' +
      '<span class="date">' + fmtDate(x.added) + '</span>' +
      '<button class="icon" data-act="ed-edit" data-id="' + x.id + '" title="Исправить">✏️</button>' +
      '<button class="icon" data-act="ed-del" data-id="' + x.id + '" title="Удалить">🗑</button>' +
      '</div>').join('');
  }
  const val = (id) => document.getElementById(id).value.trim().replace(/\s+/g, ' ');
  function edClearForm() {
    ed.editingId = null;
    ['f-w', 'f-t', 'f-n'].forEach((id) => (document.getElementById(id).value = ''));
    renderEdFormBtns();
    renderEdList();
    document.getElementById('f-w').focus();
  }
  function edSave() {
    const w = val('f-w'), t = val('f-t'), n = val('f-n');
    if (!w || !t) {
      toast('Заполните слово и перевод.');
      document.getElementById(w ? 'f-t' : 'f-w').focus();
      return;
    }
    const dup = words.find((x) => x.id !== ed.editingId && x.w.toLowerCase() === w.toLowerCase() && x.t.toLowerCase() === t.toLowerCase());
    if (dup) {
      toast('Такое слово уже есть.');
      return;
    }
    const wasEdit = !!ed.editingId;
    if (wasEdit) {
      const x = byId(ed.editingId);
      if (x) Object.assign(x, { w, t, n });
    } else {
      words.push({ id: newId(), w, t, n, added: today(), box: 0, right: 0, wrong: 0, last: 0 });
    }
    changed();
    toast(wasEdit ? 'Исправлено' : 'Добавлено: ' + w);
    edClearForm();
  }
  function edDelete(id) {
    const x = byId(id);
    if (!x || !confirm('Удалить слово «' + x.w + ' — ' + x.t + '»?')) return;
    words = words.filter((y) => y.id !== id);
    changed();
    if (ed.editingId === id) edClearForm();
    else renderEdList();
  }
  function edEdit(id) {
    const x = byId(id);
    if (!x) return;
    ed.editingId = id;
    document.getElementById('f-w').value = x.w;
    document.getElementById('f-t').value = x.t;
    document.getElementById('f-n').value = x.n || '';
    renderEdFormBtns();
    renderEdList();
    window.scrollTo(0, 0);
    document.getElementById('f-w').focus();
  }

  // --- Подключить телефон ---
  function qrSvg(text) {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
  }
  function renderPhone() {
    const link = deviceLink();
    $app.innerHTML =
      header('Подключить телефон', true) +
      '<main class="phone">' +
      '<ol class="steps">' +
      '<li>Откройте камеру на телефоне и наведите на этот код.</li>' +
      '<li>Нажмите на появившуюся ссылку — откроется словарь.</li>' +
      '<li>В меню браузера (⋮) выберите «Добавить на главный экран» (или «Установить приложение»).</li>' +
      '</ol>' +
      '<div class="qr">' + qrSvg(link) + '</div>' +
      '<p class="hint">Не получается с камерой? Скопируйте ссылку и отправьте её себе в Telegram, а на телефоне откройте.</p>' +
      '<button class="big light" data-act="copy-link">📋 Скопировать ссылку</button>' +
      '<div class="ed-st warn">Эта ссылка — ключ к вашему словарю. Не пересылайте её чужим.</div>' +
      '<button class="small light forget" data-act="forget-ask">Отключить словарь на этом устройстве</button>' +
      '</main>';
  }
  async function copyLink() {
    const link = deviceLink();
    try {
      await navigator.clipboard.writeText(link);
      toast('Ссылка скопирована');
    } catch (e) {
      prompt('Скопируйте ссылку:', link);
    }
  }
  function forget() {
    token = '';
    localStorage.removeItem(KEY_STORE);
    localStorage.removeItem(DATA_STORE);
    loadState();
    net = 'nokey';
    go('#');
  }

  // =====================================================================
  //  Кнопки
  // =====================================================================
  function onClick(b) {
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case 'back': history.length > 1 ? history.back() : go('#'); break;
      case 'home': go('#'); break;
      case 'list': go('#list'); break;
      case 'stats': go('#stats'); break;
      case 'edit': go('#edit'); break;
      case 'phone': go('#phone'); break;
      case 'tab': listTab = b.dataset.tab; listFilter = ''; renderList(); break;
      case 'dir': stats.dir = b.dataset.dir; saveState(); renderHome(); break;
      case 'mode': stats.mode = b.dataset.mode; saveState(); renderHome(); break;
      case 'pick': pickAnswer(id); break;
      case 'next': nextCard(); break;
      case 'sync': toast('Проверяю…'); sync(); break;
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
      case 'ed-save': edSave(); break;
      case 'ed-cancel': edClearForm(); break;
      case 'ed-edit': edEdit(id); break;
      case 'ed-del': edDelete(id); break;
      case 'copy-link': copyLink(); break;
      case 'connect': connect(keyFromText(document.getElementById('key-in').value)); break;
      case 'forget':
        if (dirty && !confirm('Есть правки, которые ещё не сохранились в хранилище. Всё равно отключить?')) break;
        forget();
        break;
      case 'forget-ask':
        if (confirm('Отключить словарь на этом устройстве? Слова останутся в хранилище, вернуть можно по той же ссылке.' + (dirty ? '\n\nВнимание: последние правки ещё не сохранились!' : ''))) forget();
        break;
    }
  }

  // Пришли по ссылке с ключом: убираем ключ из адресной строки и подключаемся.
  function takeKeyFromUrl() {
    const m = location.hash.match(/[#&]k=([^&]+)/);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    const k = decodeURIComponent(m[1]);
    if (k === token) {
      render();
      sync();
    } else {
      renderConnect();
      connect(k);
    }
    return true;
  }

  function start() {
    loadState();
    window.addEventListener('hashchange', () => { if (!takeKeyFromUrl()) render(); });
    $app.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) onClick(b);
    });
    $app.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const id = e.target.id;
      if (id === 'f-w') { e.preventDefault(); document.getElementById('f-t').focus(); }
      else if (id === 'f-t') { e.preventDefault(); document.getElementById('f-n').focus(); }
      else if (id === 'f-n') { e.preventDefault(); edSave(); }
      else if (id === 'key-in') { e.preventDefault(); connect(keyFromText(e.target.value)); }
    });
    $app.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ed.editingId && route() === 'edit') edClearForm();
    });
    if (!takeKeyFromUrl()) {
      if (token && !location.hash && isWide()) history.replaceState(null, '', '#edit');
      render();
      sync();
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && token) sync();
    });
    window.addEventListener('online', () => { if (token) sync(); });
    // Не дать закрыть вкладку, пока правка не ушла (если интернет есть).
    window.addEventListener('beforeunload', (e) => {
      if (dirty && token && net !== 'offline') { e.preventDefault(); e.returnValue = ''; }
    });
    if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      navigator.serviceWorker.register('../sw.js').catch(() => {});
    }
  }
  start();
})();
