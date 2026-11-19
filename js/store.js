/* ============================================================
 * CinePulse — инфраструктура: локальное хранилище (прототип)
 *
 * НАЗНАЧЕНИЕ: в варианте «frontend-only» роль репозиториев и БД
 * выполняет localStorage. Интерфейс слоя повторяет будущие
 * репозитории backend (ТЗ §6.3), поэтому при подключении API
 * (docs/api_contracts.md) меняется только этот файл.
 *
 * Хранит: список пользователей, текущая сессия, анкета, оценки,
 * фидбек. Пересчёт профиля выполняется из первичных данных
 * (анкета + оценки) при каждом обращении — без «протухших» копий.
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  // ---- Флаги функций (см. ТЗ §16, п.10) ------------------------------------
  // FR-06 «Обратная связь по рекомендациям» в MVP НЕ подтверждена.
  // В прототипе она включена для демонстрации UX и помечена флагом:
  // поставьте false, чтобы скрыть фидбек целиком (ТЗ: «Не включай её
  // в обязательную реализацию без согласования»).
  CP.FEATURES = {
    feedback: true
  };

  const STORAGE_KEY = 'cinepulse.v1';
  const AGE_CATEGORIES = ['до 14', '14–17', '18–24', '25–34', '35–44', '45+'];
  CP.AGE_CATEGORIES = AGE_CATEGORIES;

  /** Генерация уникального идентификатора пользователя (FR-01: «формируется системой»). */
  CP.generateId = function (prefix) {
    let hex = '';
    if (global.crypto && global.crypto.getRandomValues) {
      const bytes = new Uint8Array(8);
      global.crypto.getRandomValues(bytes);
      for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    } else {
      for (let i = 0; i < 16; i++) hex += Math.floor(Math.random() * 16).toString(16);
    }
    return (prefix || 'u') + '_' + hex;
  };

  /** Загружает состояние из localStorage; при отсутствии/поломке — чистое состояние. */
  CP.Store = {
    load: function () {
      try {
        const raw = global.localStorage.getItem(STORAGE_KEY);
        if (!raw) return { users: [], sessionUserId: null };
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.users)) return { users: [], sessionUserId: null };
        return data;
      } catch (e) {
        // повреждённые данные не должны ломать приложение — начинаем с чистого листа
        console.warn('CinePulse: хранилище повреждено, создаётся чистое состояние', e);
        return { users: [], sessionUserId: null };
      }
    },

    save: function (state) {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    },

    reset: function () {
      global.localStorage.removeItem(STORAGE_KEY);
    },

    createUser: function (name, ageCategory) {
      const trimmed = String(name || '').trim();
      if (!trimmed) throw new Error('Имя не может быть пустым');
      if (trimmed.length > 40) throw new Error('Имя длиннее 40 символов');
      if (AGE_CATEGORIES.indexOf(ageCategory) === -1) throw new Error('Неизвестная возрастная категория: ' + ageCategory);
      const state = CP.Store.load();
      const user = {
        id: CP.generateId('u'),
        name: trimmed,
        ageCategory: ageCategory,
        createdAt: new Date().toISOString(),
        questionnaire: null,   // {answers: [{id, value}], submittedAt, vector}
        ratings: {},           // {movieId: {value: 1..5, updatedAt}}
        feedback: {}           // {movieId: 'interested' | 'notInterested'}
      };
      state.users.push(user);
      state.sessionUserId = user.id;
      CP.Store.save(state);
      return user;
    },

    findUser: function (userId) {
      const state = CP.Store.load();
      return state.users.filter(function (u) { return u.id === userId; })[0] || null;
    },

    /** Обновляет пользователя по id через callback и сохраняет состояние. */
    updateUser: function (userId, mutator) {
      const state = CP.Store.load();
      const user = state.users.filter(function (u) { return u.id === userId; })[0];
      if (!user) throw new Error('Пользователь не найден: ' + userId);
      mutator(user);
      CP.Store.save(state);
      return user;
    },

    setSession: function (userId) {
      const state = CP.Store.load();
      state.sessionUserId = userId;
      CP.Store.save(state);
    },

    /**
     * Итоговый профиль пользователя (ТЗ §5.3): пересчитывается из первичных данных.
     * Если анкета не пройдена — возвращает null (профиль не сформирован).
     */
    getProfile: function (user) {
      if (!user || !user.questionnaire || !user.questionnaire.vector) return null;
      const movies = CP.MOVIES;
      const ratings = Object.keys(user.ratings).map(function (movieId) {
        const movie = movies.filter(function (m) { return m.id === movieId; })[0];
        if (!movie) return null; // фильм мог быть удалён из каталога — пропускаем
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
