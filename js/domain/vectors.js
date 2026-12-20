/* ============================================================
 * CinePulse — домен: векторы и математические операции (ТЗ §4, §5)
 *
 * НАЗНАЧЕНИЕ: чистая доменная логика без зависимости от DOM,
 * фреймворков и хранилища. Порядок измерений зафиксирован
 * ЗДЕСЬ централизованно — единственный источник истины (ТЗ §4:
 * «Порядок измерений должен быть зафиксирован централизованно»).
 *
 * Вход/выход: простые массивы чисел длины 10.
 * Ошибки: TypeError / RangeError — некорректные входные данные.
 * Тесты: tests/tests.html (раздел «Векторы», «Нормализация», «Косинус»).
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};
  CP.Domain = CP.Domain = CP.Domain || {};

  /**
   * Централизованно зафиксированный порядок десяти характеристик.
   *PreferenceVector и MovieFeatureVector используют РОВНО этот порядок.
   */
  const DIMENSIONS = Object.freeze([
    { key: 'drama',          name: 'Драма',           short: 'Драма',       group: 'genre' },
    { key: 'comedy',         name: 'Комедия',         short: 'Комедия',     group: 'genre' },
    { key: 'thriller',       name: 'Триллер',         short: 'Триллер',     group: 'genre' },
    { key: 'scifi',          name: 'Фантастика',      short: 'Фантастика',  group: 'genre' },
    { key: 'romance',        name: 'Мелодрама',       short: 'Мелодрама',   group: 'genre' },
    { key: 'tension',        name: 'Напряжённость',   short: 'Напряжение',  group: 'mood' },
    { key: 'melancholy',     name: 'Меланхоличность', short: 'Меланхолия',  group: 'mood' },
    { key: 'positivity',     name: 'Позитивность',    short: 'Позитив',     group: 'mood' },
    { key: 'darkness',       name: 'Мрачность',       short: 'Мрачность',   group: 'mood' },
    { key: 'contemplative',  name: 'Созерцательность', short: 'Созерцание', group: 'mood' }
  ]);
  CP.Domain.DIMENSIONS = DIMENSIONS;
  CP.Domain.VECTOR_SIZE = DIMENSIONS.length; // 10 — фиксированная размерность (ТЗ §3.1)

  /** Проверка вектора: массив длины 10, конечные числа. Бросает Error. */
  CP.Domain.assertVector = function (vec, label) {
    label = label || 'vector';
    if (!Array.isArray(vec)) throw new TypeError(label + ': ожидается массив, получено ' + typeof vec);
    if (vec.length !== CP.Domain.VECTOR_SIZE) {
      throw new RangeError(label + ': размерность ' + vec.length + ' ≠ ' + CP.Domain.VECTOR_SIZE);
    }
    for (let i = 0; i < vec.length; i++) {
      const v = vec[i];
      if (typeof v !== 'number' || !isFinite(v)) {
        throw new TypeError(label + ': координата [' + i + '] не является конечным числом');
      }
    }
  };

  /** Value Object PreferenceVector — вектор предпочтений пользователя [0;1]. */
  CP.Domain.PreferenceVector = {
    fromArray: function (arr) {
      CP.Domain.assertVector(arr, 'PreferenceVector');
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] < 0 || arr[i] > 1) throw new RangeError('PreferenceVector: значение [' + i + '] вне [0;1]: ' + arr[i]);
      }
      return arr.slice();
    }
  };

  /** Value Object MovieFeatureVector — вектор характеристик фильма [0;1]. */
  CP.Domain.MovieFeatureVector = {
    fromArray: function (arr) {
      CP.Domain.assertVector(arr, 'MovieFeatureVector');
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] < 0 || arr[i] > 1) throw new RangeError('MovieFeatureVector: значение [' + i + '] вне [0;1]: ' + arr[i]);
      }
      return arr.slice();
    }
  };

  /** Value Object RatingValue — оценка по шкале 1..5 (ТЗ §3.1, §9.1). */
  CP.Domain.RatingValue = {
    MIN: 1,
    MAX: 5,
    /**
     * Валидирует оценку. Принимает только целые числа 1..5.
     * Возвращает число или бросает TypeError/RangeError.
     */
    validate: function (value) {
      if (typeof value !== 'number' || isNaN(value) || !isFinite(value) || Math.floor(value) !== value) {
        throw new TypeError('RatingValue: оценка должна быть целым числом, получено: ' + value);
      }
      if (value < CP.Domain.RatingValue.MIN) {
        throw new RangeError('RatingValue: оценка ниже 1: ' + value);
      }
      if (value > CP.Domain.RatingValue.MAX) {
        throw new RangeError('RatingValue: оценка выше 5: ' + value);
      }
      return value;
    }
  };

  /**
   * Нормализация оценки (ТЗ §5.1): s = (rating − 3) / 2.
   * 1 → −1, 2 → −0.5, 3 → 0, 4 → 0.5, 5 → 1.
   * Сначала валидирует оценку через RatingValue.
   */
  CP.Domain.normalizeRating = function (rating) {
    return (CP.Domain.RatingValue.validate(rating) - 3) / 2;
  };

  /** Евклидова норма вектора. */
  CP.Domain.norm = function (vec) {
    CP.Domain.assertVector(vec, 'norm');
    let sum = 0;
    for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
    return Math.sqrt(sum);
  };

  /** Скалярное произведение двух векторов. */
  CP.Domain.dot = function (a, b) {
    CP.Domain.assertVector(a, 'dot(a)');
    CP.Domain.assertVector(b, 'dot(b)');
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  };

  /**
   * Косинусное сходство (ТЗ §5.4): sim(U, M) = (U·M) / (||U||·||M||).
   *
   * Обязательные проверки ТЗ §5.4:
   *  - одинаковая размерность (assertVector бросает ошибку при несовпадении);
   *  - случай нулевой нормы: возврат 0 (ни NaN, ни деления на ноль);
   *  - корректная работа с отрицательными компонентами профиля;
   *  - некорректные/отсутствующие значения отклоняются assertVector.
   *
   * Результат в [-1; 1].
   */
  CP.Domain.cosineSimilarity = function (u, m) {
    CP.Domain.assertVector(u, 'cosineSimilarity(u)');
    CP.Domain.assertVector(m, 'cosineSimilarity(m)');
    const nu = CP.Domain.norm(u);
    const nm = CP.Domain.norm(m);
    if (nu === 0 || nm === 0) return 0; // нулевой вектор не имеет направления — сходство считаем нулевым
    const s = CP.Domain.dot(u, m) / (nu * nm);
    // защита от погрешности округления за пределами [-1; 1]
    return Math.max(-1, Math.min(1, s));
  };
})(typeof window !== 'undefined' ? window : globalThis);
