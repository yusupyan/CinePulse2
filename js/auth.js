/* ============================================================
 * CinePulse — модуль авторизации (CP.Auth)
 *
 * НАЗНАЧЕНИЕ: обёртка над supabase.auth для регистрации, входа
 * и выхода. Работает по email+паролю. Подтверждение email
 * отключается в Supabase Dashboard (см. docs/SETUP_SUPABASE.md).
 *
 * Методы (все асинхронные, возвращают Promise):
 *   CP.Auth.signUp({email, password, name, ageCategory})
 *     → { user, session } | бросает Error
 *   CP.Auth.signIn({email, password})
 *     → { user, session } | бросает Error
 *   CP.Auth.signOut() → Promise<void>
 *   CP.Auth.getSession() → { user } | null
 *   CP.Auth.onAuthChange(callback) → подписка на изменения сессии
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  /** Переводит ошибки Supabase на понятный язык */
  function translateError(err) {
    if (!err) return 'Неизвестная ошибка';
    const msg = err.message || String(err);
    if (msg.indexOf('User already registered') !== -1) return 'Пользователь с таким email уже зарегистрирован';
    if (msg.indexOf('Invalid login credentials') !== -1) return 'Неверный email или пароль';
    if (msg.indexOf('Password should be at least') !== -1) return 'Пароль должен быть не короче 6 символов';
    if (msg.indexOf('Unable to validate email address') !== -1) return 'Некорректный email';
    if (msg.indexOf('Email not confirmed') !== -1) return 'Email не подтверждён. Загляни в почту или отключи подтверждение в Supabase Dashboard.';
    return msg;
  }

  CP.Auth = {
    /** Получить текущую сессию (или null) */
    getSession: async function () {
      if (!CP.Supa.ready) return null;
      const { data, error } = await CP.Supa.client.auth.getSession();
      if (error) {
        console.warn('[CinePulse.Auth] getSession error:', error);
        return null;
      }
      return data.session ? { user: data.session.user, session: data.session } : null;
    },

    /** Получить текущего пользователя (или null) */
    getCurrentUser: async function () {
      const sess = await CP.Auth.getSession();
      return sess ? sess.user : null;
    },

    /**
     * Регистрация нового пользователя.
     * Имя и возраст сохраняются в user_metadata — триггер в БД
     * автоматически создаст строку в таблице profiles по этим данным.
     */
    signUp: async function ({ email, password, name, ageCategory }) {
      if (!CP.Supa.ready) throw new Error(CP.Supa.error || 'Supabase не инициализирован');
      const emailTrim = String(email || '').trim().toLowerCase();
      const pwd = String(password || '');
      const nameTrim = String(name || '').trim();

      if (!emailTrim) throw new Error('Введите email');
      if (pwd.length < 6) throw new Error('Пароль должен быть не короче 6 символов');
      if (!nameTrim) throw new Error('Введите имя');
      if (nameTrim.length > 40) throw new Error('Имя длиннее 40 символов');
      if (CP.AGE_CATEGORIES.indexOf(ageCategory) === -1) throw new Error('Неизвестная возрастная категория');

      const { data, error } = await CP.Supa.client.auth.signUp({
        email: emailTrim,
        password: pwd,
        options: {
          data: {
            name: nameTrim,
            ageCategory: ageCategory
          }
        }
      });

      if (error) throw new Error(translateError(error));
      if (!data || !data.user) throw new Error('Регистрация не удалась — попробуйте ещё раз');

      // Если включено подтверждение email — session будет null,
      // пользователь должен подтвердить email по ссылке из письма.
      return { user: data.user, session: data.session };
    },

    /** Вход по email+паролю */
    signIn: async function ({ email, password }) {
      if (!CP.Supa.ready) throw new Error(CP.Supa.error || 'Supabase не инициализирован');
      const emailTrim = String(email || '').trim().toLowerCase();
      const pwd = String(password || '');

      if (!emailTrim) throw new Error('Введите email');
      if (!pwd) throw new Error('Введите пароль');

      const { data, error } = await CP.Supa.client.auth.signInWithPassword({
        email: emailTrim,
        password: pwd
      });

      if (error) throw new Error(translateError(error));
      if (!data || !data.user) throw new Error('Вход не удался — попробуйте ещё раз');

      return { user: data.user, session: data.session };
    },

    /** Выход */
    signOut: async function () {
      if (!CP.Supa.ready) return;
      const { error } = await CP.Supa.client.auth.signOut();
      if (error) console.warn('[CinePulse.Auth] signOut error:', error);
    },

    /** Подписка на изменения сессии (вход/выход/обновление токена) */
    onAuthChange: function (callback) {
      if (!CP.Supa.ready) return function () {};
      const { data: subscription } = CP.Supa.client.auth.onAuthStateChange(function (event, session) {
        callback(event, session ? session.user : null, session);
      });
      // возвращаем функцию отписки
      return function () {
        if (subscription && typeof subscription.unsubscribe === 'function') subscription.unsubscribe();
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
