/* ============================================================
 * CinePulse — Presentation: оркестрация интерфейса
 *
 * НАЗНАЧЕНИЕ: связывает доменные сервисы (js/domain) и локальное
 * хранилище (js/store.js) с экранами. Математика рекомендаций
 * здесь НЕ дублируется — только вызовы CP.Domain и рендер DOM.
 *
 * Сценарий (ТЗ §1.3): аккаунт → анкета (12 кадров) → профиль →
 * оценки 1–5 → пересчёт профиля → рекомендации (top-N, без
 * уже оценённых фильмов) → фидбек (флаг CP.FEATURES.feedback).
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP;
  const PAGE_SIZE = 5; // страница рекомендаций в интерфейсе

  // ---------- маленькие помощники ----------
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }

  const App = {
    user: null,          // текущий пользователь (объект из Store)
    currentTab: 'recs',
    quizIndex: 0,
    quizAnswers: {},     // {questionId: value}
    recsShown: PAGE_SIZE,
    modalMovieId: null,
    confirmHandler: null,
    toastTimer: null
  };

  // ---------- тост и подтверждение ----------
  function showToast(text, tone) {
    const t = el('toast');
    t.className = 'toast' + (tone === 'warn' ? ' is-warn' : '');
    t.innerHTML = '<span class="pulse-dot"></span>' + esc(text);
    t.hidden = false;
    clearTimeout(App.toastTimer);
    App.toastTimer = setTimeout(function () { t.hidden = true; }, 2800);
  }

  function askConfirm(text, okLabel, handler) {
    el('confirm-text').textContent = text;
    el('confirm-ok').textContent = okLabel || 'Подтвердить';
    App.confirmHandler = handler;
    el('confirm-modal').hidden = false;
  }

  function closeConfirm() {
    el('confirm-modal').hidden = true;
    App.confirmHandler = null;
  }

  // ---------- маршрутизация между видами ----------
  function showView(name) {
    ['view-landing', 'view-register', 'view-quiz', 'view-app'].forEach(function (id) {
      el(id).hidden = (id !== name);
    });
    global.scrollTo(0, 0);
  }

  function route() {
    const state = CP.Store.load();
    const user = state.sessionUserId ? CP.Store.findUser(state.sessionUserId) : null;
    App.user = user;
    if (!user) {
      renderLanding();
      showView('view-landing');
      return;
    }
    if (!user.questionnaire) {
      startQuiz();
      showView('view-quiz');
      return;
    }
    App.currentTab = 'recs';
    App.recsShown = PAGE_SIZE;
    switchTab('recs');
    showView('view-app');
  }

  // ---------- лендинг ----------
  function renderLanding() {
    const state = CP.Store.load();
    const wrap = el('existing-users');
    const list = el('existing-users-list');
    const btnLogin = el('btn-login');
    list.innerHTML = '';
    // есть ли уже аккаунты в «базе» (localStorage)?
    if (!state.users.length) {
      wrap.hidden = true;
      btnLogin.hidden = true;
      return;
    }
    // есть аккаунты — показываем кнопку «Войти», но сам список разворачиваем
    // только по клику (или если уже был развёрнут ранее)
    btnLogin.hidden = false;
    btnLogin.textContent = wrap.dataset.expanded === '1' ? 'Скрыть аккаунты' : 'Войти';
    if (wrap.dataset.expanded !== '1') { wrap.hidden = true; return; }
    wrap.hidden = false;
    state.users.forEach(function (u) {
      const b = document.createElement('button');
      b.className = 'user-chip-btn';
      b.type = 'button';
      b.innerHTML = '<span class="pulse-dot"></span>' + esc(u.name);
      b.addEventListener('click', function () {
        CP.Store.setSession(u.id);
        route();
      });
      list.appendChild(b);
    });
  }

  // ---------- регистрация ----------
  function initRegister() {
    const select = el('reg-age');
    select.innerHTML = '<option value="" disabled selected>Выбери категорию…</option>';
    CP.AGE_CATEGORIES.forEach(function (c) {
      const o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      select.appendChild(o);
    });

    el('btn-start').addEventListener('click', function () {
      el('register-form').reset();
      el('register-error').hidden = true;
      showView('view-register');
      el('reg-name').focus();
    });
    el('btn-register-back').addEventListener('click', function () {
      renderLanding();
      showView('view-landing');
    });

    el('register-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const name = el('reg-name').value.trim();
      const age = el('reg-age').value;
      const err = el('register-error');
      try {
        const user = CP.Store.createUser(name, age);
        App.user = user;
        startQuiz();
        showView('view-quiz');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    });
  }

  // ---------- анкета ----------
  function startQuiz() {
    App.quizIndex = 0;
    App.quizAnswers = {};
    renderQuiz();
  }

  function renderQuiz() {
    const q = CP.QUESTIONNAIRE[App.quizIndex];
    const total = CP.QUESTIONNAIRE.length;
    el('quiz-counter').textContent = 'кадр ' + (App.quizIndex + 1) + ' / ' + total;

    // прогресс-плёнка: заполненность = есть ответ на вопрос
    const reel = el('quiz-reel');
    reel.innerHTML = '';
    CP.QUESTIONNAIRE.forEach(function (qq, i) {
      const hole = document.createElement('span');
      hole.className = 'reel-hole';
      if (App.quizAnswers[qq.id] !== undefined) hole.classList.add('is-done');
      else if (i === App.quizIndex) hole.classList.add('is-current');
      reel.appendChild(hole);
    });

    const card = el('quiz-card');
    let html = '<div class="quiz-q-kind">' + (q.kind === 'choice' ? 'выбор' : 'кадр ' + (App.quizIndex + 1)) + '</div>';
    html += '<p class="quiz-q-text">' + esc(q.text) + '</p>';
    html += '<p class="quiz-q-hint">' + esc(q.hint) + '</p>';
    html += '<div class="quiz-options">';

    if (q.kind === 'likert') {
      CP.LIKERT_OPTIONS.forEach(function (opt) {
        const selected = App.quizAnswers[q.id] === opt.value;
        html += '<button type="button" class="quiz-option' + (selected ? ' is-selected' : '') + '" data-value="' + opt.value + '">' +
          '<span class="opt-value">' + opt.value + '</span>' + esc(opt.label) + '</button>';
      });
    } else {
      q.options.forEach(function (opt, i) {
        const selected = App.quizAnswers[q.id] === i;
        html += '<button type="button" class="quiz-option' + (selected ? ' is-selected' : '') + '" data-value="' + i + '">' + esc(opt.label) + '</button>';
      });
    }
    html += '</div>';
    card.innerHTML = html;

    card.querySelectorAll('.quiz-option').forEach(function (btn) {
      btn.addEventListener('click', function () {
        App.quizAnswers[q.id] = Number(btn.dataset.value);
        card.querySelectorAll('.quiz-option').forEach(function (b) { b.classList.remove('is-selected'); });
        btn.classList.add('is-selected');
        el('btn-quiz-next').disabled = false;
      });
    });

    el('btn-quiz-prev').disabled = App.quizIndex === 0;
    const next = el('btn-quiz-next');
    next.disabled = App.quizAnswers[q.id] === undefined;
    next.innerHTML = (App.quizIndex === total - 1)
      ? 'Завершить анкету <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : 'Далее <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  }

  function finishQuiz() {
    const answers = CP.QUESTIONNAIRE.map(function (q) {
      return { id: q.id, value: App.quizAnswers[q.id] };
    });
    try {
      const vector = CP.Domain.PreferenceProfileBuilder.build(answers);
      CP.Store.updateUser(App.user.id, function (u) {
        u.questionnaire = { answers: answers, submittedAt: new Date().toISOString(), vector: vector };
      });
      App.user = CP.Store.findUser(App.user.id);
      App.currentTab = 'recs';
      App.recsShown = PAGE_SIZE;
      switchTab('recs');
      showView('view-app');
      showToast('Профиль сформирован — вот первые совпадения');
    } catch (ex) {
      showToast('Не удалось построить профиль: ' + ex.message, 'warn');
    }
  }

  // ---------- вкладки ----------
  function switchTab(name) {
    App.currentTab = name;
    document.querySelectorAll('.tab, .bottom-tab').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.tab === name);
    });
    ['recs', 'catalog', 'ratings', 'profile'].forEach(function (tab) {
      el('tab-' + tab).hidden = (tab !== name);
    });
    renderTab(name);
    if (global.scrollTo) global.scrollTo(0, 0);
  }

  function renderTab(name) {
    if (!App.user) return;
    if (name === 'recs') renderRecs();
    if (name === 'catalog') renderCatalog();
    if (name === 'ratings') renderRatings();
    if (name === 'profile') renderProfile();
  }

  // ---------- данные для рендера ----------
  function getProfileOrWarn() {
    const p = CP.Store.getProfile(App.user);
    return p; // null, если анкета не пройдена
  }

  function ratedCount() { return Object.keys(App.user.ratings).length; }

  function renderLambdaChip(profile) {
    const chip = el('lambda-chip');
    if (!profile) { chip.innerHTML = '—'; return; }
    const qPct = Math.round(profile.lambda * 100);
    const hPct = 100 - qPct;
    chip.innerHTML = '<span class="pulse-dot"></span>Анкета <b>' + qPct + '%</b> · Оценки <b>' + hPct + '%</b>';
    chip.title = 'Анкета: ' + qPct + '%, оценки: ' + hPct + '%. Чем больше оценок, тем сильнее их влияние.';
  }

  // ---------- «Для тебя» ----------
  function renderRecs() {
    const profile = getProfileOrWarn();
    renderLambdaChip(profile);
    el('recs-user-name').textContent = ', ' + App.user.name;

    const rated = {};
    Object.keys(App.user.ratings).forEach(function (movieId) {
      rated[movieId] = App.user.ratings[movieId].value;
    });

    // topN = recsShown: каждая «страница» интерфейса честно проходит
    // через параметр topN генератора (ТЗ §5.5, «например top-10»)
    const result = CP.Domain.RecommendationGenerator.generate(profile.profile, CP.MOVIES, {
      ratingsByMovie: rated,
      excludedByMovie: CP.FEATURES.feedback ? App.user.feedback : {},
      topN: App.recsShown
    });

    el('recs-note').textContent = 'Оценил ' + ratedCount() + ' из ' + CP.MOVIES.length + ' фильмов';

    const grid = el('recs-grid');
    grid.innerHTML = '';
    result.items.forEach(function (item) {
      grid.appendChild(renderFilmCard(item.movie, {
        ring: item.matchPercent,
        reasons: item.reasons
      }));
    });

    const empty = el('recs-empty');
    if (!result.items.length) {
      empty.hidden = false;
      empty.innerHTML = ratedCount() >= CP.MOVIES.length
        ? 'Ты оценил весь каталог — впечатляющая скорость. Сбрось часть оценок в профиле или добавь новые фильмы, чтобы увидеть рекомендации.'
        : 'Подходящих фильмов не нашлось: возможно, остальные отмечены «не интересно». Сними метки в карточках фильмов каталога.';
    } else {
      empty.hidden = true;
    }
    el('btn-show-more').hidden = result.items.length >= result.totalCandidates;
  }

  // ---------- карточка фильма ----------
  function renderFilmCard(movie, opts) {
    opts = opts || {};
    const card = document.createElement('article');
    card.className = 'film-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', 'Фильм ' + movie.title + ', открыть карточку');

    // Постер — если он есть в каталоге (поле posterUrl). Иначе рисуем
    // стилизованную обложку с инициалами и годом — выглядит как настоящая
    // обложка, но не требует внешних ресурсов.
    const posterHtml = movie.posterUrl
      ? '<div class="fc-poster" style="background-image:url(\'' + esc(movie.posterUrl) + '\')">' +
          '<img src="' + esc(movie.posterUrl) + '" alt="Постер фильма ' + esc(movie.title) + '" loading="lazy">' +
        '</div>'
      : '<div class="fc-poster fc-poster-fallback">' +
          '<span class="fc-poster-initials">' + esc(movie.title.charAt(0)) + '</span>' +
          '<span class="fc-poster-year">' + movie.year + '</span>' +
        '</div>';

    let html = '<div class="fc-poster-wrap">' + posterHtml + '</div>';

    html += '<div class="fc-body"><div class="fc-top"><div class="fc-title-block">' +
      '<div class="fc-title">' + esc(movie.title) + '</div>' +
      '<div class="fc-orig">' + esc(movie.orig) + ' · ' + movie.year + '</div>' +
      '</div>';

    if (opts.ring !== undefined) {
      html += '<div class="ring" style="--p:' + opts.ring + '"><div class="ring-hole">' + opts.ring + '%</div></div>';
    }
    html += '</div>';

    html += '<p class="fc-desc">' + esc(movie.desc) + '</p>';
    html += '<div class="fc-genres">' + movie.genres.map(function (g) { return '<span class="chip">' + esc(g) + '</span>'; }).join('') + '</div>';

    if (opts.reasons && opts.reasons.length) {
      html += '<div class="fc-reasons"><span class="fc-reasons-label">Совпадает:</span>' +
        opts.reasons.map(function (r) { return '<span class="chip chip-reason">' + esc(r.short) + ' ↑</span>'; }).join('') + '</div>';
    }

    // под бейдж оценки всегда резервируется слот — карточка не «прыгает»
    // при появлении/смене/исчезновении оценки.
    html += '<div class="fc-foot"><div class="stars stars-sm" data-movie="' + movie.id + '"></div>';
    const rating = App.user.ratings[movie.id];
    html += '<span class="fc-rated-slot">';
    if (rating) {
      html += '<span class="fc-rated-badge"><svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.8-5.4 2.8 1-6.1L3.2 9.5l6.1-.9z"/></svg>' + rating.value + '</span>';
    }
    html += '</span></div></div>';

    card.innerHTML = html;
    renderStars(card.querySelector('.stars'), movie.id, rating ? rating.value : 0);

    function open() { openFilmModal(movie.id); }
    card.addEventListener('click', open);
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
    return card;
  }

  // ---------- звёзды оценки ----------
  function renderStars(container, movieId, value) {
    if (!container) return;
    container.innerHTML = '';
    container.dataset.movie = movieId;
    container.dataset.value = String(value);
    for (let i = 1; i <= 5; i++) {
      const s = document.createElement('button');
      s.type = 'button';
      s.className = 'star' + (i <= value ? ' is-filled' : '');
      s.setAttribute('role', 'radio');
      s.setAttribute('aria-checked', String(i === value));
      s.setAttribute('aria-label', 'Оценить на ' + i);
      s.innerHTML = '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.8-5.4 2.8 1-6.1L3.2 9.5l6.1-.9z"/></svg>';
      s.addEventListener('click', function (e) {
        e.stopPropagation();
        setRating(movieId, i);
      });
      s.addEventListener('mouseenter', function () { fillStars(container, i); });
      s.addEventListener('mouseleave', function () { fillStars(container, Number(container.dataset.value) || 0); });
      container.appendChild(s);
    }
  }

  /** Обновляет визуальное состояние звёзд конкретного фильма во всём DOM,
   *  не пересоздавая кнопки — так анимация не «дёргается» при смене оценки. */
  function updateStarsVisuals(movieId, value) {
    document.querySelectorAll('.stars[data-movie="' + movieId + '"]').forEach(function (c) {
      c.dataset.value = String(value);
      fillStars(c, value);
      // обновим aria-checked для скринридеров
      c.querySelectorAll('.star').forEach(function (star, idx) {
        star.setAttribute('aria-checked', String((idx + 1) === value));
      });
    });
  }

  function fillStars(container, upTo) {
    if (!container) return;
    container.querySelectorAll('.star').forEach(function (star, idx) {
      star.classList.toggle('is-filled', idx < upTo);
    });
  }

  /** Микро-«удар пульса» на чипе баланса — фирменная реакция на оценку. */
  function pulseLambda() {
    const chip = el('lambda-chip');
    chip.style.transform = 'scale(1.06)';
    setTimeout(function () { chip.style.transform = ''; }, 180);
  }

  /** Сохранение оценки: повторная оценка фильма ОБНОВЛЯЕТ оценку.
   *  firstRatedAt сохраняется при переоценке, чтобы фильм не «прыгал»
   *  в начало списка «Мои оценки» (фикс бага со стабильной сортировкой). */
  function setRating(movieId, value) {
    try {
      CP.Domain.RatingValue.validate(value);
      CP.Store.updateUser(App.user.id, function (u) {
        const existing = u.ratings[movieId];
        const now = new Date().toISOString();
        u.ratings[movieId] = {
          value: value,
          updatedAt: now,
          firstRatedAt: existing ? (existing.firstRatedAt || existing.updatedAt) : now
        };
      });
      App.user = CP.Store.findUser(App.user.id);
      showToast('Оценка ' + value + ' учтена — профиль обновлён');
      pulseLambda();
      // звёзды и бейджи обновляются без полной перерисовки вкладки
      // — анимация не «дёргается», а рейтинг-строка остаётся на месте
      updateStarsVisuals(movieId, value);
      updateRatedBadges(movieId, value);
      // баланс анкеты/оценок зависит от числа оценок — обновим чип
      renderLambdaChip(getProfileOrWarn());
      // вкладка «Для тебя» требует пересчёта: оценённый фильм выбывает из списка
      if (App.currentTab === 'recs') renderRecs();
      // профиль мог измениться — обновим радар, если виден
      if (App.currentTab === 'profile') renderProfile();
      if (App.modalMovieId === movieId) fillFilmModal(movieId);
    } catch (ex) {
      showToast(ex.message, 'warn');
    }
  }

  /** Перерисовывает бейджи «оценено N» на карточках фильма
   *  без пересоздания самих карточек. Бейдж кладётся в фиксированный
   *  слот .fc-rated-slot — макет не прыгает. Заодно обновляет aria-label
   *  строк в «Мои оценки», чтобы скринридер говорил актуальную оценку. */
  function updateRatedBadges(movieId, value) {
    document.querySelectorAll('.film-card').forEach(function (card) {
      const stars = card.querySelector('.stars[data-movie="' + movieId + '"]');
      if (!stars) return;
      const foot = stars.parentElement;
      let slot = card.querySelector('.fc-rated-slot');
      if (!slot) {
        // на случай старой разметки без слота — создадим его
        slot = document.createElement('span');
        slot.className = 'fc-rated-slot';
        foot.appendChild(slot);
      }
      slot.innerHTML = '';
      if (value > 0) {
        const badge = document.createElement('span');
        badge.className = 'fc-rated-badge';
        badge.innerHTML = '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.8-5.4 2.8 1-6.1L3.2 9.5l6.1-.9z"/></svg>' + value;
        slot.appendChild(badge);
      }
    });
    // обновим aria-label строк «Мои оценки»
    document.querySelectorAll('.rating-row[data-movie="' + movieId + '"]').forEach(function (row) {
      const titleEl = row.querySelector('.rr-title');
      if (titleEl) {
        const t = titleEl.textContent || '';
        row.setAttribute('aria-label', t + ', оценка ' + value + ', открыть карточку');
      }
    });
  }

  function clearRating(movieId) {
    CP.Store.updateUser(App.user.id, function (u) { delete u.ratings[movieId]; });
    App.user = CP.Store.findUser(App.user.id);
    showToast('Оценка убрана');
    updateStarsVisuals(movieId, 0);
    updateRatedBadges(movieId, 0);
    renderLambdaChip(getProfileOrWarn());
    if (App.currentTab === 'recs') renderRecs();
    if (App.currentTab === 'ratings') renderRatings();
    if (App.currentTab === 'profile') renderProfile();
    fillFilmModal(movieId);
  }

  function setFeedback(movieId, type) {
    CP.Store.updateUser(App.user.id, function (u) {
      if (u.feedback[movieId] === type) delete u.feedback[movieId];
      else u.feedback[movieId] = type;
    });
    App.user = CP.Store.findUser(App.user.id);
    fillFilmModal(movieId);
    if (App.currentTab === 'recs') renderRecs();
    const cur = App.user.feedback[movieId];
    if (cur === 'notInterested') showToast('Уберём этот фильм из рекомендаций', 'warn');
    if (cur === 'interested') showToast('Спасибо — учтём в подборе');
  }

  // ---------- каталог ----------
  function renderCatalog() {
    const query = (el('catalog-search').value || '').trim().toLowerCase();
    const list = CP.MOVIES.filter(function (m) {
      return !query || m.title.toLowerCase().indexOf(query) !== -1 || m.orig.toLowerCase().indexOf(query) !== -1;
    });
    el('catalog-count').textContent = CP.MOVIES.length + ' фильмов · тестовые данные для разработки';
    const grid = el('catalog-grid');
    grid.innerHTML = '';
    list.forEach(function (movie) {
      grid.appendChild(renderFilmCard(movie, {}));
    });
    el('catalog-empty').hidden = list.length > 0;
  }

  // ---------- мои оценки ----------
  function renderRatings() {
    const list = el('ratings-list');
    list.innerHTML = '';
    // Сортировка стабильна: по времени ПЕРВОЙ оценки (firstRatedAt),
    // а не updatedAt — переоценка не уносит фильм в начало списка.
    const entries = Object.keys(App.user.ratings)
      .map(function (movieId) {
        const movie = byId(CP.MOVIES, movieId);
        return movie ? { movie: movie, rating: App.user.ratings[movieId] } : null;
      })
      .filter(Boolean)
      .sort(function (a, b) {
        const ta = a.rating.firstRatedAt || a.rating.updatedAt;
        const tb = b.rating.firstRatedAt || b.rating.updatedAt;
        if (ta < tb) return -1;
        if (ta > tb) return 1;
        return 0;
      });

    el('ratings-count').textContent = 'Оценил ' + entries.length + ' из ' + CP.MOVIES.length + ' фильмов';
    const empty = el('ratings-empty');
    if (!entries.length) {
      empty.hidden = false;
      empty.innerHTML = 'Пока нет оценок. Открой карточку фильма и поставь первую — профиль сразу станет точнее.';
    } else {
      empty.hidden = true;
    }

    entries.forEach(function (entry) {
      const row = document.createElement('div');
      row.className = 'rating-row';
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('data-movie', entry.movie.id);
      row.setAttribute('aria-label', entry.movie.title + ', оценка ' + entry.rating.value + ', открыть карточку');
      row.innerHTML = '<div class="rr-main"><div class="rr-title">' + esc(entry.movie.title) + '</div>' +
        '<div class="rr-meta">' + esc(entry.movie.orig) + ' · ' + entry.movie.year + '</div></div>' +
        '<div class="stars stars-sm" data-movie="' + entry.movie.id + '"></div>';
      list.appendChild(row);
      renderStars(row.querySelector('.stars'), entry.movie.id, entry.rating.value);
      row.addEventListener('click', function () { openFilmModal(entry.movie.id); });
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openFilmModal(entry.movie.id); }
      });
    });
  }

  // ---------- профиль ----------
  function renderProfile() {
    const user = App.user;
    const initial = user.name.charAt(0).toUpperCase();
    const created = new Date(user.createdAt).toLocaleDateString('ru-RU');
    el('profile-user').innerHTML =
      '<div class="profile-avatar">' + esc(initial) + '</div>' +
      '<div class="profile-user-info"><b>' + esc(user.name) + '</b>' +
      '<span>' + esc(user.ageCategory) + ' · в системе с ' + created + '</span></div>';

    const profile = getProfileOrWarn();
    if (!profile) return;

    // Радар обновляется при каждом заходе на вкладку и при каждой оценке
    // (вызывается из setRating, если мы на профиле) — с плавным морфингом
    // от прежних значений к новым, чтобы изменения были хорошо видны.
    CP.renderTasteRadar(el('radar-box'), profile.profile);

    // Сильнейшие характеристики итогового профиля — простыми словами
    const top = CP.Domain.DIMENSIONS
      .map(function (d, i) { return { name: d.name, value: profile.profile[i] }; })
      .sort(function (a, b) { return b.value - a.value; })
      .slice(0, 3);
    el('profile-top-dims').textContent = 'Тебе ближе всего: ' +
      top.map(function (t) { return t.name; }).join(', ') + '.';

    // баланс анкеты/оценок — простой текст без формул
    const qPct = Math.round(profile.lambda * 100);
    el('lambda-part-q').style.width = qPct + '%';
    el('lambda-part-h').style.width = (100 - qPct) + '%';
    el('lambda-q-val').textContent = qPct + '%';
    el('lambda-h-val').textContent = (100 - qPct) + '%';
    el('lambda-note').textContent = profile.nEff === 0
      ? 'Пока профиль строится только по анкете. Поставь первые оценки — и их влияние начнёт расти.'
      : 'Ставь больше оценок — их вес в профиле будет расти, а анкеты — уменьшаться.';
  }

  // ---------- модалка фильма ----------
  function openFilmModal(movieId) {
    App.modalMovieId = movieId;
    fillFilmModal(movieId);
    el('film-modal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeFilmModal() {
    el('film-modal').hidden = true;
    App.modalMovieId = null;
    document.body.style.overflow = '';
  }

  function fillFilmModal(movieId) {
    const movie = byId(CP.MOVIES, movieId);
    if (!movie) return;
    const profile = getProfileOrWarn();
    const similarity = profile ? CP.Domain.cosineSimilarity(profile.profile, movie.vector) : null;
    const pct = similarity === null ? 0 : Math.max(0, Math.round(similarity * 100));

    el('fm-title').textContent = movie.title;
    el('fm-meta').textContent = movie.orig + ' · ' + movie.year;
    el('fm-genres').innerHTML = movie.genres.map(function (g) { return '<span class="chip">' + esc(g) + '</span>'; }).join('');
    el('fm-desc').textContent = movie.desc;

    // постер в шапке модалки
    const posterBox = el('fm-poster');
    if (movie.posterUrl) {
      posterBox.className = 'fm-poster';
      posterBox.style.backgroundImage = "url('" + movie.posterUrl + "')";
      posterBox.innerHTML = '<img src="' + esc(movie.posterUrl) + '" alt="Постер фильма ' + esc(movie.title) + '">';
    } else {
      posterBox.className = 'fm-poster fm-poster-fallback';
      posterBox.style.backgroundImage = '';
      posterBox.innerHTML = '<span class="fm-poster-initials">' + esc(movie.title.charAt(0)) + '</span>';
    }

    const ring = el('fm-ring');
    ring.style.setProperty('--p', pct);
    el('fm-match').textContent = pct + '%';
    ring.title = similarity === null ? 'Пройди анкету, чтобы увидеть совпадение' : 'Совпадение с твоим вкусом: ' + similarity.toFixed(3);

    // объяснение «почему тебе»
    const reasons = profile ? CP.Domain.explainRecommendation(profile.profile, movie.vector) : [];
    const rWrap = el('fm-reasons');
    if (reasons.length) {
      rWrap.innerHTML = '<span class="fc-reasons-label">Совпадает:</span>' +
        reasons.map(function (r) { return '<span class="chip chip-reason">' + esc(r.short) + ' ↑</span>'; }).join('');
    } else {
      rWrap.innerHTML = '<span class="fc-reasons-label">Близок к твоему вкусу по общей атмосфере</span>';
    }

    // 10 характеристик полосками
    const bars = el('fm-bars');
    bars.innerHTML = '';
    CP.Domain.DIMENSIONS.forEach(function (d, i) {
      const v = movie.vector[i];
      const row = document.createElement('div');
      row.className = 'fbar';
      row.innerHTML = '<span class="fbar-label">' + esc(d.name) + '</span>' +
        '<div class="fbar-track"><div class="fbar-fill" style="width:' + Math.round(v * 100) + '%"></div></div>' +
        '<span class="fbar-val">' + v.toFixed(2) + '</span>';
      bars.appendChild(row);
    });

    // оценка: при переоценке звёзды обновляются на месте, не пересоздаются
    // — иначе CSS-анимация «дёргается» и звёзды визуально пропадают на кадр.
    const rating = App.user.ratings[movieId];
    const starsBox = el('fm-stars');
    if (!starsBox.dataset.movie || starsBox.dataset.movie !== String(movieId) || starsBox.childElementCount === 0) {
      // первый показ модалки для этого фильма — строим звёзды
      renderStars(starsBox, movieId, rating ? rating.value : 0);
    } else {
      // модалка уже открыта на этом фильме — обновим визуал без пересоздания
      updateStarsVisuals(movieId, rating ? rating.value : 0);
    }
    el('fm-clear-rating').hidden = !rating;

    // фидбек — только если функция включена
    const fbSection = el('fm-feedback-section');
    fbSection.hidden = !CP.FEATURES.feedback;
    if (CP.FEATURES.feedback) {
      const fb = App.user.feedback[movieId];
      el('fb-interested').classList.toggle('is-active', fb === 'interested');
      el('fb-not-interested').classList.toggle('is-active', fb === 'notInterested');
      el('fm-feedback-note').textContent =
        fb === 'notInterested' ? 'Фильм исключён из рекомендаций.' :
        fb === 'interested' ? 'Отметка учтена при подборе.' :
        'Фидбек — экспериментальная функция, статус в MVP не утверждён.';
    }
  }

  // ---------- init ----------
  function init() {
    initRegister();

    // лого в шапке: всегда возвращает на главную
    el('brand-landing').addEventListener('click', function () {
      // уже на лендинге — просто скролл наверх
      global.scrollTo({ top: 0, behavior: 'smooth' });
    });
    el('brand-app').addEventListener('click', function () {
      // в приложении «главная» = вкладка «Для тебя»
      switchTab('recs');
      global.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // кнопка «Войти» на лендинге: показывает список существующих аккаунтов
    el('btn-login').addEventListener('click', function () {
      const wrap = el('existing-users');
      wrap.dataset.expanded = wrap.dataset.expanded === '1' ? '0' : '1';
      renderLanding();
    });

    // анкета
    el('btn-quiz-prev').addEventListener('click', function () {
      if (App.quizIndex > 0) { App.quizIndex--; renderQuiz(); }
    });
    el('btn-quiz-next').addEventListener('click', function () {
      if (App.quizIndex < CP.QUESTIONNAIRE.length - 1) { App.quizIndex++; renderQuiz(); }
      else finishQuiz();
    });
    el('btn-quiz-abort').addEventListener('click', function () {
      askConfirm('Прервать анкету? Ответы этого захода не сохранятся.', 'Прервать', function () {
        closeConfirm();
        App.user = null;
        CP.Store.setSession(null);
        renderLanding();
        showView('view-landing');
      });
    });

    // вкладки (верхние и нижние)
    document.querySelectorAll('.tab, .bottom-tab').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });
    el('btn-show-more').addEventListener('click', function () {
      App.recsShown += PAGE_SIZE;
      renderRecs();
    });
    el('catalog-search').addEventListener('input', renderCatalog);

    // профиль: управление
    el('btn-retake-quiz').addEventListener('click', function () {
      askConfirm('Пройти анкету заново? Текущий профиль будет пересчитан, оценки останутся.', 'Пройти заново', function () {
        closeConfirm();
        startQuiz();
        showView('view-quiz');
      });
    });
    el('btn-reset-ratings').addEventListener('click', function () {
      askConfirm('Сбросить все оценки и отметки «не интересно»? Профиль вернётся к состоянию анкеты.', 'Сбросить', function () {
        closeConfirm();
        CP.Store.updateUser(App.user.id, function (u) {
          u.ratings = {};
          u.feedback = {};
        });
        App.user = CP.Store.findUser(App.user.id);
        App.recsShown = PAGE_SIZE;
        showToast('Оценки сброшены');
        switchTab('recs');
      });
    });
    el('btn-logout').addEventListener('click', logout);
    el('btn-logout-2').addEventListener('click', logout);

    function logout() {
      CP.Store.setSession(null);
      App.user = null;
      renderLanding();
      showView('view-landing');
    }

    // модалка фильма: клик по бэкдропу ИЛИ по крестику закрывает.
    // Используем closest — клик на SVG-иконку внутри кнопки тоже сработает.
    el('film-modal').addEventListener('click', function (e) {
      const closer = e.target.closest('[data-close-modal]');
      if (closer) closeFilmModal();
    });
    el('fm-clear-rating').addEventListener('click', function () {
      if (App.modalMovieId) clearRating(App.modalMovieId);
    });
    el('fb-interested').addEventListener('click', function () {
      if (App.modalMovieId) setFeedback(App.modalMovieId, 'interested');
    });
    el('fb-not-interested').addEventListener('click', function () {
      if (App.modalMovieId) setFeedback(App.modalMovieId, 'notInterested');
    });

    // модалка подтверждения — такая же логика с closest
    el('confirm-modal').addEventListener('click', function (e) {
      const closer = e.target.closest('[data-close-confirm]');
      if (closer) closeConfirm();
    });
    el('confirm-cancel').addEventListener('click', closeConfirm);
    el('confirm-ok').addEventListener('click', function () {
      if (App.confirmHandler) App.confirmHandler();
    });

    // Esc закрывает модалки
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!el('film-modal').hidden) closeFilmModal();
      else if (!el('confirm-modal').hidden) closeConfirm();
    });

    route();
  }

  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis);
