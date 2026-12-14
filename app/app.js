// Словарик: общий код для казахского и английского словарей.
// Настройки словаря задаются в window.SLOVAR в index.html папки kz/ или en/.
//
// Два режима:
//  - на телефоне (и по ссылке ?view=child) — режим ребёнка: проверка и просмотр слов;
//    слова сами берутся из words.json на GitHub, успехи хранятся в телефоне;
//  - на компьютере (localhost, через «Ввод слов») — режим взрослого: ввод слов
//    и кнопка «Отправить на телефон».
(function () {
  'use strict';

  const C = window.SLOVAR;
  const $app = document.getElementById('app');
  const QUIZ_SIZE = 10;
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const EDITOR = isLocal && new URLSearchParams(location.search).get('view') !== 'child';

  // ---------- Мелочи ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
  function wordsCountText(n) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return n + ' слово';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' слова';
    return n + ' слов';
  }
  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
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
    speechSynthesis.onvoiceschanged = () => {
      pickVoice();
      const el = document.getElementById('voice-status');
      if (el) el.outerHTML = voiceStatusHtml();
    };
  }

  let currentAudio = null;
  function stopSound() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if (hasTTS) speechSynthesis.cancel();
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
  // Если у слова есть звуковой файл — играем его, иначе голос телефона.
  async function speakWord(wd) {
    if (wd.audio) {
      stopSound();
      const a = new Audio(wd.audio);
      currentAudio = a;
      try {
        await a.play();
        return true;
      } catch (e) { /* пробуем голос телефона */ }
    }
    if (speakTTS(wd.w)) return true;
    toast('На этом устройстве нет голоса (' + C.langName + ').');
    return false;
  }
  function voiceStatusHtml() {
    let txt;
    let cls = 'ok';
    if (!hasTTS) {
      txt = 'Этот браузер не умеет говорить.';
      cls = 'warn';
    } else if (voice) {
      txt = '🔊 Голос: ' + C.langName + ' есть';
    } else if (!voicesLoaded) {
      txt = '🔊 Проверяю голос…';
      cls = 'muted';
    } else {
      txt = '⚠ На этом устройстве нет голоса (' + C.langName + ').';
      cls = 'warn';
    }
    return '<div id="voice-status" class="voice ' + cls + '">' + txt + '</div>';
  }

  // =====================================================================
  //  РЕЖИМ РЕБЁНКА
  // =====================================================================
  let words = [];

  function loadWords() {
    try {
      const d = JSON.parse(localStorage.getItem(C.storeKey) || '{}');
      return Array.isArray(d.words) ? d.words : [];
    } catch (e) {
      return [];
    }
  }
  function saveWords() {
    localStorage.setItem(C.storeKey, JSON.stringify({ words }));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }
  function byId(id) {
    return words.find((x) => x.id === id);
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
      return { id: y.id, w: y.w, t: y.t, audio: y.audio || '', box: o.box || 0, right: o.right || 0, wrong: o.wrong || 0, last: o.last || 0 };
    });
    if (JSON.stringify(next) === JSON.stringify(words)) return;
    const added = next.filter((x) => !old[x.id]).length;
    words = next;
    saveWords();
    if (added && old && Object.keys(old).length) toast('Новых слов: ' + added);
    const h = location.hash.replace(/^#/, '');
    if (h === '' || h === 'list') render();
  }

  function renderHome() {
    const n = words.length;
    $app.innerHTML =
      header(C.title, false) +
      '<main class="home">' +
      '<div class="count">' + (n ? 'В словаре ' + wordsCountText(n) : 'Словарь пока пустой') + '</div>' +
      (n
        ? '<button class="big main" data-act="quiz" data-dir="ru">▶ Проверка<small>русское → ' + esc(C.langNameShort) + '</small></button>' +
          '<button class="big second" data-act="quiz" data-dir="fw">▶ Проверка<small>' + esc(C.langNameShort) + ' → русское</small></button>' +
          '<button class="big light" data-act="list">📖 Все слова</button>'
        : '<p class="hint">Слова появятся, когда взрослый добавит их на компьютере. Нужен интернет.</p>' +
          '<button class="big light" data-act="refresh">🔄 Проверить новые слова</button>') +
      voiceStatusHtml() +
      '</main>';
  }

  let listFilter = '';
  function renderList() {
    $app.innerHTML =
      header('Все слова', true) +
      '<main class="list">' +
      (words.length > 8 ? '<div class="row-tools"><input id="search" type="search" placeholder="Поиск…" value="' + esc(listFilter) + '"></div>' : '') +
      '<div id="list-items"></div>' +
      '</main>';
    renderListItems();
    const s = document.getElementById('search');
    if (s) s.addEventListener('input', () => { listFilter = s.value; renderListItems(); });
  }
  function renderListItems() {
    const box = document.getElementById('list-items');
    if (!box) return;
    const f = listFilter.trim().toLowerCase();
    const items = words.filter((x) => !f || x.w.toLowerCase().includes(f) || x.t.toLowerCase().includes(f));
    if (!items.length) {
      box.innerHTML = '<p class="hint">' + (words.length ? 'Ничего не найдено.' : 'Пока нет ни одного слова.') + '</p>';
      return;
    }
    box.innerHTML = items
      .map(
        (x) =>
          '<div class="item">' +
          '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' +
          '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span>' + stars(x.box) + '</div>' +
          '</div>'
      )
      .join('');
  }

  // --- Проверка ---
  let quiz = null;
  function startQuiz(dir) {
    if (!words.length) return go('#');
    const n = Math.min(QUIZ_SIZE, words.length);
    const pool = words.slice();
    const chosen = [];
    while (chosen.length < n) {
      // Плохо выученные слова выпадают чаще.
      const weights = pool.map((x) => Math.pow(6 - Math.min(5, x.box || 0), 2));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      let i = 0;
      while (i < pool.length - 1 && r >= weights[i]) { r -= weights[i]; i++; }
      chosen.push(pool[i].id);
      pool.splice(i, 1);
    }
    quiz = { dir, queue: chosen, pos: 0, first: n, right: 0, wrongIds: [], retried: {}, revealed: false };
    go('#quiz');
  }
  function renderQuiz() {
    if (!quiz) return go('#');
    if (quiz.pos >= quiz.queue.length) return renderResult();
    const x = byId(quiz.queue[quiz.pos]);
    if (!x) { quiz.pos++; return renderQuiz(); }
    const isRetry = quiz.pos >= quiz.first;
    const fw = quiz.dir === 'fw';
    const q = fw ? x.w : x.t;
    const a = fw ? x.t : x.w;
    const done = Math.min(quiz.pos, quiz.first);
    $app.innerHTML =
      header('Проверка', true) +
      '<main class="quiz">' +
      '<div class="progress"><div style="width:' + Math.round((done / quiz.first) * 100) + '%"></div></div>' +
      '<div class="qnum">' + (isRetry ? 'Повторяем ошибку' : 'Слово ' + (quiz.pos + 1) + ' из ' + quiz.first) + '</div>' +
      '<div class="ask">' + (fw ? 'Как это по-русски?' : 'Как это ' + esc(C.askHow) + '?') + '</div>' +
      '<div class="card q">' + esc(q) +
      (fw ? '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' : '') +
      '</div>' +
      (quiz.revealed
        ? '<div class="card a">' + esc(a) +
          '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать ещё раз">🔊</button></div>' +
          '<div class="answer-btns">' +
          '<button class="big no" data-act="ans" data-ok="0">✗ Не знал</button>' +
          '<button class="big yes" data-act="ans" data-ok="1">✓ Знал</button>' +
          '</div>'
        : '<button class="big main reveal" data-act="reveal">Показать ответ</button>' +
          '<p class="hint">Сначала скажи слово вслух, потом нажми.</p>') +
      '</main>';
  }
  function answer(ok) {
    const x = byId(quiz.queue[quiz.pos]);
    const isRetry = quiz.pos >= quiz.first;
    if (x && !isRetry) {
      if (ok) {
        x.box = Math.min(5, (x.box || 0) + 1);
        x.right = (x.right || 0) + 1;
        quiz.right++;
      } else {
        x.box = 0;
        x.wrong = (x.wrong || 0) + 1;
        if (!quiz.wrongIds.includes(x.id)) quiz.wrongIds.push(x.id);
      }
      x.last = Date.now();
      saveWords();
    }
    // Ошибку повторяем ещё раз в конце (один раз).
    if (x && !ok && !quiz.retried[x.id]) {
      quiz.retried[x.id] = true;
      quiz.queue.push(x.id);
    }
    quiz.pos++;
    quiz.revealed = false;
    stopSound();
    renderQuiz();
  }
  function renderResult() {
    const n = quiz.first;
    const r = quiz.right;
    const pct = r / n;
    const face = pct === 1 ? '🏆' : pct >= 0.8 ? '🌟' : pct >= 0.5 ? '👍' : '💪';
    const word = pct === 1 ? 'Отлично! Всё правильно!' : pct >= 0.8 ? 'Молодец!' : pct >= 0.5 ? 'Хорошо!' : 'Ничего, повторим ещё!';
    const wrong = quiz.wrongIds.map(byId).filter(Boolean);
    $app.innerHTML =
      header('Итог', true) +
      '<main class="result">' +
      '<div class="face">' + face + '</div>' +
      '<div class="score">' + word + '</div>' +
      '<div class="score-num">Знал ' + r + ' из ' + n + '</div>' +
      (wrong.length
        ? '<h2>Надо повторить:</h2><div class="wrong">' +
          wrong.map((x) => '<div class="item"><button class="icon" data-act="say" data-id="' + x.id + '">🔊</button><div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span></div></div>').join('') +
          '</div>'
        : '') +
      '<button class="big main" data-act="quiz" data-dir="' + quiz.dir + '">▶ Ещё раз</button>' +
      '<button class="big light" data-act="home">На главную</button>' +
      '</main>';
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  function render() {
    stopSound();
    const h = location.hash.replace(/^#/, '');
    if (h === 'list') renderList();
    else if (h === 'quiz') renderQuiz();
    else renderHome();
    window.scrollTo(0, 0);
  }

  function childClick(b) {
    const act = b.dataset.act;
    const id = b.dataset.id;
    switch (act) {
      case 'back': history.length > 1 ? history.back() : go('#'); break;
      case 'home': go('#'); break;
      case 'list': go('#list'); break;
      case 'refresh': toast('Проверяю…'); syncWords(); break;
      case 'say': { const x = byId(id); if (x) speakWord(x); break; }
      case 'quiz': startQuiz(b.dataset.dir); break;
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
    words = loadWords();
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
      '<input id="search" type="search" placeholder="Поиск…">' +
      '<button class="small light" data-act="ed-child">👀 Как у ребёнка</button>' +
      '</div>' +
      '<div class="count" id="ed-count"></div>' +
      '<div id="list-items"></div>' +
      voiceStatusHtml() +
      '</main>';
    renderEdFormBtns();
    renderEdStatus();
    renderEdList();
    document.getElementById('search').addEventListener('input', (e) => { ed.filter = e.target.value; renderEdList(); });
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
    if (!s) {
      html = '<div class="ed-st warn">Нет связи с программой «Ввод слов». Запустите её значком на рабочем столе.</div>';
    } else if (!s.remote) {
      html = '<div class="ed-st warn">Слова сохраняются на компьютере. GitHub ещё не подключён — на телефон отправить пока нельзя.</div>';
    } else if (s.dirty) {
      html = '<div class="ed-st warn"><span>Есть изменения, которые ещё не на телефоне.</span>' +
        '<button class="small main" data-act="ed-send"' + (ed.sending ? ' disabled' : '') + '>' + (ed.sending ? 'Отправляю…' : '📤 Отправить на телефон') + '</button></div>';
    } else {
      html = '<div class="ed-st ok">✓ Все слова отправлены. На телефоне появятся через 1–2 минуты, когда словарик открыт с интернетом.</div>';
    }
    el.innerHTML = html;
  }
  function renderEdList() {
    const f = ed.filter.trim().toLowerCase();
    const items = ed.words.filter((x) => !f || x.w.toLowerCase().includes(f) || x.t.toLowerCase().includes(f)).slice().reverse();
    document.getElementById('ed-count').textContent = ed.words.length ? 'В словаре ' + wordsCountText(ed.words.length) + ' (новые сверху)' : '';
    const box = document.getElementById('list-items');
    if (!items.length) {
      box.innerHTML = '<p class="hint">' + (ed.words.length ? 'Ничего не найдено.' : 'Слов пока нет. Введите первое слово сверху.') + '</p>';
      return;
    }
    box.innerHTML = items
      .map(
        (x) =>
          '<div class="item' + (x.id === ed.editingId ? ' editing' : '') + '">' +
          '<button class="icon" data-act="ed-say" data-id="' + x.id + '" title="Послушать">🔊</button>' +
          '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span></div>' +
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
      if (x) { x.w = w; x.t = t; }
    } else {
      ed.words.push({ id: newId(), w, t });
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
        case 'ed-say': { const x = ed.words.find((y) => y.id === id); if (x) speakWord(x); break; }
        case 'ed-send': edSend(); break;
        case 'ed-child': window.open('./?view=child', 'child-' + C.lang, 'width=420,height=840'); break;
      }
    });
    $app.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.id === 'f-w') { e.preventDefault(); document.getElementById('f-t').focus(); }
      else if (e.key === 'Enter' && e.target.id === 'f-t') { e.preventDefault(); edSave(); }
      else if (e.key === 'Escape' && ed.editingId) edClearForm();
    });
    try {
      ed.words = (await fetchServerWords()).map((y) => ({ id: y.id, w: y.w, t: y.t, ...(y.audio ? { audio: y.audio } : {}) }));
    } catch (e) {
      ed.words = [];
    }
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
