/* ============================================================
 * CinePulse — UI: радар-диаграмма профиля («кардиограмма вкуса»)
 *
 * НАЗНАЧЕНИЕ: отрисовка 10 характеристик вкуса на canvas.
 * Чистый 2D-canvas без библиотек; учитывает devicePixelRatio
 * (чёткость на Retina) и prefers-reduced-motion (без анимации).
 *
 * Динамическое обновление: при каждой новой оценке или изменении
 * анкеты радар плавно морфится от прежней формы к новой —
 * изменения профиля хорошо видны пользователю.
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  const MORPH_DURATION = 480; // мс плавного перехода между формами
  const APPEAR_DURATION = 600; // мс первичной анимации «оживания»

  /**
   * Рисует радар 10 характеристик в контейнере.
   * @param {HTMLElement} container
   * @param {number[]} vector — значения [0;1] в порядке CP.Domain.DIMENSIONS
   * @param {Object} [opts] { animate: true }
   */
  CP.renderTasteRadar = function (container, vector, opts) {
    opts = opts || {};
    container.innerHTML = '';

    // Замеряем размер сейчас — контейнер уже виден на момент вызова
    // (renderProfile вызывается после showView/switchTab, DOM уже раскладку знает).
    // Если размер пока 0 (контейнер спрятан) — берём запас 320 и потом
    // перерисуем при первом же заходе на профиль.
    const measured = Math.min(
      container.clientWidth || 320,
      container.clientHeight || 320
    );
    const size = Math.max(220, measured);

    const canvas = document.createElement('canvas');
    const dpr = global.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2 + 4;
    const R = size * 0.34;
    const labels = CP.Domain.DIMENSIONS.map(function (d) { return d.short; });
    const n = labels.length;
    const reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const targetValues = vector.slice();

    // Прежние значения хранятся на контейнере: при следующем вызове
    // будем морфить от них к новым. Если контейнер «чистый» (первый
    // вызов) — анимируем «оживание» от 0.2× до полного размера.
    const prevValues = container._cpPrevValues || null;

    function angleOf(i) { return -Math.PI / 2 + (2 * Math.PI * i) / n; }

    function draw(currentValues, scaleFrac) {
      ctx.clearRect(0, 0, size, size);

      // Сетка: 4 кольца + оси
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      for (let ring = 1; ring <= 4; ring++) {
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const a = angleOf(i % n);
          const r = (R * ring) / 4;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = angleOf(i);
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      }
      ctx.stroke();

      // Подписи характеристик
      const fontSize = Math.max(9, Math.min(12, size * 0.038));
      ctx.font = '600 ' + fontSize + 'px Manrope, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(244,244,250,0.75)';
      for (let i = 0; i < n; i++) {
        const a = angleOf(i);
        const lx = cx + Math.cos(a) * (R + fontSize * 1.6);
        const ly = cy + Math.sin(a) * (R + fontSize * 1.6);
        ctx.fillText(labels[i], lx, ly);
      }

      // Полигон значений с градиентной заливкой «пульса».
      // scaleFrac применяется к итоговым значениям, чтобы поддержать
      // как первичную анимацию «оживания», так и морфинг форм.
      const grad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      grad.addColorStop(0, 'rgba(255,61,90,0.55)');
      grad.addColorStop(1, 'rgba(139,92,246,0.55)');
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const j = i % n;
        const a = angleOf(j);
        const v = currentValues[j] * scaleFrac;
        const r = R * Math.max(0.04, v);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#FF3D5A';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Точки-удары пульса на вершинах
      ctx.fillStyle = '#FF3D5A';
      for (let i = 0; i < n; i++) {
        const a = angleOf(i);
        const v = currentValues[i] * scaleFrac;
        const r = R * Math.max(0.04, v);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Сохраним целевые значения, чтобы при следующем вызове
    // плавно перейти от них к новым.
    container._cpPrevValues = targetValues.slice();

    if (reduceMotion || opts.animate === false) {
      draw(targetValues, 1);
      return;
    }

    const start = performance.now();

    if (prevValues) {
      // Плавный морфинг от прежней формы к новой — виден «ход» изменения.
      (function tick(now) {
        const t = Math.min(1, (now - start) / MORPH_DURATION);
        const ease = 1 - Math.pow(1 - t, 3); // ease-out cubic
        const current = targetValues.map(function (v, i) {
          const from = prevValues[i] !== undefined ? prevValues[i] : 0;
          return from + (v - from) * ease;
        });
        draw(current, 1);
        if (t < 1) requestAnimationFrame(tick);
      })(start);
    } else {
      // Первичная анимация «оживания»: радиус растёт от 20% до полного.
      (function tick(now) {
        const t = Math.min(1, (now - start) / APPEAR_DURATION);
        const frac = 0.2 + 0.8 * (1 - Math.pow(1 - t, 3));
        draw(targetValues, frac);
        if (t < 1) requestAnimationFrame(tick);
      })(start);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
