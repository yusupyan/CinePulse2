/* ============================================================
 * CinePulse — домен: генератор рекомендаций (ТЗ §5.5)
 *
 * НАЗНАЧЕНИЕ: RecommendationGenerator — расчёт сходства, ранжирование,
 * формирование RecommendationResult. Не зависит от ORM, HTTP и UI.
 *
 * Поведение по ТЗ §5.5 (решения зафиксированы, см. README):
 *  - фильмы, которые пользователь уже оценил, исключаются;
 *  - фильмы с фидбеком «неинтересно» исключаются (FR-06, опция);
 *  - равные значения сходства: стабильный tie-break по названию;
 *  - недостаточное количество фильмов: вернуть сколько есть;
 *  - отсутствие каталога: пустой результат, без случайных фильмов
 *    («Не добавляй случайные фильмы только для заполнения списка»).
 *
 * Тесты: tests/tests.html (раздел «Рекомендации»).
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};
  CP.Domain = CP.Domain || {};

  const DEFAULT_TOP_N = 10; // ТЗ §5.5: «ограниченное количество фильмов, например top-10»

  /**
   * Формирует рекомендации.
   *
   * @param {number[]} profile — итоговый профиль пользователя U
   * @param {Array<{id:string,title:string,vector:number[],...}>} movies — каталог
   * @param {Object} [opts]
   * @param {Object<string, number>} [opts.ratingsByMovie] — оценки пользователя {movieId: 1..5}
   * @param {Object<string, string>} [opts.excludedByMovie] — фидбек {movieId: 'notInterested'}
   * @param {number} [opts.topN] — размер списка (по умолчанию 10)
   * @returns {RecommendationResult} {items: RecommendationItem[], computedAt}
   *          RecommendationItem: {movie, similarity, matchPercent, reasons[]}
   */
  CP.Domain.RecommendationGenerator = {
    generate: function (profile, movies, opts) {
      opts = opts || {};
      const topN = opts.topN !== undefined ? opts.topN : DEFAULT_TOP_N;
      if (typeof topN !== 'number' || topN < 1 || Math.floor(topN) !== topN) {
        throw new TypeError('topN: ожидается целое число ≥ 1, получено: ' + topN);
      }

      const rated = opts.ratingsByMovie || {};
      const excluded = opts.excludedByMovie || {};

      const items = [];
      (movies || []).forEach(function (movie) {
        // Исключение оценённых (ТЗ FR-05: «не должны повторно попадать в список»)
        if (rated[movie.id] !== undefined) return;
        // Исключение фильмов, помеченных как неинтересные (ТЗ §5.5, последний пункт)
        if (excluded[movie.id] === 'notInterested') return;
        const similarity = CP.Domain.cosineSimilarity(profile, movie.vector);
        items.push({
          movie: movie,
          similarity: similarity,
          matchPercent: Math.max(0, Math.round(similarity * 100)),
          reasons: CP.Domain.explainRecommendation(profile, movie.vector)
        });
      });

      // Сортировка по убыванию сходства; при равенстве — стабильный tie-break по названию
      items.sort(function (a, b) {
        if (b.similarity !== a.similarity) return b.similarity - a.similarity;
        return a.movie.title < b.movie.title ? -1 : (a.movie.title > b.movie.title ? 1 : 0);
      });

      return {
        items: items.slice(0, topN),
        totalCandidates: items.length,
        computedAt: new Date().toISOString()
      };
    }
  };

  /**
   * Объяснение рекомендации (ТЗ §12, SHOULD-4): какие характеристики
   * сильнее всего сблизили профиль пользователя и фильм.
   * Вклад характеристики ≈ U_d × M_d — её слагаемое в скалярном произведении.
   * Возвращаются топ-3 положительных вклада: [{key, name, short, contribution}].
   * Если положительных вкладов нет — пустой массив (интерфейс покажет общий текст).
   */
  CP.Domain.explainRecommendation = function (profile, movieVector) {
    const scored = CP.Domain.DIMENSIONS
      .map(function (d, i) { return { key: d.key, name: d.name, short: d.short, contribution: profile[i] * movieVector[i] }; })
      .filter(function (x) { return x.contribution > 0; })
      .sort(function (a, b) { return b.contribution - a.contribution; });
    return scored.slice(0, 3);
  };
})(typeof window !== 'undefined' ? window : globalThis);
