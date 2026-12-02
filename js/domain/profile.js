/* ============================================================
 * CinePulse — домен: построение и актуализация профиля (ТЗ §5.2–5.3)
 *
 * НАЗНАЧЕНИЕ: два доменных сервиса, изолированных от HTTP, БД и UI:
 *  - PreferenceProfileBuilder  — анкета → начальный профиль;
 *  - PreferenceProfileUpdater  — анкета + история оценок → итоговый профиль.
 *
 * Формулы ТЗ §5.2–5.3 реализованы как есть:
 *   U_history = Σ(s_i × M_i) / Σ|s_i|
 *   λ = k / (k + n_eff), k = 10, n_eff = Σ|s_i|
 *   U = λ × U_questionnaire + (1 − λ) × U_history
 *
 * Замечания (зафиксированы как предложения, см. README):
 *  - формула U_history и определение n_eff — предлагаемые из ТЗ,
 *    поведение при нейтральных оценках: история = нулевой вектор,
 *    λ = 1 → работает только анкета (никакого деления на ноль);
 *  - итоговый профиль может содержать отрицательные компоненты —
 *    косинусное сходство (vectors.js) корректно их обрабатывает.
 *
 * Тесты: tests/tests.html (разделы «Анкета → профиль», «λ», «Updater»).
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};
  CP.Domain = CP.Domain || {};

  const N = CP.Domain.VECTOR_SIZE;

  /** Коэффициент влияния анкеты k (ТЗ §5.3): λ = k / (k + n_eff). */
  const K = 10;

  /**
   * Расчёт λ отдельной функцией (требование ТЗ §5.3).
   * n_eff клампится к [0; +∞), при n_eff = 0 → λ = 1.
   */
  CP.Domain.computeLambda = function (nEff) {
    if (typeof nEff !== 'number' || isNaN(nEff) || !isFinite(nEff)) {
      throw new TypeError('computeLambda: n_eff должен быть конечным числом, получено: ' + nEff);
    }
    if (nEff < 0) throw new RangeError('computeLambda: n_eff не может быть отрицательным: ' + nEff);
    return K / (K + nEff);
  };

  /**
   * PreferenceProfileBuilder: ответы анкеты → вектор предпочтений [0;1]^10.
   *
   * Правила преобразования (предложение прототипа, см. js/data/questions.js):
   *  - likert-вопрос: вклад в характеристику d = вес × (ответ − 1)/4;
   *  - choice-вопрос: вклад = фиксированные веса выбранного варианта;
   *  - итоговое значение характеристики = среднее её вкладов;
   *  - характеристики без вкладов получают 0.
   *
   * @param {Array<{id:string, value:number}>} answers — ответы по id вопросов
   * @returns {number[]} PreferenceVector длины 10
   */
  CP.Domain.PreferenceProfileBuilder = {
    build: function (answers) {
      if (!Array.isArray(answers)) throw new TypeError('answers: ожидается массив ответов');
      const byId = {};
      answers.forEach(function (a) {
        if (!a || typeof a.id !== 'string') throw new TypeError('answers: каждый ответ должен содержать id');
        byId[a.id] = a;
      });

      const sums = new Array(N).fill(0);
      const counts = new Array(N).fill(0);
      const keyIndex = {};
      CP.Domain.DIMENSIONS.forEach(function (d, i) { keyIndex[d.key] = i; });

      CP.QUESTIONNAIRE.forEach(function (q) {
        const answer = byId[q.id];
        if (!answer) throw new Error('answers: нет ответа на вопрос ' + q.id);
        if (q.kind === 'likert') {
          if (typeof answer.value !== 'number' || answer.value < 1 || answer.value > 5 || Math.floor(answer.value) !== answer.value) {
            throw new RangeError('ответ на ' + q.id + ' должен быть целым числом 1..5');
          }
          const value01 = (answer.value - 1) / 4;
          Object.keys(q.map).forEach(function (key) {
            const idx = keyIndex[key];
            sums[idx] += q.map[key] * value01;
            counts[idx] += 1;
          });
        } else if (q.kind === 'choice') {
          const option = q.options[answer.value];
          if (!option) throw new RangeError('ответ на ' + q.id + ' не соответствует ни одному варианту');
          Object.keys(option.map).forEach(function (key) {
            const idx = keyIndex[key];
            sums[idx] += option.map[key];
            counts[idx] += 1;
          });
        } else {
          throw new TypeError('неизвестный тип вопроса: ' + q.kind);
        }
      });

      const vector = sums.map(function (sum, i) {
        return counts[i] === 0 ? 0 : sum / counts[i];
      });
      return CP.Domain.PreferenceVector.fromArray(vector);
    }
  };

  /**
   * PreferenceProfileUpdater: смешивает анкету и историю оценок (ТЗ §5.2–5.3).
   *
   * @param {number[]} questionnaireVector — U_questionnaire, значения [0;1]
   * @param {Array<{vector:number[], rating:number}>} ratings — история оценок
   * @returns {{profile:number[], lambda:number, nEff:number, history:number[]}}
   */
  CP.Domain.PreferenceProfileUpdater = {
    update: function (questionnaireVector, ratings) {
      CP.Domain.assertVector(questionnaireVector, 'questionnaireVector');

      let nEff = 0;
      const history = new Array(N).fill(0);

      (ratings || []).forEach(function (r, i) {
        if (!r || !Array.isArray(r.vector)) throw new TypeError('ratings[' + i + ']: нет вектора фильма');
        CP.Domain.assertVector(r.vector, 'ratings[' + i + '].vector'); // размерность и конечность координат
        const s = CP.Domain.normalizeRating(r.rating); // валидирует оценку 1..5
        nEff += Math.abs(s);
        for (let d = 0; d < N; d++) history[d] += s * r.vector[d];
      });

      if (nEff > 0) {
        for (let d = 0; d < N; d++) history[d] /= nEff; // U_history = Σ(s·M)/Σ|s|
      }
      // n_eff = 0 (нет оценок или все нейтральные) → нулевая история,
      // деление на ноль исключено конструкцией выше.

      const lambda = CP.Domain.computeLambda(nEff);
      const profile = new Array(N);
      for (let d = 0; d < N; d++) {
        profile[d] = lambda * questionnaireVector[d] + (1 - lambda) * history[d];
      }
      return { profile: profile, lambda: lambda, nEff: nEff, history: history };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
