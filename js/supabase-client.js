/* ============================================================
 * CinePulse — клиент Supabase (тонкая обёртка над SDK)
 *
 * НАЗНАЧЕНИЕ: единственная точка доступа к Supabase в приложении.
 * Подключается через CDN (UMD-сборка @supabase/supabase-js), ключи
 * берёт из js/supabase-config.js (window.__CP_SUPABASE__).
 *
 * Предоставляет:
 *   CP.Supa.client        — готовый объект supabase
 *   CP.Supa.ready         — true, если SDK и конфиг на месте
 *   CP.Supa.error         — сообщение об ошибке инициализации
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  CP.Supa = {
    client: null,
    ready: false,
    error: null
  };

  function init() {
    const cfg = global.__CP_SUPABASE__;
    const sdk = global.supabase;

    if (!cfg || !cfg.url || !cfg.anonKey) {
      CP.Supa.error = 'Не заданы ключи Supabase. Заполни js/supabase-config.js.';
      console.error('[CinePulse] ' + CP.Supa.error);
      return;
    }

    if (cfg.url.indexOf('YOUR-PROJECT-ID') !== -1) {
      CP.Supa.error = 'В js/supabase-config.js остались плейсхолдеры. Заполни их реальными ключами из Supabase Dashboard.';
      console.error('[CinePulse] ' + CP.Supa.error);
      return;
    }

    if (!sdk || !sdk.createClient) {
      CP.Supa.error = 'Supabase SDK не загрузился. Проверь подключение CDN-скрипта в index.html.';
      console.error('[CinePulse] ' + CP.Supa.error);
      return;
    }

    try {
      CP.Supa.client = sdk.createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,   // токен сохраняется в localStorage автоматически
          autoRefreshToken: true, // токен обновляется без перезагрузки
          detectSessionInUrl: true // поддержка редиректов после подтверждения email
        }
      });
      CP.Supa.ready = true;
      console.info('[CinePulse] Supabase клиент инициализирован');
    } catch (e) {
      CP.Supa.error = 'Ошибка инициализации Supabase: ' + e.message;
      console.error('[CinePulse] ' + CP.Supa.error);
    }
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);
