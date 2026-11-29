/* ============================================================
 * CinePulse — инфраструктура: репозитории над Supabase
 *
 * НАЗНАЧЕНИЕ: раньше роль БД выполнял localStorage (frontend-only
 * прототип). Теперь все данные хранятся в Supabase (PostgreSQL),
 * и каждый пользователь видит только свои строки (RLS).
 *
 * Интерфейс сделан АСИНХРОННЫМ (Promise), потому что запросы в БД
 * идут по сети. Все методы бросают Error при неудаче — обработка
 * в js/app.js через try/catch.
 *
 * Хранит в БД:
 *   - profiles      (имя, возрастная категория) — создаётся триггером
 *   - questionnaires (12 ответов + вектор вкуса)
 *   - ratings       (оценки фильмов 1..5)
 *   - feedback      (отметки «интересно/не интересно»)
 *
 * Сессия и токен управляются supabase.auth — сохраняются в
 * localStorage автоматически, после перезагрузки страницы
 * пользователь остаётся залогинен.
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  // ---- Флаги функций (см. ТЗ §16, п.10) ------------------------------------
  // FR-06 «Обратная связь по рекомендациям» в MVP НЕ подтверждена.
  CP.FEATURES = {
    feedback: true
  };

  const AGE_CATEGORIES = ['до 14', '14–17', '18–24', '25–34', '35–44', '45+'];
  CP.AGE_CATEGORIES = AGE_CATEGORIES;

  /** Удобный хелпер: оборачивает ответ Supabase в throw при ошибке */
  function unwrap(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  /** Преобразует строку БД в объект приложения */
  function rowToRating(row) {
    if (!row) return null;
    return {
      value: row.value,
      updatedAt: row.updated_at,
      firstRatedAt: row.first_rated_at
    };
  }

  CP.Store = {
    /** true, если Supabase инициализирован */
    ready: function () { return !!(CP.Supa && CP.Supa.ready); },

    /**
     * Загрузить данные текущего пользователя: профиль + анкета + оценки + фидбек.
     * Возвращает null, если пользователь не залогинен.
     */
    loadCurrentUser: async function () {
      if (!CP.Supa.ready) throw new Error(CP.Supa.error || 'Supabase не инициализирован');
      const { data: { user } } = await CP.Supa.client.auth.getUser();
      if (!user) return null;

      const supa = CP.Supa.client;

      // Параллельно грузим профиль, анкету, оценки, фидбек
      const [profileRes, quizRes, ratingsRes, feedbackRes] = await Promise.all([
        supa.from('profiles').select('name, age_category, created_at').eq('id', user.id).maybeSingle(),
        supa.from('questionnaires').select('answers, vector, submitted_at').eq('user_id', user.id).maybeSingle(),
        supa.from('ratings').select('movie_id, value, first_rated_at, updated_at').eq('user_id', user.id),
        supa.from('feedback').select('movie_id, type, updated_at').eq('user_id', user.id)
      ]);

      // Ошибки подсчёта не должны валить приложение — просто логируем
      [profileRes, quizRes, ratingsRes, feedbackRes].forEach(function (r) {
        if (r.error) console.warn('[CinePulse.Store] load partial error:', r.error);
      });

      // Профиль должен быть — если вдруг его нет, выходим
      const profile = profileRes.data;
      if (!profile) {
        console.warn('[CinePulse.Store] профиль не найден для user ' + user.id);
        return null;
      }

      // Сборка объекта пользователя в том же формате, что был в localStorage-версии,
      // чтобы остальной код (app.js) пришлось менять минимально.
      const ratings = {};
      (ratingsRes.data || []).forEach(function (row) {
        ratings[row.movie_id] = rowToRating(row);
      });

      const feedback = {};
      (feedbackRes.data || []).forEach(function (row) {
        feedback[row.movie_id] = row.type;
      });

      const quiz = quizRes.data;
      const questionnaire = quiz ? {
        answers: quiz.answers,
        submittedAt: quiz.submitted_at,
        vector: quiz.vector
      } : null;

      return {
        id: user.id,
        email: user.email || null,
        name: profile.name,
        ageCategory: profile.age_category,
        createdAt: profile.created_at || (user.created_at || new Date().toISOString()),
        questionnaire: questionnaire,
        ratings: ratings,
        feedback: feedback
      };
    },

    /** Обновить имя/возраст в профиле (не используется в MVP, но заложено) */
    updateProfile: async function (userId, patch) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const update = {};
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.ageCategory !== undefined) update.age_category = patch.ageCategory;
      const res = await CP.Supa.client.from('profiles').update(update).eq('id', userId);
      if (res.error) throw res.error;
    },

    /**
     * Сохранить прохождение анкеты (вставка или обновление через upsert).
     * answers — массив [{id, value}] длины 12
     * vector — массив из 10 чисел [0;1]
     */
    saveQuestionnaire: async function (userId, answers, vector) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const res = await CP.Supa.client.from('questionnaires').upsert({
        user_id: userId,
        answers: answers,
        vector: vector,
        submitted_at: new Date().toISOString()
      }, { onConflict: 'user_id' }).select().single();
      return unwrap(res);
    },

    /** Удалить анкету (используется при «пройти заново» — сперва удалить, потом сохранить новую) */
    deleteQuestionnaire: async function (userId) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const res = await CP.Supa.client.from('questionnaires').delete().eq('user_id', userId);
      if (res.error) throw res.error;
    },

    /** Установить или обновить оценку фильма */
    setRating: async function (userId, movieId, value) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      // upsert по паре (user_id, movie_id)
      const now = new Date().toISOString();
      const res = await CP.Supa.client.from('ratings').upsert({
        user_id: userId,
        movie_id: movieId,
        value: value,
        updated_at: now
        // first_rated_at НЕ передаём — он остаётся прежним при обновлении (см. DDL default now())
      }, { onConflict: 'user_id,movie_id' }).select().single();
      const row = unwrap(res);
      return rowToRating(row);
    },

    /** Удалить оценку фильма */
    clearRating: async function (userId, movieId) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const res = await CP.Supa.client.from('ratings').delete().eq('user_id', userId).eq('movie_id', movieId);
      if (res.error) throw res.error;
    },

    /** Сбросить все оценки и фидбек пользователя */
    resetRatingsAndFeedback: async function (userId) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const [r1, r2] = await Promise.all([
        CP.Supa.client.from('ratings').delete().eq('user_id', userId),
        CP.Supa.client.from('feedback').delete().eq('user_id', userId)
      ]);
      if (r1.error) throw r1.error;
      if (r2.error) throw r2.error;
    },

    /** Установить фидбек (или удалить, если уже такой же) */
    setFeedback: async function (userId, movieId, type) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const now = new Date().toISOString();
      const res = await CP.Supa.client.from('feedback').upsert({
        user_id: userId,
        movie_id: movieId,
        type: type,
        updated_at: now
      }, { onConflict: 'user_id,movie_id' }).select().single();
      return unwrap(res);
    },

    /** Удалить фидбек по фильму */
    clearFeedback: async function (userId, movieId) {
      if (!CP.Supa.ready) throw new Error('Supabase не инициализирован');
      const res = await CP.Supa.client.from('feedback').delete().eq('user_id', userId).eq('movie_id', movieId);
      if (res.error) throw res.error;
    },

    /**
     * Итоговый профиль пользователя (ТЗ §5.3): пересчитывается из первичных данных
     * локально — вектор анкеты + векторы оценённых фильмов.
     * Если анкета не пройдена — возвращает null.
     */
    getProfile: function (user) {
      if (!user || !user.questionnaire || !user.questionnaire.vector) return null;
      const movies = CP.MOVIES;
      const ratings = Object.keys(user.ratings).map(function (movieId) {
        const movie = movies.filter(function (m) { return m.id === movieId; })[0];
        if (!movie) return null;
        return { vector: movie.vector, rating: user.ratings[movieId].value };
      }).filter(Boolean);

      const result = CP.Domain.PreferenceProfileUpdater.update(user.questionnaire.vector, ratings);
      return {
        profile: result.profile,
        lambda: result.lambda,
        nEff: result.nEff,
        history: result.history,
        updatedAt: new Date().toISOString()
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
