// Словарик: общий код для казахского и английского словарей.
// Настройки словаря задаются в window.SLOVAR в index.html папки kz/ или en/.
(function () {
  'use strict';

  const C = window.SLOVAR;
  const $app = document.getElementById('app');
  const QUIZ_SIZE = 10;

  // ---------- Хранение слов (в телефоне) ----------
  let words = loadWords();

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
  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function byId(id) {
    return words.find((x) => x.id === id);
  }

  // ---------- Записи голоса (IndexedDB) ----------
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((res, rej) => {
        const r = indexedDB.open('slovar', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('audio');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return dbPromise;
  }
  function audioKey(id) {
    return C.lang + ':' + id;
  }
  async function audioGet(id) {
    const d = await db();
    return new Promise((res, rej) => {
      const q = d.transaction('audio').objectStore('audio').get(audioKey(id));
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => rej(q.error);
    });
  }
  async function audioSet(id, blob) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('audio', 'readwrite');
      if (blob) tx.objectStore('audio').put(blob, audioKey(id));
      else tx.objectStore('audio').delete(audioKey(id));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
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
  function playBlob(blob) {
    stopSound();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    currentAudio = a;
    a.onended = () => URL.revokeObjectURL(url);
    return a.play().then(
      () => true,
      () => false
    );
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
  // Сначала своя запись, если её нет: голос телефона.
  async function speakWord(wd) {
    if (wd.hasAudio) {
      try {
        const blob = await audioGet(wd.id);
        if (blob && (await playBlob(blob))) return true;
      } catch (e) { /* пробуем голос телефона */ }
    }
    if (speakTTS(wd.w)) return true;
    toast('Нет голоса для этого слова. Его можно записать в словаре.');
    return false;
  }

  function voiceStatusHtml() {
    let txt;
    let cls = 'ok';
    if (!hasTTS) {
      txt = 'Этот браузер не умеет говорить. Озвучка только по своим записям.';
      cls = 'warn';
    } else if (voice) {
      txt = '🔊 Голос телефона: ' + C.langName + ' есть';
    } else if (!voicesLoaded) {
      txt = '🔊 Проверяю голос телефона…';
      cls = 'muted';
    } else {
      txt = '⚠ На телефоне нет голоса (' + C.langName + '). Можно записать голос к словам.';
      cls = 'warn';
    }
    return '<div id="voice-status" class="voice ' + cls + '">' + txt + '</div>';
  }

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
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  // ---------- Экраны ----------
  function header(title, back) {
    return (
      '<header>' +
      (back ? '<button class="back" data-act="back" aria-label="Назад">←</button>' : '') +
      '<h1>' + esc(title) + '</h1></header>'
    );
  }

  function renderHome() {
    const n = words.length;
    $app.innerHTML =
      header(C.title, false) +
      '<main class="home">' +
      '<div class="count">' + (n ? 'В словаре ' + wordsCountText(n) : 'Словарь пока пустой') + '</div>' +
      (n
        ? '<button class="big main" data-act="quiz" data-dir="ru">▶ Проверка<small>русское → ' + esc(C.langNameShort) + '</small></button>' +
          '<button class="big second" data-act="quiz" data-dir="fw">▶ Проверка<small>' + esc(C.langNameShort) + ' → русское</small></button>'
        : '<p class="hint">Сначала добавьте слова, и тогда можно будет проверять.</p>') +
      '<button class="big light" data-act="add">＋ Добавить слово</button>' +
      '<button class="big light" data-act="list">📖 Словарь</button>' +
      voiceStatusHtml() +
      '</main>';
  }

  let listFilter = '';
  function renderList() {
    $app.innerHTML =
      header('Словарь', true) +
      '<main class="list">' +
      '<div class="row-tools">' +
      '<button class="small main" data-act="add">＋ Добавить</button>' +
      (words.length > 8 ? '<input id="search" type="search" placeholder="Поиск…" value="' + esc(listFilter) + '">' : '') +
      '</div>' +
      '<div id="list-items"></div>' +
      '<div class="backup">' +
      '<h2>Копия словаря</h2>' +
      '<p class="hint">Слова хранятся только в этом телефоне. Время от времени сохраняйте копию в файл: если телефон сломается или поменяется, словарь можно будет загрузить обратно.</p>' +
      '<button class="small light" data-act="export">💾 Сохранить копию</button>' +
      '<button class="small light" data-act="import">📂 Загрузить из копии</button>' +
      '<input id="import-file" type="file" accept=".json,application/json" hidden>' +
      '</div>' +
      voiceStatusHtml() +
      '</main>';
    renderListItems();
    const s = document.getElementById('search');
    if (s) s.addEventListener('input', () => { listFilter = s.value; renderListItems(); });
    document.getElementById('import-file').addEventListener('change', onImportFile);
  }
  function renderListItems() {
    const box = document.getElementById('list-items');
    if (!box) return;
    const f = listFilter.trim().toLowerCase();
    const items = words
      .filter((x) => !f || x.w.toLowerCase().includes(f) || x.t.toLowerCase().includes(f))
      .slice()
      .reverse();
    if (!words.length) {
      box.innerHTML = '<p class="hint">Пока нет ни одного слова.</p>';
      return;
    }
    if (!items.length) {
      box.innerHTML = '<p class="hint">Ничего не найдено.</p>';
      return;
    }
    box.innerHTML = items
      .map(
        (x) =>
          '<div class="item">' +
          '<button class="icon" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' +
          '<div class="pair"><b>' + esc(x.w) + '</b><span>' + esc(x.t) + '</span>' + stars(x.box) +
          (x.hasAudio ? '<i class="rec" title="Есть своя запись">🎙</i>' : '') + '</div>' +
          '<button class="icon" data-act="edit" data-id="' + x.id + '" aria-label="Исправить">✏️</button>' +
          '<button class="icon" data-act="del" data-id="' + x.id + '" aria-label="Удалить">🗑</button>' +
          '</div>'
      )
      .join('');
  }

  // --- Добавить / исправить слово ---
  let edit = null; // { id, blob, removeAudio, recorder, chunks }
  function renderEdit(id) {
    const x = id ? byId(id) : null;
    if (id && !x) return go('#list');
    edit = { id: x ? x.id : null, blob: null, removeAudio: false, recorder: null, hadAudio: !!(x && x.hasAudio) };
    const letters = (C.extraLetters || '').split('').filter(Boolean);
    $app.innerHTML =
      header(x ? 'Исправить слово' : 'Новое слово', true) +
      '<main class="edit">' +
      '<label>' + esc(C.wordLabel) + '<input id="f-w" autocomplete="off" autocapitalize="off" spellcheck="false" lang="' + esc(C.lang) + '" value="' + esc(x ? x.w : '') + '"></label>' +
      (letters.length
        ? '<div class="letters">' + letters.map((l) => '<button type="button" data-letter="' + l + '">' + l + '</button>').join('') + '</div>'
        : '') +
      '<label>Перевод на русский<input id="f-t" autocomplete="off" lang="ru" value="' + esc(x ? x.t : '') + '"></label>' +
      '<div class="audio-box"><div class="audio-title">Как произносится</div><div id="audio-ctrl"></div></div>' +
      '<button class="big main" data-act="save">✔ Сохранить</button>' +
      (x ? '' : '<p class="hint">После сохранения можно сразу вводить следующее слово.</p>') +
      '</main>';
    renderAudioCtrl();
    document.getElementById(x ? 'f-t' : 'f-w').focus();
  }
  function renderAudioCtrl() {
    const el = document.getElementById('audio-ctrl');
    if (!el || !edit) return;
    const recording = edit.recorder && edit.recorder.state === 'recording';
    const hasOwn = !!edit.blob || (edit.hadAudio && !edit.removeAudio);
    let html = '';
    if (recording) {
      html += '<button class="small rec-on" data-act="rec-stop">■ Остановить запись</button>';
    } else {
      html += '<button class="small light" data-act="listen">🔊 Послушать</button>';
      html += '<button class="small light" data-act="rec-start">🎙 ' + (hasOwn ? 'Перезаписать' : 'Записать голос') + '</button>';
      if (hasOwn) html += '<button class="small light" data-act="rec-del">✖ Убрать запись</button>';
    }
    html += '<div class="hint">' +
      (recording ? 'Говорите слово… потом нажмите «Остановить».'
        : hasOwn ? 'Слово будет звучать по вашей записи.'
        : 'Записи нет: слово прочитает голос телефона.') + '</div>';
    el.innerHTML = html;
  }
  async function recStart() {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      toast('Этот телефон не даёт записывать звук в программе.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      toast('Нет доступа к микрофону. Разрешите его в настройках.');
      return;
    }
    stopSound();
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!edit || edit.recorder !== rec) return;
      if (chunks.length) {
        edit.blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        edit.removeAudio = false;
        playBlob(edit.blob);
      }
      renderAudioCtrl();
    };
    edit.recorder = rec;
    rec.start();
    renderAudioCtrl();
  }
  async function listenEdit() {
    const w = document.getElementById('f-w').value.trim();
    if (edit.blob) return playBlob(edit.blob);
    if (edit.hadAudio && !edit.removeAudio) {
      const b = await audioGet(edit.id);
      if (b) return playBlob(b);
    }
    if (!w) return toast('Сначала напишите слово.');
    if (!speakTTS(w)) toast('На телефоне нет такого голоса. Запишите голос сами.');
  }
  async function saveEdit() {
    const w = document.getElementById('f-w').value.trim().replace(/\s+/g, ' ');
    const t = document.getElementById('f-t').value.trim().replace(/\s+/g, ' ');
    if (!w || !t) {
      toast('Заполните оба поля: слово и перевод.');
      return;
    }
    if (edit.recorder && edit.recorder.state === 'recording') {
      toast('Сначала остановите запись.');
      return;
    }
    const dup = words.find((x) => x.id !== edit.id && x.w.toLowerCase() === w.toLowerCase() && x.t.toLowerCase() === t.toLowerCase());
    if (dup) {
      toast('Такое слово уже есть в словаре.');
      return;
    }
    let x = edit.id ? byId(edit.id) : null;
    if (!x) {
      x = { id: newId(), w, t, box: 0, right: 0, wrong: 0, hasAudio: false, added: Date.now() };
      words.push(x);
    } else {
      x.w = w;
      x.t = t;
    }
    try {
      if (edit.blob) {
        await audioSet(x.id, edit.blob);
        x.hasAudio = true;
      } else if (edit.removeAudio) {
        await audioSet(x.id, null);
        x.hasAudio = false;
      }
    } catch (e) {
      toast('Запись голоса не сохранилась.');
    }
    saveWords();
    if (edit.id) {
      toast('Сохранено');
      history.back();
    } else {
      toast('Добавлено: ' + w + ' — ' + t);
      renderEdit(null);
    }
  }

  async function delWord(id) {
    const x = byId(id);
    if (!x) return;
    if (!confirm('Удалить слово «' + x.w + ' — ' + x.t + '»?')) return;
    words = words.filter((y) => y.id !== id);
    saveWords();
    if (x.hasAudio) { try { await audioSet(id, null); } catch (e) { /* не страшно */ } }
    renderListItems();
  }

  // --- Копия словаря ---
  function blobToDataUrl(b) {
    return new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(b);
    });
  }
  async function doExport() {
    const out = [];
    for (const x of words) {
      const y = Object.assign({}, x);
      if (x.hasAudio) {
        try {
          const b = await audioGet(x.id);
          if (b) y.audio = await blobToDataUrl(b);
        } catch (e) { /* без записи */ }
      }
      out.push(y);
    }
    const data = JSON.stringify({ slovar: C.lang, saved: new Date().toISOString(), words: out });
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = 'slovar-' + C.lang + '-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Копия сохранена в «Загрузки».');
  }
  async function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (err) {
      toast('Это не файл копии словаря.');
      return;
    }
    if (!data || !Array.isArray(data.words)) return toast('Это не файл копии словаря.');
    if (data.slovar && data.slovar !== C.lang) return toast('Это копия другого словаря.');
    let added = 0;
    for (const y of data.words) {
      if (!y || !y.w || !y.t) continue;
      if (words.some((x) => x.id === y.id || (x.w.toLowerCase() === String(y.w).toLowerCase() && x.t.toLowerCase() === String(y.t).toLowerCase()))) continue;
      const x = { id: y.id || newId(), w: String(y.w), t: String(y.t), box: y.box || 0, right: y.right || 0, wrong: y.wrong || 0, hasAudio: false, added: y.added || Date.now() };
      if (y.audio) {
        try {
          const b = await (await fetch(y.audio)).blob();
          await audioSet(x.id, b);
          x.hasAudio = true;
        } catch (err) { /* без записи */ }
      }
      words.push(x);
      added++;
    }
    saveWords();
    toast(added ? 'Добавлено слов из копии: ' + added : 'Все слова из копии уже есть в словаре.');
    renderListItems();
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
      (fw ? '<button class="icon say-q" data-act="say" data-id="' + x.id + '" aria-label="Послушать">🔊</button>' : '') +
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

  // ---------- Нажатия ----------
  $app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const id = b.dataset.id;
    switch (act) {
      case 'back': history.length > 1 ? history.back() : go('#'); break;
      case 'home': go('#'); break;
      case 'list': go('#list'); break;
      case 'add': go('#add'); break;
      case 'edit': go('#edit/' + id); break;
      case 'del': delWord(id); break;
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
      case 'save': saveEdit(); break;
      case 'listen': listenEdit(); break;
      case 'rec-start': recStart(); break;
      case 'rec-stop': if (edit && edit.recorder) edit.recorder.stop(); break;
      case 'rec-del': edit.blob = null; edit.removeAudio = true; renderAudioCtrl(); break;
      case 'export': doExport(); break;
      case 'import': document.getElementById('import-file').click(); break;
    }
  });
  // Кнопки особых букв: вставляют букву в поле слова, не убирая клавиатуру.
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
  $app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('.edit input')) return;
    e.preventDefault();
    if (e.target.id === 'f-w') document.getElementById('f-t').focus();
    else saveEdit();
  });

  // ---------- Переходы между экранами ----------
  function render() {
    stopSound();
    if (edit && edit.recorder && edit.recorder.state === 'recording') edit.recorder.stop();
    edit = null;
    const h = location.hash.replace(/^#/, '');
    if (h === 'list') renderList();
    else if (h === 'add') renderEdit(null);
    else if (h.startsWith('edit/')) renderEdit(h.slice(5));
    else if (h === 'quiz') renderQuiz();
    else renderHome();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('../sw.js').catch(() => {});
  }
})();
