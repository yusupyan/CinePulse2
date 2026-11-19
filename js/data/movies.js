/* ============================================================
 * CinePulse — тестовый каталог фильмов (данные для разработки)
 *
 * НАЗНАЧЕНИЕ: небольшой набор фильмов с заранее известными
 * векторами характеристик для проверки работы алгоритма (ТЗ §10:
 * «Для разработки допустим небольшой набор синтетических
 * тестовых фильмов с заранее известными векторами»).
 *
 * ВАЖНО: векторы — СИНТЕТИЧЕСКИЕ ТЕСТОВЫЕ ОЦЕНКИ, проставленные
 * автором прототипа по описанной в ТЗ шкале. Они НЕ являются
 * экспертной разметкой команды и не могут использоваться как
 * реальный каталог проекта без замены.
 *
 * Порядок координат зафиксирован централизованно в
 * js/domain/vectors.js (CP.Domain.DIMENSIONS) и совпадает
 * с порядком PreferenceVector.
 * ============================================================ */
(function (global) {
  'use strict';

  const CP = global.CP = global.CP || {};

  // [драма, комедия, триллер, фантастика, мелодрама,
  //  напряжённость, меланхоличность, позитивность, мрачность, созерцательность]
  // значения в диапазоне [0; 1]
  CP.MOVIES = [
    { id: 'interstellar', title: 'Интерстеллар', orig: 'Interstellar', year: 2014,
      genres: ['фантастика', 'драма', 'приключения'],
      desc: 'Группа исследователей отправляется через червоточину, чтобы найти человечеству новый дом.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/1ca757c8a0fc.jpg',
      vector: [0.75, 0.05, 0.45, 0.95, 0.35, 0.70, 0.55, 0.30, 0.45, 0.70] },

    { id: 'dark-knight', title: 'Тёмный рыцарь', orig: 'The Dark Knight', year: 2008,
      genres: ['триллер', 'боевик', 'криминал'],
      desc: 'Бэтмен противодействует Джокеру — анархисту, поставившему Готэм перед невозможным выбором.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/4273b5e4b631.jpg',
      vector: [0.70, 0.05, 0.90, 0.15, 0.10, 0.95, 0.50, 0.10, 0.85, 0.35] },

    { id: 'inception', title: 'Начало', orig: 'Inception', year: 2010,
      genres: ['фантастика', 'триллер', 'боевик'],
      desc: 'Команда «экстракторов» проникает в чужие сны, чтобы внедрить идею в сознание магната.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/178d66b19a71.jpg',
      vector: [0.55, 0.10, 0.85, 0.90, 0.15, 0.90, 0.40, 0.15, 0.50, 0.55] },

    { id: 'parasite', title: 'Паразиты', orig: 'Gisaengchung', year: 2019,
      genres: ['триллер', 'драма', 'комедия'],
      desc: 'Бедная семья хитростью проникает в дом богачей — и история оборачивается тёмной стороной.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/2872fc430afd.jpg',
      vector: [0.85, 0.45, 0.75, 0.05, 0.15, 0.80, 0.50, 0.15, 0.75, 0.40] },

    { id: 'forrest-gump', title: 'Форрест Гамп', orig: 'Forrest Gump', year: 1994,
      genres: ['драма', 'комедия', 'мелодрама'],
      desc: 'Простодушный человек из Алабамы проживает жизнь, случайно переплетённую с историей США.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e6074b365017.jpg',
      vector: [0.90, 0.40, 0.05, 0.02, 0.40, 0.20, 0.45, 0.60, 0.30, 0.50] },

    { id: 'grand-budapest', title: 'Отель «Гранд Будапешт»', orig: 'The Grand Budapest Hotel', year: 2014,
      genres: ['комедия', 'приключения', 'криминал'],
      desc: 'Легендарный консьерж отеля и его портье ввязываются в охоту за украденной картиной.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/4d5df5b7e292.jpg',
      vector: [0.50, 0.90, 0.25, 0.05, 0.20, 0.35, 0.30, 0.75, 0.15, 0.55] },

    { id: 'memento', title: 'Помни', orig: 'Memento', year: 2000,
      genres: ['триллер', 'нуар', 'детектив'],
      desc: 'Человек без краткосрочной памяти расследует убийство жены, оставляя себе записки-подсказки.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/20969bf7ab4d.jpg',
      vector: [0.70, 0.02, 0.95, 0.05, 0.10, 0.90, 0.55, 0.05, 0.60, 0.45] },

    { id: 'blade-runner-2049', title: 'Бегущий по лезвию 2049', orig: 'Blade Runner 2049', year: 2017,
      genres: ['фантастика', 'нуар', 'драма'],
      desc: 'Новый «блейдраннер» ищет ребёнка репликанта и обнаруживает тайну, способную расколоть общество.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/1199dc29347a.jpg',
      vector: [0.70, 0.02, 0.55, 0.95, 0.15, 0.60, 0.80, 0.05, 0.75, 0.90] },

    { id: 'little-miss-sunshine', title: 'Маленькая мисс счастье', orig: 'Little Miss Sunshine', year: 2006,
      genres: ['комедия', 'драма'],
      desc: 'Нескладная семья на стареньком фургоне везёт дочь на конкурс красоты — и становится семьёй.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/b1f87e5a87c3.jpg',
      vector: [0.70, 0.80, 0.05, 0.02, 0.20, 0.25, 0.35, 0.80, 0.20, 0.30] },

    { id: 'la-la-land', title: 'Ла-Ла Ленд', orig: 'La La Land', year: 2016,
      genres: ['мелодрама', 'мюзикл', 'драма'],
      desc: 'Начинающая актриса и джазовый пианист влюбляются в Лос-Анджелесе — и в свои мечты.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/a5e48e949cde.jpg',
      vector: [0.70, 0.35, 0.05, 0.05, 0.85, 0.30, 0.55, 0.60, 0.35, 0.50] },

    { id: 'se7en', title: 'Семь', orig: 'Se7en', year: 1995,
      genres: ['триллер', 'криминал', 'нуар'],
      desc: 'Два детектива выслеживают маньяка, наказывающего жертв по семи смертным грехам.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/c1901b6f4832.jpg',
      vector: [0.60, 0.02, 0.90, 0.02, 0.05, 0.90, 0.60, 0.02, 0.95, 0.30] },

    { id: 'gone-girl', title: 'Исчезнувшая', orig: 'Gone Girl', year: 2014,
      genres: ['триллер', 'драма', 'детектив'],
      desc: 'Жена героя пропадает в годовщину свадьбы, и пресса с полицией раскручивают его как убийцу.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e2a0c87327cd.jpg',
      vector: [0.75, 0.05, 0.85, 0.02, 0.20, 0.85, 0.50, 0.05, 0.70, 0.35] },

    { id: 'arrival', title: 'Прибытие', orig: 'Arrival', year: 2016,
      genres: ['фантастика', 'драма', 'детектив'],
      desc: 'Лингвист пытается понять язык прибывших на Землю пришельцев — и время перестаёт быть линейным.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/21cd67b0e243.jpg',
      vector: [0.80, 0.02, 0.50, 0.95, 0.30, 0.60, 0.70, 0.20, 0.40, 0.85] },

    { id: 'her', title: 'Она', orig: 'Her', year: 2013,
      genres: ['фантастика', 'мелодрама', 'драма'],
      desc: 'Одинокий писатель влюбляется в операционную систему с искусственным интеллектом.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/10fd04eac15b.png',
      vector: [0.80, 0.25, 0.10, 0.90, 0.65, 0.30, 0.75, 0.35, 0.35, 0.70] },

    { id: 'shawshank', title: 'Побег из Шоушенка', orig: 'The Shawshank Redemption', year: 1994,
      genres: ['драма', 'криминал'],
      desc: 'Банкир, осуждённый за убийство, десятилетиями хранит надежду и выстраивает побег из тюрьмы.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/7a0567b954c7.jpg',
      vector: [0.95, 0.05, 0.40, 0.02, 0.15, 0.60, 0.60, 0.25, 0.50, 0.60] },

    { id: 'amelie', title: 'Амели', orig: 'Le Fabuleux Destin d\'Amélie Poulain', year: 2001,
      genres: ['комедия', 'мелодрама', 'драма'],
      desc: 'Застенчивая официантка решает тайно устроить счастье окружающим — и находит своё.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/0b2b59fc5bb3.jpg',
      vector: [0.50, 0.75, 0.10, 0.05, 0.55, 0.20, 0.40, 0.85, 0.15, 0.65] },

    { id: 'eternal-sunshine', title: 'Вечное сияние чистого разума', orig: 'Eternal Sunshine of the Spotless Mind', year: 2004,
      genres: ['драма', 'фантастика', 'мелодрама'],
      desc: 'Бывшие возлюбленные стирают друг друга из памяти — но чувство пробивается через процедуру.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/0e799c6cb484.jpg',
      vector: [0.80, 0.35, 0.15, 0.60, 0.70, 0.35, 0.75, 0.30, 0.40, 0.60] },

    { id: 'drive', title: 'Драйв', orig: 'Drive', year: 2011,
      genres: ['триллер', 'криминал', 'нуар'],
      desc: 'Каскадёр-водитель ночью работает на преступников — и втягивается в кровавую разборку ради соседки.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/36322d9e6a5d.jpg',
      vector: [0.60, 0.02, 0.75, 0.05, 0.30, 0.80, 0.70, 0.05, 0.70, 0.60] },

    { id: 'mad-max-fury-road', title: 'Безумный Макс: Дорога ярости', orig: 'Mad Max: Fury Road', year: 2015,
      genres: ['фантастика', 'боевик', 'приключения'],
      desc: 'В постапокалиптической пустыне Макс и Фуриоза бегут от тирана, не останавливая погоню.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/466c4f9e6519.jpg',
      vector: [0.30, 0.05, 0.60, 0.85, 0.05, 0.85, 0.10, 0.30, 0.50, 0.20] },

    { id: 'pride-prejudice-2005', title: 'Гордость и предубеждение', orig: 'Pride & Prejudice', year: 2005,
      genres: ['мелодрама', 'драма'],
      desc: 'Элизабет Беннет и гордый мистер Дарси проходят путь от предубеждений к любви в Англии XIX века.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/999ab2cbd53d.jpg',
      vector: [0.70, 0.30, 0.05, 0.02, 0.90, 0.15, 0.40, 0.50, 0.15, 0.55] },

    { id: 'up', title: 'Вверх', orig: 'Up', year: 2009,
      genres: ['анимация', 'приключения', 'комедия'],
      desc: 'Старик привязывает к дому тысячи шаров и летит в Южную Америку — с неожиданным юным попутчиком.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/f3004b8565e3.jpg',
      vector: [0.70, 0.55, 0.15, 0.50, 0.50, 0.30, 0.55, 0.70, 0.30, 0.40] },

    { id: 'coco', title: 'Тайна Коко', orig: 'Coco', year: 2017,
      genres: ['анимация', 'приключения', 'музыка'],
      desc: 'Мальчик попадает в Страну мёртвых и раскрывает семейную тайну, чтобы вернуться и играть музыку.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/71ca7f80c7fc.jpg',
      vector: [0.65, 0.50, 0.15, 0.60, 0.55, 0.25, 0.50, 0.80, 0.25, 0.35] },

    { id: 'social-network', title: 'Социальная сеть', orig: 'The Social Network', year: 2010,
      genres: ['драма', 'биография'],
      desc: 'История создания Facebook: амбиции, дружба, предательство и судебные войны основателей.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e7d375f85299.jpg',
      vector: [0.80, 0.15, 0.40, 0.15, 0.05, 0.60, 0.50, 0.10, 0.35, 0.50] },

    { id: 'whiplash', title: 'Одержимость', orig: 'Whiplash', year: 2014,
      genres: ['драма', 'музыка'],
      desc: 'Юный барабанщик и жестокий педагог идут к совершенству по лезвию психологического насилия.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/2366214d3a5a.jpg',
      vector: [0.80, 0.02, 0.40, 0.02, 0.05, 0.85, 0.45, 0.15, 0.40, 0.45] },

    { id: 'slumdog-millionaire', title: 'Миллионер из трущоб', orig: 'Slumdog Millionaire', year: 2008,
      genres: ['драма', 'мелодрама'],
      desc: 'Юноша из трущоб Мумбаи отвечает на вопросы «Кто хочет стать миллионером?» — его жизнь и есть подсказки.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/3bcfa53c18a4.jpg',
      vector: [0.80, 0.30, 0.35, 0.02, 0.60, 0.60, 0.45, 0.50, 0.45, 0.40] },

    { id: 'moonlight', title: 'Лунный свет', orig: 'Moonlight', year: 2016,
      genres: ['драма'],
      desc: 'Три этапа жизни мальчика из Майами: взросление, отрицание себя и поздняя встреча с первой любовью.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/c42a9764eadb.jpg',
      vector: [0.90, 0.05, 0.15, 0.02, 0.35, 0.30, 0.85, 0.15, 0.50, 0.85] },

    { id: 'knives-out', title: 'Достать ножи', orig: 'Knives Out', year: 2019,
      genres: ['комедия', 'детектив', 'криминал'],
      desc: 'Частный детектив расследует смерть богатого романиста среди семьи, полной наследников и лжецов.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/4bf9ab8c7441.jpg',
      vector: [0.50, 0.60, 0.80, 0.02, 0.10, 0.70, 0.25, 0.45, 0.35, 0.30] },

    { id: 'spider-verse', title: 'Человек-паук: Паутина вселенных', orig: 'Spider-Man: Into the Spider-Verse', year: 2018,
      genres: ['анимация', 'фантастика', 'приключения'],
      desc: 'Подросток Майлз Моралес становится Человеком-пауком и встречает героев из параллельных миров.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/9fcd23da1866.jpg',
      vector: [0.50, 0.55, 0.30, 0.85, 0.20, 0.50, 0.20, 0.75, 0.15, 0.25] },

    { id: 'spirited-away', title: 'Унесённые призраками', orig: 'Sen to Chihiro no Kamikakushi', year: 2001,
      genres: ['анимация', 'фантастика', 'приключения'],
      desc: 'Девочка Чихиро попадает в мир духов и работает в бане, чтобы спасти родителей и вернуться домой.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/888bb3696fcd.jpg',
      vector: [0.60, 0.40, 0.25, 0.85, 0.15, 0.40, 0.50, 0.55, 0.35, 0.85] },

    { id: 'truman-show', title: 'Шоу Трумана', orig: 'The Truman Show', year: 1998,
      genres: ['драма', 'комедия', 'фантастика'],
      desc: 'Труман не знает, что вся его жизнь — телешоу, и однажды решает проверить край мира.',
      posterUrl: 'https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/ae59def95307.jpg',
      vector: [0.75, 0.45, 0.35, 0.60, 0.15, 0.50, 0.45, 0.50, 0.35, 0.65] }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
