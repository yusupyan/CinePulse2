/* ============================================================
 * CinePulse — Presentation: оркестрация интерфейса
 *
 * НАЗНАЧЕНИЕ: связывает доменные сервисы (js/domain), модуль
 * авторизации (js/auth.js) и репозиторий Supabase (js/store.js)
 * с экранами. Математика рекомендаций здесь НЕ дублируется —
 * только вызовы CP.Domain, CP.Auth, CP.Store и рендер DOM.
 *
 * Сценарий: регистрация по email+пароль → анкета 12 кадров →
 * профиль → оценки 1–5 → пересчёт профиля → рекомендации
 * (top-N, без уже оценённых фильмов) → фидбек.
 *
 * Все обращения к Store — асинхронные (Promise), потому что
 * данные хранятся в Supabase и ходят по сети.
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
    recsMode: 'new',     // 'new' | 'rewatch' — режим вкладки «Для тебя»
    recsAllRated: [],    // кеш оценённых фильмов для режима «Смотреть ещё раз»
    modalMovieId: null,
    confirmHandler: null,
    toastTimer: null,
    authUnsub: null,      // подписка на изменения сессии
    sentinelObserver: null  // IntersectionObserver для бесконечной ленты
  };

  // ---------- тост и подтверждение ----------
  function showToast(text, tone) {
    const t = el('toast');
    t.className = 'toast' + (tone === 'warn' ? ' is-warn' : '') + (tone === 'loading' ? ' is-loading' : '');
    t.innerHTML = '<span class="pulse-dot"></span>' + esc(text);
    t.hidden = false;
    clearTimeout(App.toastTimer);
    if (tone !== 'loading') {
      App.toastTimer = setTimeout(function () { t.hidden = true; }, 2800);
    }
  }
  function hideToast() { el('toast').hidden = true; }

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
  // Полноэкранные виды: landing, quiz, app
  // Модальные виды: register, login (показываются поверх landing)
  function showView(name) {
    // Полноэкранные виды — скрываем все, показываем нужный
    ['view-landing', 'view-quiz', 'view-app'].forEach(function (id) {
      el(id).hidden = (id !== name);
    });
    // Закрываем все модалки при смене полноэкранного вида
    el('view-register').hidden = true;
    el('view-login').hidden = true;
    global.scrollTo(0, 0);
  }

  /** Показать модальное окно регистрации/входа поверх лендинга */
  function showAuthModal(modalId) {
    // Убедимся, что лендинг виден под модалкой
    el('view-landing').hidden = false;
    el('view-quiz').hidden = true;
    el('view-app').hidden = true;
    // Закрываем другую модалку
    el('view-register').hidden = (modalId !== 'view-register');
    el('view-login').hidden = (modalId !== 'view-login');
  }

  /** Закрыть все модальные окна авторизации */
  function closeAuthModals() {
    el('view-register').hidden = true;
    el('view-login').hidden = true;
  }

  /** Главная точка входа в роутинг: решает, какой экран показать. */
  async function route() {
    // Если Supabase не сконфигурирован — показываем заглушку
    if (!CP.Supa.ready) {
      const msg = CP.Supa.error || 'Supabase не инициализирован.';
      el('landing-supabase-error').textContent = msg;
      el('landing-supabase-error').hidden = false;
      el('btn-start').disabled = true;
      el('btn-login').disabled = true;
      renderLanding();
      showView('view-landing');
      return;
    }
    el('landing-supabase-error').hidden = true;
    el('btn-start').disabled = false;
    el('btn-login').disabled = false;

    // Текущая сессия
    const sess = await CP.Auth.getSession();
    if (!sess) {
      App.user = null;
      renderLanding();
      showView('view-landing');
      return;
    }

    // Загружаем полные данные пользователя
    try {
      const user = await CP.Store.loadCurrentUser();
      if (!user) {
        // Профиль ещё не создался (триггер задержался) — выходим
        await CP.Auth.signOut();
        App.user = null;
        renderLanding();
        showView('view-landing');
        return;
      }
      App.user = user;
      if (!user.questionnaire) {
        startQuiz();
        showView('view-quiz');
        return;
      }
      App.currentTab = 'recs';
      App.recsShown = PAGE_SIZE;
      switchTab('recs');
      showView('view-app');
    } catch (e) {
      console.error('[CinePulse] route error:', e);
      showToast('Ошибка загрузки профиля: ' + e.message, 'warn');
      await CP.Auth.signOut();
      App.user = null;
      renderLanding();
      showView('view-landing');
    }
  }

  // ---------- лендинг ----------
  function renderLanding() {
    // Кнопка «Войти» всегда видна теперь — вход по email+паролю
    const btnLogin = el('btn-login');
    btnLogin.hidden = false;
    btnLogin.textContent = 'Войти';
    // Прячем старый блок выбора существующих аккаунтов — он был для localStorage
    el('existing-users').hidden = true;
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
      showAuthModal('view-register');
      el('reg-email').focus();
    });

    el('btn-register-back').addEventListener('click', function () {
      closeAuthModals();
    });

    // Ссылка «Уже есть аккаунт? Войти» — переход на модалку входа
    el('link-to-login').addEventListener('click', function () {
      el('login-form').reset();
      el('login-error').hidden = true;
      showAuthModal('view-login');
      el('login-email').focus();
    });

    el('register-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      const err = el('register-error');
      const btn = e.target.querySelector('button[type="submit"]');
      const email = el('reg-email').value;
      const password = el('reg-password').value;
      const password2 = el('reg-password2').value;
      const name = el('reg-name').value.trim();
      const age = el('reg-age').value;
      const consent = el('reg-consent').checked;

      // валидация до отправки на сервер
      if (password !== password2) {
        err.textContent = 'Пароли не совпадают — проверьте ввод.';
        err.hidden = false;
        return;
      }
      if (!consent) {
        err.textContent = 'Нужно согласие на обработку персональных данных.';
        err.hidden = false;
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Создаём аккаунт…';
      err.hidden = true;

      try {
        // 1. Регистрируемся в Supabase auth
        await CP.Auth.signUp({ email: email, password: password, name: name, ageCategory: age });
        // 2. Загружаем профиль (триггер БД уже создал строку в profiles)
        const user = await CP.Store.loadCurrentUser();
        if (!user) throw new Error('Профиль не создался — попробуйте войти вручную');
        App.user = user;
        startQuiz();
        showView('view-quiz');
        showToast('Аккаунт создан — пройди короткую анкету');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Создать и пройти анкету';
      }
    });

    // Переключатели видимости пароля (иконка глаза)
    document.querySelectorAll('.password-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const targetId = btn.dataset.target;
        const input = el(targetId);
        if (!input) return;
        const eyeIcon = btn.querySelector('.eye-icon');
        const eyeOffIcon = btn.querySelector('.eye-off-icon');
        if (input.type === 'password') {
          input.type = 'text';
          if (eyeIcon) eyeIcon.style.display = 'none';
          if (eyeOffIcon) eyeOffIcon.style.display = '';
          btn.setAttribute('aria-label', 'Скрыть пароль');
        } else {
          input.type = 'password';
          if (eyeIcon) eyeIcon.style.display = '';
          if (eyeOffIcon) eyeOffIcon.style.display = 'none';
          btn.setAttribute('aria-label', 'Показать пароль');
        }
      });
    });
  }

  // ---------- вход ----------
  function initLogin() {
    el('btn-login').addEventListener('click', function () {
      el('login-form').reset();
      el('login-error').hidden = true;
      showAuthModal('view-login');
      el('login-email').focus();
    });

    el('btn-login-back').addEventListener('click', function () {
      closeAuthModals();
    });

    // Ссылка «Нет аккаунта? Зарегистрируйся»
    el('link-to-register').addEventListener('click', function () {
      el('register-form').reset();
      el('register-error').hidden = true;
      showAuthModal('view-register');
      el('reg-email').focus();
    });

    el('login-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      const err = el('login-error');
      const btn = e.target.querySelector('button[type="submit"]');
      const email = el('login-email').value;
      const password = el('login-password').value;

      btn.disabled = true;
      btn.textContent = 'Входим…';
      err.hidden = true;

      try {
        await CP.Auth.signIn({ email: email, password: password });
        const user = await CP.Store.loadCurrentUser();
        if (!user) throw new Error('Профиль не найден — обратитесь к администратору');
        App.user = user;
        if (!user.questionnaire) {
          startQuiz();
          showView('view-quiz');
        } else {
          App.currentTab = 'recs';
          App.recsShown = PAGE_SIZE;
          switchTab('recs');
          showView('view-app');
        }
        showToast('С возвращением, ' + user.name);
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Войти';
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

  /** Завершение анкеты: построить вектор и сохранить в БД. */
  async function finishQuiz() {
    const answers = CP.QUESTIONNAIRE.map(function (q) {
      return { id: q.id, value: App.quizAnswers[q.id] };
    });
    const finishBtn = el('btn-quiz-next');
    finishBtn.disabled = true;
    finishBtn.textContent = 'Сохраняем…';
    try {
      const vector = CP.Domain.PreferenceProfileBuilder.build(answers);
      await CP.Store.saveQuestionnaire(App.user.id, answers, vector);
      // перезагрузим пользователя, чтобы questionnaire подтянулся
      App.user = await CP.Store.loadCurrentUser();
      App.currentTab = 'recs';
      App.recsShown = PAGE_SIZE;
      switchTab('recs');
      showView('view-app');
      showToast('Профиль сформирован — вот первые совпадения');
    } catch (ex) {
      console.error(ex);
      showToast('Не удалось сохранить анкету: ' + ex.message, 'warn');
      finishBtn.disabled = false;
      finishBtn.innerHTML = 'Завершить анкету <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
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
  /** Режим «Новые» — показывает неоценённые рекомендации.
   *  Режим «Смотреть ещё раз» — показывает оценённые фильмы, отсортированные по оценке. */
  function renderRecs() {
    const profile = getProfileOrWarn();
    renderLambdaChip(profile);
    el('recs-user-name').textContent = ', ' + App.user.name;

    const rated = {};
    Object.keys(App.user.ratings).forEach(function (movieId) {
      rated[movieId] = App.user.ratings[movieId].value;
    });

    // Get recs filters
    var recsFilters = {
      mood: el('recs-filter-mood') ? el('recs-filter-mood').value : '',
      year: el('recs-filter-year') ? el('recs-filter-year').value : '',
      genre: el('recs-filter-genre') ? el('recs-filter-genre').value : '',
      director: el('recs-filter-director') ? el('recs-filter-director').value : '',
      actor: el('recs-filter-actor') ? el('recs-filter-actor').value : '',
      country: el('recs-filter-country') ? el('recs-filter-country').value : ''
    };
    var hasRecsFilters = recsFilters.mood || recsFilters.year || recsFilters.genre || recsFilters.director || recsFilters.actor || recsFilters.country;

    const grid = el('recs-grid');
    grid.innerHTML = '';

    if (App.recsMode === 'rewatch') {
      // Режим «Смотреть ещё раз»: показываем только оценённые фильмы
      var recsSearchQuery = (el('recs-search') && el('recs-search').value || '').trim().toLowerCase();
      var ratedFilms = Object.keys(App.user.ratings)
        .map(function (movieId) {
          var movie = byId(CP.MOVIES, movieId);
          if (!movie) return null;
          // Filter by search query
          if (recsSearchQuery) {
            var title = (movie.title || '').toLowerCase();
            var orig = (movie.orig || '').toLowerCase();
            if (title.indexOf(recsSearchQuery) === -1 && orig.indexOf(recsSearchQuery) === -1) return null;
          }
          var profile2 = profile ? profile : null;
          var sim = profile2 ? CP.Domain.cosineSimilarity(profile2.profile, movie.vector) : 0;
          return {
            movie: movie,
            matchPercent: Math.max(0, Math.round(sim * 100)),
            reasons: profile2 ? CP.Domain.explainRecommendation(profile2.profile, movie.vector) : [],
            rating: App.user.ratings[movieId].value
          };
        })
        .filter(Boolean)
        .sort(function (a, b) { return b.rating - a.rating; }); // по оценке (высокие первыми)

      el('recs-note').textContent = 'Ты оценил(а) ' + ratedFilms.length + ' фильм(ов) — можно пересмотреть любимые';

      var slice = ratedFilms.slice(0, App.recsShown);
      slice.forEach(function (item) {
        grid.appendChild(renderFilmCard(item.movie, {
          ring: item.matchPercent,
          reasons: item.reasons
        }));
      });

      var empty = el('recs-empty');
      if (!slice.length) {
        empty.hidden = false;
        empty.innerHTML = 'Ты ещё не оценил ни одного фильма. Поставь звёзды в разделе «Новые фильмы» или в каталоге — и они появятся здесь для пересмотра.';
      } else {
        empty.hidden = true;
      }

      // Обновляем видимость сентинеля
      updateSentinelVisibility(slice.length < ratedFilms.length);
      return;
    }

    // Режим «Новые»: обычные рекомендации
    var recsSearchQuery2 = (el('recs-search') && el('recs-search').value || '').trim().toLowerCase();

    // If search query is active, filter the catalog instead of showing recommendations
    if (recsSearchQuery2) {
      var matching = CP.MOVIES.filter(function (m) {
        var title = (m.title || '').toLowerCase();
        var orig = (m.orig || '').toLowerCase();
        if (title.indexOf(recsSearchQuery2) === -1 && orig.indexOf(recsSearchQuery2) === -1) return false;
        if (hasRecsFilters && !matchesRecsFilters(m, recsFilters)) return false;
        return true;
      });
      var searchSlice = matching.slice(0, App.recsShown);
      el('recs-note').textContent = 'Найдено: ' + matching.length + ' фильм(ов)';
      searchSlice.forEach(function (movie) {
        var sim = profile ? CP.Domain.cosineSimilarity(profile.profile, movie.vector) : 0;
        var pct = Math.max(0, Math.round(sim * 100));
        var reasons = profile ? CP.Domain.explainRecommendation(profile.profile, movie.vector) : [];
        grid.appendChild(renderFilmCard(movie, { ring: pct, reasons: reasons }));
      });
      var searchEmpty = el('recs-empty');
      if (!searchSlice.length) {
        searchEmpty.hidden = false;
        searchEmpty.innerHTML = 'Ничего не найдено по запросу «' + esc(recsSearchQuery2) + '»';
      } else {
        searchEmpty.hidden = true;
      }
      updateSentinelVisibility(searchSlice.length < matching.length);
      return;
    }

    // If filters are active, filter all movies by match + show sorted by similarity
    if (hasRecsFilters) {
      var filtered = CP.MOVIES.filter(function (m) {
        if (rated[m.id] !== undefined) return false; // exclude rated
        if (CP.FEATURES.feedback && App.user.feedback[m.id] === 'notInterested') return false;
        return matchesRecsFilters(m, recsFilters);
      });
      // Sort by similarity to profile
      filtered.sort(function (a, b) {
        var sa = profile ? CP.Domain.cosineSimilarity(profile.profile, a.vector) : 0;
        var sb = profile ? CP.Domain.cosineSimilarity(profile.profile, b.vector) : 0;
        return sb - sa;
      });
      var filtSlice = filtered.slice(0, App.recsShown);
      el('recs-note').textContent = 'Подобрано: ' + filtered.length + ' фильм(ов) по фильтрам';
      filtSlice.forEach(function (movie) {
        var sim = profile ? CP.Domain.cosineSimilarity(profile.profile, movie.vector) : 0;
        var pct = Math.max(0, Math.round(sim * 100));
        var reasons = profile ? CP.Domain.explainRecommendation(profile.profile, movie.vector) : [];
        grid.appendChild(renderFilmCard(movie, { ring: pct, reasons: reasons }));
      });
      var filtEmpty = el('recs-empty');
      if (!filtSlice.length) {
        filtEmpty.hidden = false;
        filtEmpty.innerHTML = 'Нет фильмов по выбранным фильтрам. Попробуйте изменить условия.';
      } else {
        filtEmpty.hidden = true;
      }
      updateSentinelVisibility(filtSlice.length < filtered.length);
      return;
    }

    var result = CP.Domain.RecommendationGenerator.generate(profile.profile, CP.MOVIES, {
      ratingsByMovie: rated,
      excludedByMovie: CP.FEATURES.feedback ? App.user.feedback : {},
      topN: App.recsShown
    });

    el('recs-note').textContent = 'Оценил(а) ' + ratedCount() + ' из ' + CP.MOVIES.length + ' фильмов';

    result.items.forEach(function (item) {
      grid.appendChild(renderFilmCard(item.movie, {
        ring: item.matchPercent,
        reasons: item.reasons
      }));
    });

    var empty = el('recs-empty');
    if (!result.items.length) {
      empty.hidden = false;
      empty.innerHTML = ratedCount() >= CP.MOVIES.length
        ? 'Ты оценил(а) весь каталог — впечатляющая скорость. Сбрось часть оценок в профиле, чтобы увидеть новые рекомендации.'
        : 'Подходящих фильмов не нашлось: возможно, остальные отмечены «не интересно». Сними метки в карточках фильмов каталога.';
    } else {
      empty.hidden = true;
    }

    // Обновляем видимость сентинеля: показываем, если есть ещё фильмы для подгрузки
    updateSentinelVisibility(result.items.length < result.totalCandidates);
  }

  /** Управляет видимостью сентинеля для бесконечной ленты.
   *  hasMore = true — есть ещё фильмы для подгрузки, наблюдаем сентинель.
   *  hasMore = false — больше грузить нечего, прячем сентинель. */
  function updateSentinelVisibility(hasMore) {
    var sentinel = el('recs-sentinel');
    if (!sentinel) return;
    if (hasMore) {
      sentinel.style.display = '';
      ensureSentinelObserver();
    } else {
      sentinel.style.display = 'none';
    }
  }

  /** Создаёт IntersectionObserver для бесконечной ленты, если его ещё нет. */
  function ensureSentinelObserver() {
    if (App.sentinelObserver) return;
    var sentinel = el('recs-sentinel');
    if (!sentinel) return;
    App.sentinelObserver = new IntersectionObserver(function (entries) {
      if (entries[0] && entries[0].isIntersecting) {
        App.recsShown += PAGE_SIZE;
        renderRecs();
      }
    }, { rootMargin: '200px' });
    App.sentinelObserver.observe(sentinel);
  }

  // ---------- карточка фильма ----------
  function renderFilmCard(movie, opts) {
    opts = opts || {};
    const card = document.createElement('article');
    card.className = 'film-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', 'Фильм ' + movie.title + ', открыть карточку');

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

  function updateStarsVisuals(movieId, value) {
    document.querySelectorAll('.stars[data-movie="' + movieId + '"]').forEach(function (c) {
      c.dataset.value = String(value);
      fillStars(c, value);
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

  function pulseLambda() {
    const chip = el('lambda-chip');
    chip.style.transform = 'scale(1.06)';
    setTimeout(function () { chip.style.transform = ''; }, 180);
  }

  /**
   * Сохранение оценки — асинхронное.
   * Оптимистично обновляем UI, потом сохраняем в БД.
   * ВАЖНО: в режиме «Для тебя» (новые) НЕ перерисовываем решетку —
   * карточка остаётся на месте, просто обновляется бейдж оценки.
   * Фильм будет исключён из рекомендаций при следующем заходе во вкладку.
   * В режиме «Смотреть ещё раз» — обновляем, т.к. сортировка по оценке.
   */
  async function setRating(movieId, value) {
    if (!App.user) return;
    // оптимистично: кладём оценку в локальный объект пользователя сразу
    const prev = App.user.ratings[movieId] || null;
    const now = new Date().toISOString();
    App.user.ratings[movieId] = {
      value: value,
      updatedAt: now,
      firstRatedAt: prev ? (prev.firstRatedAt || prev.updatedAt) : now
    };
    updateStarsVisuals(movieId, value);
    updateRatedBadges(movieId, value);
    pulseLambda();
    renderLambdaChip(getProfileOrWarn());
    // НЕ перерисовываем «Для тебя» в режиме «новые» — карточка остаётся на месте
    if (App.currentTab === 'recs' && App.recsMode === 'rewatch') renderRecs();
    if (App.currentTab === 'profile') renderProfile();
    if (App.modalMovieId === movieId) fillFilmModal(movieId);

    try {
      CP.Domain.RatingValue.validate(value);
      await CP.Store.setRating(App.user.id, movieId, value);
      showToast('Оценка ' + value + ' учтена — профиль обновлён');
    } catch (ex) {
      // откатываем
      if (prev) App.user.ratings[movieId] = prev;
      else delete App.user.ratings[movieId];
      updateStarsVisuals(movieId, prev ? prev.value : 0);
      updateRatedBadges(movieId, prev ? prev.value : 0);
      renderLambdaChip(getProfileOrWarn());
      if (App.currentTab === 'recs' && App.recsMode === 'rewatch') renderRecs();
      if (App.currentTab === 'profile') renderProfile();
      if (App.modalMovieId === movieId) fillFilmModal(movieId);
      showToast('Не удалось сохранить оценку: ' + ex.message, 'warn');
    }
  }

  function updateRatedBadges(movieId, value) {
    document.querySelectorAll('.film-card').forEach(function (card) {
      const stars = card.querySelector('.stars[data-movie="' + movieId + '"]');
      if (!stars) return;
      const foot = stars.parentElement;
      let slot = card.querySelector('.fc-rated-slot');
      if (!slot) {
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
    document.querySelectorAll('.rating-row[data-movie="' + movieId + '"]').forEach(function (row) {
      const titleEl = row.querySelector('.rr-title');
      if (titleEl) {
        const t = titleEl.textContent || '';
        row.setAttribute('aria-label', t + ', оценка ' + value + ', открыть карточку');
      }
    });
  }

  /** Удаление оценки — асинхронное с откатом. */
  async function clearRating(movieId) {
    if (!App.user) return;
    const prev = App.user.ratings[movieId] || null;
    delete App.user.ratings[movieId];
    updateStarsVisuals(movieId, 0);
    updateRatedBadges(movieId, 0);
    renderLambdaChip(getProfileOrWarn());
    if (App.currentTab === 'recs' && App.recsMode === 'rewatch') renderRecs();
    if (App.currentTab === 'ratings') renderRatings();
    if (App.currentTab === 'profile') renderProfile();
    if (App.modalMovieId === movieId) fillFilmModal(movieId);
    try {
      await CP.Store.clearRating(App.user.id, movieId);
      showToast('Оценка убрана');
    } catch (ex) {
      if (prev) App.user.ratings[movieId] = prev;
      updateStarsVisuals(movieId, prev ? prev.value : 0);
      updateRatedBadges(movieId, prev ? prev.value : 0);
      renderLambdaChip(getProfileOrWarn());
      if (App.currentTab === 'recs' && App.recsMode === 'rewatch') renderRecs();
      if (App.currentTab === 'ratings') renderRatings();
      if (App.currentTab === 'profile') renderProfile();
      if (App.modalMovieId === movieId) fillFilmModal(movieId);
      showToast('Не удалось убрать оценку: ' + ex.message, 'warn');
    }
  }

  /** Переключение фидбека — асинхронное. */
  async function setFeedback(movieId, type) {
    if (!App.user) return;
    const prev = App.user.feedback[movieId] || null;
    if (prev === type) {
      delete App.user.feedback[movieId];
    } else {
      App.user.feedback[movieId] = type;
    }
    fillFilmModal(movieId);
    if (App.currentTab === 'recs') renderRecs();
    const cur = App.user.feedback[movieId];
    if (cur === 'notInterested') showToast('Уберём этот фильм из рекомендаций', 'warn');
    else if (cur === 'interested') showToast('Спасибо — учтём в подборе');

    try {
      if (cur) {
        await CP.Store.setFeedback(App.user.id, movieId, cur);
      } else {
        await CP.Store.clearFeedback(App.user.id, movieId);
      }
    } catch (ex) {
      // откат
      if (prev) App.user.feedback[movieId] = prev;
      else delete App.user.feedback[movieId];
      fillFilmModal(movieId);
      if (App.currentTab === 'recs') renderRecs();
      showToast('Не удалось сохранить фидбек: ' + ex.message, 'warn');
    }
  }

  // ---------- каталог ----------
  // Mood → vector dimension mapping for mood filter
  const MOOD_DIMS = {
    'joyful': { dims: [1, 7], minVal: 0.5 },   // comedy, positivity
    'sad': { dims: [0, 6], minVal: 0.5 },       // drama, melancholy
    'think': { dims: [9], minVal: 0.5 },        // contemplative
    'tense': { dims: [2, 5], minVal: 0.5 },     // thriller, tension
    'dark': { dims: [8], minVal: 0.5 },         // darkness
    'romantic': { dims: [4], minVal: 0.5 },     // romance
    'adrenaline': { dims: [5], minVal: 0.6 }    // tension (high)
  };

  /** Check if movie matches recs filters (mood, year, genre, director, actor) */
  function matchesRecsFilters(movie, f) {
    if (f.mood) {
      var moodDef = MOOD_DIMS[f.mood];
      if (moodDef && movie.vector) {
        var matches = false;
        for (var i = 0; i < moodDef.dims.length; i++) {
          if (movie.vector[moodDef.dims[i]] >= moodDef.minVal) { matches = true; break; }
        }
        if (!matches) return false;
      }
    }
    if (f.year) {
      var decade = parseInt(f.year.substring(0, 4));
      if (movie.year < decade || movie.year >= decade + 10) return false;
    }
    if (f.genre) {
      if (!movie.genres || movie.genres.indexOf(f.genre) === -1) return false;
    }
    if (f.director) {
      if (movie.director !== f.director) return false;
    }
    if (f.actor) {
      if (!movie.actors || movie.actors.indexOf(f.actor) === -1) return false;
    }
    if (f.country) {
      if (movie.country !== f.country) return false;
    }
    return true;
  }

  /** Populate filter dropdowns with available genres, directors, actors */
  function populateFilters() {
    // Genres
    const allGenres = new Set();
    CP.MOVIES.forEach(function (m) {
      (m.genres || []).forEach(function (g) { allGenres.add(g); });
    });
    const genreSelect = el('filter-genre');
    if (genreSelect) {
      Array.from(allGenres).sort().forEach(function (g) {
        const o = document.createElement('option');
        o.value = g; o.textContent = g;
        genreSelect.appendChild(o);
      });
    }

    // Directors
    const allDirectors = new Set();
    CP.MOVIES.forEach(function (m) {
      if (m.director) allDirectors.add(m.director);
    });
    const dirSelect = el('filter-director');
    if (dirSelect) {
      Array.from(allDirectors).sort().forEach(function (d) {
        const o = document.createElement('option');
        o.value = d; o.textContent = d;
        dirSelect.appendChild(o);
      });
    }

    // Actors
    const allActors = new Set();
    CP.MOVIES.forEach(function (m) {
      (m.actors || []).forEach(function (a) { if (a) allActors.add(a); });
    });
    const actorSelect = el('filter-actor');
    if (actorSelect) {
      Array.from(allActors).sort().forEach(function (a) {
        const o = document.createElement('option');
        o.value = a; o.textContent = a;
        actorSelect.appendChild(o);
      });
    }

    // Populate country filter
    const allCountries = new Set();
    CP.MOVIES.forEach(function (m) { if (m.country) allCountries.add(m.country); });
    const countrySelect = el('filter-country');
    if (countrySelect) {
      Array.from(allCountries).sort().forEach(function (c) {
        const o = document.createElement('option');
        o.value = c; o.textContent = c;
        countrySelect.appendChild(o);
      });
    }
  }

  function getCatalogFilters() {
    return {
      query: (el('catalog-search') && el('catalog-search').value || '').trim().toLowerCase(),
      mood: el('filter-mood') ? el('filter-mood').value : '',
      year: el('filter-year') ? el('filter-year').value : '',
      genre: el('filter-genre') ? el('filter-genre').value : '',
      director: el('filter-director') ? el('filter-director').value : '',
      actor: el('filter-actor') ? el('filter-actor').value : '',
      country: el('filter-country') ? el('filter-country').value : ''
    };
  }

  function matchesFilters(movie, f) {
    // Search query
    if (f.query) {
      var title = (movie.title || '').toLowerCase();
      var orig = (movie.orig || '').toLowerCase();
      if (title.indexOf(f.query) === -1 && orig.indexOf(f.query) === -1) return false;
    }
    // Mood filter
    if (f.mood) {
      var moodDef = MOOD_DIMS[f.mood];
      if (moodDef && movie.vector) {
        var matches = false;
        for (var i = 0; i < moodDef.dims.length; i++) {
          if (movie.vector[moodDef.dims[i]] >= moodDef.minVal) { matches = true; break; }
        }
        if (!matches) return false;
      }
    }
    // Year filter
    if (f.year) {
      var decade = parseInt(f.year.substring(0, 4));
      if (movie.year < decade || movie.year >= decade + 10) return false;
    }
    // Genre filter
    if (f.genre) {
      if (!movie.genres || movie.genres.indexOf(f.genre) === -1) return false;
    }
    // Director filter
    if (f.director) {
      if (movie.director !== f.director) return false;
    }
    // Actor filter
    if (f.actor) {
      if (!movie.actors || movie.actors.indexOf(f.actor) === -1) return false;
    }
    if (f.country) {
      if (movie.country !== f.country) return false;
    }
    return true;
  }

  function renderCatalog() {
    var f = getCatalogFilters();
    var list = CP.MOVIES.filter(function (m) { return matchesFilters(m, f); });
    el('catalog-count').textContent = list.length + ' из ' + CP.MOVIES.length + ' фильмов';
    var grid = el('catalog-grid');
    grid.innerHTML = '';
    list.forEach(function (movie) {
      grid.appendChild(renderFilmCard(movie, {}));
    });
    el('catalog-empty').hidden = list.length > 0;
    if (list.length === 0) {
      el('catalog-empty').textContent = 'Ничего не найдено. Попробуйте другие фильтры.';
    }
  }

  // ---------- мои оценки ----------
  function renderRatings() {
    const list = el('ratings-list');
    list.innerHTML = '';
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
      '<span>' + esc(user.ageCategory) + ' · в системе с ' + created + '</span>' +
      (user.email ? '<span class="profile-email">' + esc(user.email) + '</span>' : '') + '</div>';

    const profile = getProfileOrWarn();
    if (!profile) return;

    CP.renderTasteRadar(el('radar-box'), profile.profile);

    const top = CP.Domain.DIMENSIONS
      .map(function (d, i) { return { name: d.name, value: profile.profile[i] }; })
      .sort(function (a, b) { return b.value - a.value; })
      .slice(0, 3);
    el('profile-top-dims').textContent = 'Тебе ближе всего: ' +
      top.map(function (t) { return t.name; }).join(', ') + '.';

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

    // Режиссёр, актёры и страна
    var creditsHtml = '';
    if (movie.director) {
      creditsHtml += '<div class="fm-credit-row"><span class="fm-credit-label">Режиссёр:</span> <span class="fm-credit-value">' + esc(movie.director) + '</span></div>';
    }
    if (movie.actors && movie.actors.length) {
      creditsHtml += '<div class="fm-credit-row"><span class="fm-credit-label">В ролях:</span> <span class="fm-credit-value">' + movie.actors.map(function(a) { return esc(a); }).join(', ') + '</span></div>';
    }
    if (movie.country) {
      creditsHtml += '<div class="fm-credit-row"><span class="fm-credit-label">Страна:</span> <span class="fm-credit-value">' + esc(movie.country) + '</span></div>';
    }
    el('fm-credits').innerHTML = creditsHtml;
    el('fm-genres').innerHTML = movie.genres.map(function (g) { return '<span class="chip">' + esc(g) + '</span>'; }).join('');
    el('fm-desc').textContent = movie.desc;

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

    const reasons = profile ? CP.Domain.explainRecommendation(profile.profile, movie.vector) : [];
    const rWrap = el('fm-reasons');
    if (reasons.length) {
      rWrap.innerHTML = '<span class="fc-reasons-label">Совпадает:</span>' +
        reasons.map(function (r) { return '<span class="chip chip-reason">' + esc(r.short) + ' ↑</span>'; }).join('');
    } else {
      rWrap.innerHTML = '<span class="fc-reasons-label">Близок к твоему вкусу по общей атмосфере</span>';
    }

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

    const rating = App.user.ratings[movieId];
    const starsBox = el('fm-stars');
    if (!starsBox.dataset.movie || starsBox.dataset.movie !== String(movieId) || starsBox.childElementCount === 0) {
      renderStars(starsBox, movieId, rating ? rating.value : 0);
    } else {
      updateStarsVisuals(movieId, rating ? rating.value : 0);
    }
    el('fm-clear-rating').hidden = !rating;

    const fbSection = el('fm-feedback-section');
    fbSection.hidden = !CP.FEATURES.feedback;
    if (CP.FEATURES.feedback) {
      const fb = App.user.feedback[movieId];
      el('fb-interested').classList.toggle('is-active', fb === 'interested');
      el('fb-not-interested').classList.toggle('is-active', fb === 'notInterested');
      el('fm-feedback-note').textContent =
        fb === 'notInterested' ? 'Фильм исключён из рекомендаций.' :
        fb === 'interested' ? 'Отметка учтена при подборе.' :
        '';
    }
  }

  // ---------- выход ----------
  async function logout() {
    askConfirm('Вы уверены, что хотите выйти из аккаунта?', 'Выйти', async function () {
      closeConfirm();
      await CP.Auth.signOut();
      App.user = null;
      closeAuthModals();
      renderLanding();
      showView('view-landing');
      showToast('Вы вышли из аккаунта');
    });
  }

  // ---------- init ----------
  async function init() {
    initRegister();
    initLogin();

    el('brand-landing').addEventListener('click', function () {
      global.scrollTo({ top: 0, behavior: 'smooth' });
    });
    el('brand-app').addEventListener('click', function () {
      switchTab('recs');
      global.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // анкета
    el('btn-quiz-prev').addEventListener('click', function () {
      if (App.quizIndex > 0) { App.quizIndex--; renderQuiz(); }
    });
    el('btn-quiz-next').addEventListener('click', async function () {
      if (App.quizIndex < CP.QUESTIONNAIRE.length - 1) { App.quizIndex++; renderQuiz(); }
      else await finishQuiz();
    });
    el('btn-quiz-abort').addEventListener('click', function () {
      askConfirm('Прервать анкету? Ответы этого захода не сохранятся.', 'Прервать', async function () {
        closeConfirm();
        await logout();
      });
    });

    // вкладки
    document.querySelectorAll('.tab, .bottom-tab').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });
    // Кнопка btn-show-more удалена — бесконечная лента через IntersectionObserver
    el('catalog-search').addEventListener('input', renderCatalog);

    // Фильтры каталога
    ['filter-mood', 'filter-year', 'filter-genre', 'filter-director', 'filter-actor', 'filter-country'].forEach(function (fid) {
      var sel = el(fid);
      if (sel) sel.addEventListener('change', renderCatalog);
    });
    var filterReset = el('filter-reset');
    if (filterReset) {
      filterReset.addEventListener('click', function () {
        el('catalog-search').value = '';
        ['filter-mood', 'filter-year', 'filter-genre', 'filter-director', 'filter-actor', 'filter-country'].forEach(function (fid) {
          if (el(fid)) el(fid).value = '';
        });
        renderCatalog();
      });
    }

    // Поиск в рекомендациях
    var recsSearch = el('recs-search');
    if (recsSearch) {
      recsSearch.addEventListener('input', function () {
        App.recsShown = 5; // PAGE_SIZE
        renderRecs();
      });
    }

    // Заполняем фильтры при загрузке
    populateFilters();

    // Фильтры рекомендаций
    var recsGenreSelect = el('recs-filter-genre');
    if (recsGenreSelect) {
      var allGenres = new Set();
      CP.MOVIES.forEach(function (m) {
        (m.genres || []).forEach(function (g) { allGenres.add(g); });
      });
      Array.from(allGenres).sort().forEach(function (g) {
        var o = document.createElement('option');
        o.value = g; o.textContent = g;
        recsGenreSelect.appendChild(o);
      });
    }
    // Populate recs director filter
    var recsDirSelect = el('recs-filter-director');
    if (recsDirSelect) {
      var allDirs = new Set();
      CP.MOVIES.forEach(function (m) { if (m.director) allDirs.add(m.director); });
      Array.from(allDirs).sort().forEach(function (d) {
        var o = document.createElement('option');
        o.value = d; o.textContent = d;
        recsDirSelect.appendChild(o);
      });
    }
    // Populate recs actor filter
    var recsActorSelect = el('recs-filter-actor');
    if (recsActorSelect) {
      var allActors = new Set();
      CP.MOVIES.forEach(function (m) {
        (m.actors || []).forEach(function (a) { if (a) allActors.add(a); });
      });
      Array.from(allActors).sort().forEach(function (a) {
        var o = document.createElement('option');
        o.value = a; o.textContent = a;
        recsActorSelect.appendChild(o);
      });
    }
    // Populate recs country filter
    var recsCountrySelect = el('recs-filter-country');
    if (recsCountrySelect) {
      var allCountries = new Set();
      CP.MOVIES.forEach(function (m) { if (m.country) allCountries.add(m.country); });
      Array.from(allCountries).sort().forEach(function (c) {
        var o = document.createElement('option');
        o.value = c; o.textContent = c;
        recsCountrySelect.appendChild(o);
      });
    }
    ['recs-filter-mood', 'recs-filter-year', 'recs-filter-genre', 'recs-filter-director', 'recs-filter-actor', 'recs-filter-country'].forEach(function (fid) {
      var sel = el(fid);
      if (sel) sel.addEventListener('change', function () {
        App.recsShown = 5;
        renderRecs();
      });
    });
    var recsFilterReset = el('recs-filter-reset');
    if (recsFilterReset) {
      recsFilterReset.addEventListener('click', function () {
        ['recs-filter-mood', 'recs-filter-year', 'recs-filter-genre', 'recs-filter-director', 'recs-filter-actor', 'recs-filter-country'].forEach(function (fid) {
          if (el(fid)) el(fid).value = '';
        });
        if (el('recs-search')) el('recs-search').value = '';
        App.recsShown = 5;
        renderRecs();
      });
    }

    // Переключатель режима «Для тебя»: новые / смотреть ещё раз
    document.querySelectorAll('.recs-toggle-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        App.recsMode = btn.dataset.recsMode;
        App.recsShown = PAGE_SIZE;
        document.querySelectorAll('.recs-toggle-btn').forEach(function (b) {
          b.classList.toggle('is-active', b.dataset.recsMode === App.recsMode);
          b.setAttribute('aria-selected', String(b.dataset.recsMode === App.recsMode));
        });
        renderRecs();
      });
    });

    // Плавающая кнопка «наверх»
    var btnTop = el('btn-back-to-top');
    if (btnTop) {
      global.addEventListener('scroll', function () {
        btnTop.hidden = global.scrollY < 400;
      });
      btnTop.addEventListener('click', function () {
        global.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    // профиль: управление
    el('btn-retake-quiz').addEventListener('click', function () {
      askConfirm('Пройти анкету заново? Текущий профиль будет пересчитан, оценки останутся.', 'Пройти заново', async function () {
        closeConfirm();
        // Удаляем анкету, чтобы finishQuiz сделал чистый insert
        try { await CP.Store.deleteQuestionnaire(App.user.id); } catch (e) { console.warn(e); }
        // Локально убираем анкету, чтобы UI шёл в режим квиза
        if (App.user) App.user.questionnaire = null;
        startQuiz();
        showView('view-quiz');
      });
    });
    el('btn-reset-ratings').addEventListener('click', function () {
      askConfirm('Сбросить все оценки и отметки «не интересно»? Профиль вернётся к состоянию анкеты.', 'Сбросить', async function () {
        closeConfirm();
        try {
          await CP.Store.resetRatingsAndFeedback(App.user.id);
          App.user.ratings = {};
          App.user.feedback = {};
          App.recsShown = PAGE_SIZE;
          showToast('Оценки сброшены');
          switchTab('recs');
        } catch (ex) {
          showToast('Не удалось сбросить: ' + ex.message, 'warn');
        }
      });
    });
    el('btn-logout').addEventListener('click', logout);
    el('btn-logout-2').addEventListener('click', logout);

    // модалка фильма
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

    // модалка подтверждения
    el('confirm-modal').addEventListener('click', function (e) {
      const closer = e.target.closest('[data-close-confirm]');
      if (closer) closeConfirm();
    });
    el('confirm-cancel').addEventListener('click', closeConfirm);
    el('confirm-ok').addEventListener('click', function () {
      if (App.confirmHandler) App.confirmHandler();
    });

    // Клик по backdrop модалок авторизации — закрывает модалку
    document.querySelectorAll('[data-close-auth]').forEach(function (bd) {
      bd.addEventListener('click', function () {
        closeAuthModals();
      });
    });

    // Esc закрывает модалки
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!el('film-modal').hidden) closeFilmModal();
      else if (!el('confirm-modal').hidden) closeConfirm();
      else if (!el('view-register').hidden) closeAuthModals();
      else if (!el('view-login').hidden) closeAuthModals();
    });

    // Подписка на изменения сессии: если пользователь выйдет
    // в другой вкладке — здесь тоже сработает route() и вернёт на лендинг.
    if (CP.Supa.ready) {
      App.authUnsub = CP.Auth.onAuthChange(function (event, user) {
        // SIGNED_OUT — выходим на лендинг
        if (event === 'SIGNED_OUT') {
          App.user = null;
          renderLanding();
          showView('view-landing');
        }
        // SIGNED_IN обрабатываем явно только при интерактивном входе —
        // чтобы не гонять route() на каждый TOKEN_REFRESHED
        if (event === 'SIGNED_IN' && !App.user) {
          route();
        }
      });
    }

    // первый роутинг — после загрузки DOM
    route();
  }

  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis);
