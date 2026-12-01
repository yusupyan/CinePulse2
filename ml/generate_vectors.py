#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CinePulse — генератор векторов фильмов (ML, k-NN регрессия).

Методология
-----------
Каталог из 250 фильмов (IMDb Top 250) получает 10-мерные векторы
характеристик тем же методом, что и PreferenceVector пользователя:

    [драма, комедия, триллер, фантастика, мелодрама,
     напряжённость, меланхоличность, позитивность, мрачность, созерцательность]

Алгоритм:
1. 10 «эталонных» фильмов оценены вручную — каждый максимизирует ОДНО
   измерение (= 1.0), остальные координаты реалистично низкие.
2. Каждый фильм описывается признаковым вектором (multi-hot жанров +
   multi-hot настроений + нормализованное десятилетие + one-hot регион).
3. Для каждого не-эталонного фильма вычисляется косинусная близость к
   10 эталонам; вектор фильма = softmax(sim * T) * vector(ref_i).
4. Добавляется небольшое гауссовов шум (std=0.02) для реализма,
   значения обрезаются в [0, 1].

Формула:
    vector(film) = Σ_i  softmax(sim(film, ref_i) * T) * vector(ref_i)

Запуск:
    python3 ml/generate_vectors.py
"""

import os
import re
import math
import random

# ---------------------------------------------------------------------------
# Пути
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMDB_LIST = "/home/z/my-project/upload/Pasted Content_1796159747781.txt"
OUT_JS = os.path.join(BASE_DIR, "js", "data", "movies.js")

# ---------------------------------------------------------------------------
# Словари признаков (фиксированный порядок = порядок координат multi-hot)
# ---------------------------------------------------------------------------
# 22 жанра (английский тег -> русское название)
GENRES_EN = [
    "drama", "comedy", "thriller", "scifi", "romance", "action", "adventure",
    "crime", "horror", "animation", "war", "biography", "detective", "family",
    "musical", "sport", "history", "western", "documentary", "noir", "fantasy",
    "music",
]
GENRE_RU = {
    "drama": "драма", "comedy": "комедия", "thriller": "триллер",
    "scifi": "фантастика", "romance": "мелодрама", "action": "боевик",
    "adventure": "приключения", "crime": "криминал", "horror": "ужасы",
    "animation": "анимация", "war": "военный", "biography": "биография",
    "detective": "детектив", "family": "семейный", "musical": "мюзикл",
    "sport": "спортивный", "history": "история", "western": "вестерн",
    "documentary": "документальный", "noir": "нуар", "fantasy": "фэнтези",
    "music": "музыка",
}

# 15 настроений
MOODS = [
    "drama", "comedy", "thriller", "scifi", "romance", "tension", "melancholy",
    "positivity", "darkness", "contemplative", "adventure", "violence",
    "emotional", "surreal", "epic",
]

# 5 регионов
REGIONS = ["us", "eu", "asia", "in", "other"]

GENRE_IDX = {g: i for i, g in enumerate(GENRES_EN)}
MOOD_IDX = {m: i for i, m in enumerate(MOODS)}
REGION_IDX = {r: i for i, r in enumerate(REGIONS)}

FEATURE_DIMS = len(GENRES_EN) + len(MOODS) + 1 + len(REGIONS)  # 22+15+1+5 = 43

# ---------------------------------------------------------------------------
# 10 эталонных фильмов и их ручные векторы
# ---------------------------------------------------------------------------
# Порядок координат вектора:
# [драма, комедия, триллер, фантастика, мелодрама,
#  напряжённость, меланхоличность, позитивность, мрачность, созерцательность]
REF_CRITERIA = {
    1:   "drama",          # Побег из Шоушенка
    143: "comedy",         # В джазе только девушки
    20:  "thriller",       # Семь
    108: "scifi",          # 2001: Космическая одиссея
    119: "romance",        # Амели
    22:  "tension",        # Молчание ягнят
    27:  "melancholy",     # Жизнь прекрасна
    12:  "positivity",     # Форрест Гамп
    7:   "darkness",       # Список Шиндлера
    223: "contemplative",  # Токийская повесть
}

# Каждое измерение-критерий = 1.0; указанные «moderate/high» вторичные
# черты сохранены (по ТЗ), остальные координаты — низкие, но не ноль.
REF_VECTORS = {
    # drama=1.0 (Shawshank): умеренные созерцательность и меланхоличность
    1:   [1.00, 0.05, 0.15, 0.05, 0.05, 0.20, 0.50, 0.10, 0.20, 0.50],
    # comedy=1.0 (Some Like It Hot): умеренная позитивность
    143: [0.10, 1.00, 0.05, 0.05, 0.20, 0.10, 0.05, 0.50, 0.05, 0.10],
    # thriller=1.0 (Se7en): высокие напряжённость и мрачность
    20:  [0.15, 0.02, 1.00, 0.05, 0.02, 0.80, 0.15, 0.02, 0.80, 0.10],
    # scifi=1.0 (2001): высокая созерцательность
    108: [0.10, 0.02, 0.05, 1.00, 0.02, 0.10, 0.10, 0.05, 0.10, 0.80],
    # romance=1.0 (Amelie): умеренные позитивность и меланхоличность
    119: [0.10, 0.20, 0.05, 0.02, 1.00, 0.05, 0.40, 0.45, 0.05, 0.20],
    # tension=1.0 (Silence of the Lambs): высокие триллер и мрачность
    22:  [0.10, 0.02, 0.80, 0.02, 0.02, 1.00, 0.15, 0.02, 0.80, 0.10],
    # melancholy=1.0 (Life is Beautiful): умеренные драма и позитивность
    27:  [0.45, 0.20, 0.05, 0.02, 0.15, 0.15, 1.00, 0.45, 0.20, 0.20],
    # positivity=1.0 (Forrest Gump): умеренные комедия и драма
    12:  [0.45, 0.45, 0.05, 0.02, 0.20, 0.10, 0.15, 1.00, 0.10, 0.20],
    # darkness=1.0 (Schindler's List): высокие драма и меланхоличность
    7:   [0.70, 0.02, 0.10, 0.02, 0.05, 0.20, 0.70, 0.05, 1.00, 0.20],
    # contemplative=1.0 (Tokyo Story): умеренные меланхоличность и драма
    223: [0.45, 0.05, 0.05, 0.02, 0.10, 0.10, 0.45, 0.15, 0.15, 1.00],
}

# ---------------------------------------------------------------------------
# Постеры, сохранённые из исходного js/data/movies.js
# (ключ — ранг фильма в списке IMDb Top 250)
# ---------------------------------------------------------------------------
POSTERS = {
    1:   "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/7a0567b954c7.jpg",
    3:   "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/4273b5e4b631.jpg",
    12:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e6074b365017.jpg",
    13:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/178d66b19a71.jpg",
    17:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/1ca757c8a0fc.jpg",
    20:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/c1901b6f4832.jpg",
    32:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/888bb3696fcd.jpg",
    35:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/2872fc430afd.jpg",
    41:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/2366214d3a5a.jpg",
    59:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/20969bf7ab4d.jpg",
    62:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/9fcd23da1866.jpg",
    75:  "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/71ca7f80c7fc.jpg",
    101: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/0e799c6cb484.jpg",
    106: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/f3004b8565e3.jpg",
    119: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/0b2b59fc5bb3.jpg",
    123: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/ae59def95307.jpg",
    190: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/466c4f9e6519.jpg",
    200: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/4d5df5b7e292.jpg",
    205: "https://z-cdn.chatglm.cn/image-search-mcp/images-ppt/e2a0c87327cd.jpg",
}

# ---------------------------------------------------------------------------
# Метаданные 250 фильмов
# Ключ — ранг в списке IMDb. Значение — кортеж:
#   (id_or_None, orig_title, genres_en, moods_en, region, desc_ru)
# Жанры на русском выводятся автоматически через GENRE_RU.
# ---------------------------------------------------------------------------
FILM_DATA = {
    1: (None, "The Shawshank Redemption", ["drama", "crime"], ["drama", "melancholy", "contemplative", "tension"], "us", "Банкир, несправедливо осуждённый за убийство, десятилетиями хранит надежду и готовит побег из тюрьмы."),
    2: (None, "The Godfather", ["drama", "crime"], ["drama", "tension", "darkness", "epic"], "us", "Глава мафиозного клана Корлеоне передаёт власть сыну, а семья погружается в кровь и предательство."),
    3: (None, "The Dark Knight", ["thriller", "action", "crime"], ["thriller", "tension", "darkness", "violence"], "us", "Бэтмен противостоит Джокеру — анархисту, ввергшему Готэм в хаос невозможного выбора."),
    4: (None, "The Godfather Part II", ["drama", "crime"], ["drama", "tension", "darkness", "melancholy"], "us", "Параллельные истории юного Вито Корлеоне и его сына Майкла, удерживающего империю любой ценой."),
    5: (None, "The Lord of the Rings: The Return of the King", ["fantasy", "adventure", "drama"], ["epic", "adventure", "tension", "positivity", "emotional"], "us", "Последняя битва за Средиземье: Фродо несёт Кольцо к Роковой горе, а армии людей держат последний строй."),
    6: (None, "12 Angry Men", ["drama", "crime"], ["drama", "tension", "contemplative"], "us", "Двенадцать присяжных в душной комнате решают судьбу подростка — один сомневающийся против одиннадцати."),
    7: (None, "Schindler's List", ["drama", "war", "biography", "history"], ["darkness", "drama", "melancholy", "emotional"], "us", "Немецкий промышленник спасает больше тысячи евреев от холокоста, рискуя всем."),
    8: (None, "The Lord of the Rings: The Fellowship of the Ring", ["fantasy", "adventure", "action"], ["epic", "adventure", "tension", "emotional"], "us", "Хоббит Фродо наследует магическое кольцо и отправляется с Братством в опасный путь, чтобы уничтожить его."),
    9: (None, "Pulp Fiction", ["thriller", "crime", "drama"], ["thriller", "violence", "surreal", "darkness"], "us", "Переплетённые истории боксёра, гангстеров и пары грабителей в жестоком и остроумном Лос-Анджелесе."),
    10: (None, "The Lord of the Rings: The Two Towers", ["fantasy", "adventure", "action"], ["epic", "adventure", "tension", "darkness"], "us", "Братство распалось: Фродо идёт к Мордору, а Арагорн защищает народ Рохана от полчищ Сарумана."),
    11: (None, "The Good, the Bad and the Ugly", ["western", "adventure"], ["adventure", "tension", "violence", "epic"], "eu", "Трое охотников за золотом сходятся в поисках клада посреди Гражданской войны в Америке."),
    12: (None, "Forrest Gump", ["drama", "comedy", "romance"], ["positivity", "comedy", "drama", "romance"], "us", "Простодушный человек из Алабамы проживает жизнь, случайно переплетённую с историей США."),
    13: (None, "Inception", ["scifi", "thriller", "action"], ["scifi", "thriller", "tension", "surreal", "contemplative"], "us", "Команда «экстракторов» проникает в чужие сны, чтобы внедрить идею в сознание магната."),
    14: (None, "Fight Club", ["drama", "thriller"], ["thriller", "darkness", "violence", "surreal", "tension"], "us", "Офисный клерк и харизматичный бунтарь создают подпольный бойцовский клуб, перерастающий в движение."),
    15: (None, "Star Wars: Episode V - The Empire Strikes Back", ["scifi", "adventure", "action"], ["scifi", "adventure", "tension", "darkness", "epic"], "us", "Повстанцы терпят поражение от Империи, Люк учится у Йоды и узнаёт страшную тайну своего происхождения."),
    16: (None, "The Matrix", ["scifi", "action"], ["scifi", "thriller", "tension", "surreal", "contemplative"], "us", "Хакер узнаёт, что реальность — иллюзия, созданная машинами, и присоединяется к восстанию."),
    17: (None, "Interstellar", ["scifi", "drama", "adventure"], ["scifi", "contemplative", "melancholy", "tension", "emotional"], "us", "Группа исследователей отправляется через червоточину, чтобы найти человечеству новый дом."),
    18: (None, "Goodfellas", ["drama", "crime", "biography"], ["drama", "thriller", "violence", "darkness"], "us", "Взлёт и падение гангстера Генри Хилла, предавшего своих ради защиты свидетелей."),
    19: (None, "One Flew Over the Cuckoo's Nest", ["drama", "comedy"], ["drama", "melancholy", "darkness", "comedy"], "us", "Бунтарь притворяется сумасшедшим, чтобы избежать тюрьмы, и встречает жестокую медсестру в психбольнице."),
    20: (None, "Se7en", ["thriller", "crime", "noir"], ["thriller", "tension", "darkness"], "us", "Два детектива выслеживают маньяка, наказывающего жертв по семи смертным грехам."),
    21: (None, "It's a Wonderful Life", ["drama", "romance", "family"], ["drama", "positivity", "melancholy", "emotional"], "us", "Отчаявшийся бизнесмен собирается покончить с собой, но ангел показывает, как изменилась бы жизнь без него."),
    22: (None, "The Silence of the Lambs", ["thriller", "crime", "horror", "detective"], ["tension", "thriller", "darkness"], "us", "Юная агент ФБР обращается за помощью к гениальному психопату-каннибалу, чтобы поймать маньяка."),
    23: (None, "Saving Private Ryan", ["war", "drama"], ["tension", "darkness", "violence", "drama", "emotional"], "us", "Отряд отправляется за линию фронта, чтобы вернуть домой мать, потерявшую трёх сыновей."),
    24: (None, "Seven Samurai", ["drama", "action", "adventure"], ["epic", "adventure", "tension", "drama", "contemplative"], "asia", "Деревенские крестьяне нанимают семерых самураев защитить их от бандитов в феодальной Японии."),
    25: (None, "The Green Mile", ["drama", "fantasy", "crime"], ["drama", "melancholy", "darkness", "contemplative", "emotional"], "us", "Тюремный охранник становится свидетелем чудес осуждённого, наделённого даром исцеления."),
    26: (None, "City of God", ["drama", "crime"], ["drama", "tension", "darkness", "violence"], "other", "Двое мальчиков из фавел Рио растут в жестокости гетто: один становится фотографом, другой — наркобароном."),
    27: (None, "Life Is Beautiful", ["comedy", "drama", "war"], ["melancholy", "drama", "positivity", "romance"], "eu", "Отец превращает интернирование в лагерь в игру, чтобы спасти сына от ужаса реальности."),
    28: (None, "Terminator 2: Judgment Day", ["scifi", "action", "thriller"], ["scifi", "thriller", "tension", "violence"], "us", "Киборг возвращается из будущего, чтобы защитить юного Джона Коннора от жидкометаллического убийцы."),
    29: (None, "Back to the Future", ["scifi", "comedy", "adventure"], ["scifi", "comedy", "positivity", "adventure"], "us", "Подросток отправляется на машине времени в 1955-й и случайно мешает знакомству своих родителей."),
    30: (None, "Star Wars", ["scifi", "adventure", "action"], ["scifi", "adventure", "epic", "positivity"], "us", "Люк Скайуокер суждено спасти принцессу и сразиться с тёмной Империей за судьбу галактики."),
    31: (None, "Gladiator", ["action", "drama", "adventure"], ["epic", "adventure", "tension", "darkness", "drama"], "us", "Преданный генерал становится гладиатором и мстит императору, погубившему его семью."),
    32: (None, "Spirited Away", ["animation", "fantasy", "adventure"], ["contemplative", "melancholy", "emotional", "surreal", "adventure"], "asia", "Девочка Чихиро попадает в мир духов и работает в бане, чтобы спасти родителей и вернуться домой."),
    33: (None, "The Pianist", ["drama", "war", "biography", "music"], ["drama", "darkness", "melancholy", "contemplative"], "eu", "Еврейский пианист скрывается в руинах Варшавы, переживая ужасы оккупации и холокоста."),
    34: (None, "Kill Bill: The Whole Bloody Affair", ["action", "thriller", "crime"], ["action", "thriller", "violence", "surreal"], "us", "Невеста выходит из комы и методично истребляет отряд наёмников, причастных к резне в день её свадьбы."),
    35: (None, "Parasite", ["thriller", "drama", "comedy"], ["thriller", "drama", "tension", "darkness", "comedy"], "asia", "Бедная семья хитростью проникает в дом богачей — и история оборачивается тёмной стороной."),
    36: (None, "Grave of the Fireflies", ["animation", "drama", "war"], ["melancholy", "darkness", "drama", "emotional"], "asia", "Двое сирот пытаются выжить в Японии последних дней Второй мировой войны."),
    37: (None, "Harakiri", ["drama", "adventure"], ["drama", "tension", "darkness", "contemplative"], "asia", "Бедный самурай просит разрешения на ритуальное самоубийство во дворе клана и раскрывает их жестокое лицемерие."),
    38: (None, "The Lion King", ["animation", "adventure", "drama", "family"], ["drama", "adventure", "positivity", "melancholy", "emotional"], "us", "Львёнок Симба бежит от судьбы после гибели отца, но должен вернуться и стать истинным королём."),
    39: (None, "Psycho", ["thriller", "horror", "noir", "detective"], ["thriller", "tension", "darkness", "surreal"], "us", "Секретарша скрывается с деньгами и останавливается в мотеле тихого человека с властевой матерью."),
    40: (None, "The Departed", ["thriller", "crime", "drama"], ["thriller", "tension", "drama", "darkness"], "us", "Полицейский под прикрытием и крот в полиции охотятся друг на друга под носом у бостонского мафиози."),
    41: (None, "Whiplash", ["drama", "music"], ["drama", "tension", "darkness", "emotional"], "us", "Юный барабанщик и жестокий педагог идут к совершенству по лезвию психологического насилия."),
    42: (None, "The Prestige", ["thriller", "drama", "detective"], ["thriller", "tension", "surreal", "darkness", "contemplative"], "us", "Два иллюзиониста-соперника переходят все грани в одержимом соперничестве за идеальный трюк."),
    43: (None, "American History X", ["drama", "crime"], ["drama", "darkness", "violence", "tension"], "us", "Бывший скинхед пытается уберечь младшего брата от пути ненависти, осознавая цену своих убеждений."),
    44: (None, "Spider-Man: Across the Spider-Verse", ["animation", "scifi", "adventure"], ["scifi", "adventure", "tension", "surreal"], "us", "Майлз Моралес путешествует по паутине вселенных и сталкивается с угрозой, разрывающей саму реальность."),
    45: (None, "Cinema Paradiso", ["drama", "romance"], ["drama", "melancholy", "romance", "contemplative", "emotional"], "eu", "Успешный режиссёр вспоминает детство в маленьком сицилийском городке и дружбу с киномехаником."),
    46: (None, "Leon: The Professional", ["thriller", "crime", "drama"], ["thriller", "tension", "violence", "melancholy", "drama"], "eu", "Одинокий киллер приютил девочку, потерявшую семью от рук коррумпированного копа, и учит её своему ремеслу."),
    47: (None, "Casablanca", ["drama", "romance", "war"], ["drama", "romance", "melancholy", "tension"], "us", "Владелец кафе в Касабланке встречает бывшую любовь и помогает ей и мужу бежать от нацистов."),
    48: (None, "Intouchables", ["comedy", "drama", "biography"], ["comedy", "positivity", "drama", "emotional"], "eu", "Богатый парализованный аристократ нанимает помощником дерзкого парня из предместий — и обретает вкус к жизни."),
    49: (None, "The Usual Suspects", ["thriller", "crime", "detective"], ["thriller", "tension", "surreal", "darkness"], "us", "После резни в порту единственный выживший рассказывает запутанную историю таинственного Кайзера Созе."),
    50: (None, "Django Unchained", ["western", "drama", "action"], ["action", "drama", "violence", "tension"], "us", "Освобождённый раб становится охотником за головами и отправляется спасать жену с плантации жестокого рабовладельца."),
    51: (None, "Alien", ["scifi", "horror", "thriller"], ["scifi", "thriller", "tension", "darkness"], "us", "Экипаж космического буксира сталкивается с совершенным хищником, пробравшимся на корабль."),
    52: (None, "Rear Window", ["thriller", "detective", "noir"], ["thriller", "tension", "contemplative"], "us", "Прикованный к креслу фотограф через окно наблюдает за соседями и начинает подозревать убийство."),
    53: (None, "Modern Times", ["comedy", "drama"], ["comedy", "positivity", "drama", "contemplative"], "us", "Бродяжка Чаплин противостоит бездушному конвейеру фабрики и встречает юную беспризорницу."),
    54: (None, "Once Upon a Time in the West", ["western", "drama"], ["epic", "drama", "tension", "melancholy", "contemplative"], "eu", "Гармонист и беглый преступник сходятся в борьбе с хладнокровным убийцей за землю с водой на Диком Западе."),
    55: (None, "WALL-E", ["animation", "scifi", "adventure", "family"], ["scifi", "positivity", "romance", "contemplative", "emotional"], "us", "Маленький робот-мусорщик на покинутой Земле влюбляется в робота ЕВУ и отправляется в космос за человечеством."),
    56: (None, "City Lights", ["comedy", "drama", "romance"], ["comedy", "romance", "melancholy", "positivity", "emotional"], "us", "Бродяжка влюбляется в слепую цветочницу и пытается добыть деньги, чтобы вернуть ей зрение."),
    57: (None, "Apocalypse Now", ["war", "drama", "adventure"], ["darkness", "surreal", "tension", "drama", "contemplative"], "us", "Капитан получает задание найти и убить обезумевшего полковника Курца в джунглях Камбоджи."),
    58: (None, "Avengers: Infinity War", ["scifi", "action", "adventure"], ["scifi", "action", "tension", "darkness", "epic"], "us", "Мстители и вся галактика пытаются остановить Таноса, собирающего камни бесконечности для щелчка."),
    59: (None, "Memento", ["thriller", "noir", "detective"], ["thriller", "tension", "surreal", "darkness", "contemplative"], "us", "Человек без краткосрочной памяти расследует убийство жены, оставляя себе записки-подсказки."),
    60: (None, "Dune: Part Two", ["scifi", "adventure", "drama"], ["scifi", "epic", "tension", "contemplative", "drama"], "us", "Пол Атрейдес объединяется с фрименами пустыни, чтобы отомстить и исполнить пророчество о Муад'Дибе."),
    61: (None, "Raiders of the Lost Ark", ["adventure", "action"], ["adventure", "action", "tension", "epic"], "us", "Археолог Индиана Джонс соревнуется с нацистами в поисках легендарного Ковчега Завета."),
    62: (None, "Spider-Man: Into the Spider-Verse", ["animation", "scifi", "adventure"], ["scifi", "adventure", "positivity", "surreal"], "us", "Подросток Майлз Моралес становится Человеком-пауком и встречает героев из параллельных миров."),
    63: (None, "The Lives of Others", ["drama", "thriller"], ["drama", "tension", "melancholy", "contemplative", "darkness"], "eu", "Агент штази, подслушивая диссидента-драматурга, начинает сомневаться в системе, которой служит."),
    64: (None, "Sunset Boulevard", ["drama", "noir"], ["drama", "melancholy", "darkness", "contemplative"], "us", "Неудавшийся сценарист попадает в плен к забытой звезде немого кино с безумными планами возвращения."),
    65: (None, "Witness for the Prosecution", ["detective", "drama", "thriller"], ["thriller", "tension", "drama", "contemplative"], "us", "Пожилой адвокат берётся защищать обвиняемого в убийстве, а его жена-свидетель путает все карты."),
    66: (None, "Paths of Glory", ["war", "drama"], ["drama", "darkness", "tension", "contemplative"], "us", "Французский полковник защищает трёх солдат, отданных под трибунал за трусость после самоубийственной атаки."),
    67: (None, "Inglourious Basterds", ["action", "drama", "war"], ["action", "tension", "violence", "darkness", "comedy"], "us", "Отряд еврейских солдат и кинозвезда в оккупированном Париже готовят покушение на лидеров Третьего рейха."),
    68: (None, "The Shining", ["horror", "thriller", "detective"], ["darkness", "tension", "surreal", "thriller"], "us", "Писатель-алкоголик зимует с семьёй в пустом отеле и постепенно сходит с ума."),
    69: (None, "The Great Dictator", ["comedy", "drama", "war"], ["comedy", "drama", "positivity", "darkness"], "us", "Еврейский парикмахер, похожий на тирана Хинкеля, волей случая оказывается на его месте."),
    70: (None, "High and Low", ["detective", "drama", "thriller"], ["thriller", "tension", "drama", "contemplative"], "asia", "Обувной магнат сталкивается с выбором: платить выкуп за чужого ребёнка или потерять своё дело."),
    71: (None, "Aliens", ["scifi", "action", "horror"], ["scifi", "action", "tension", "violence", "darkness"], "us", "Рипли возвращается на планету колонистов и встречает целый улей совершенных хищников."),
    72: (None, "Avengers: Endgame", ["scifi", "action", "adventure"], ["scifi", "action", "epic", "positivity", "emotional"], "us", "Выжившие Мстители пытаются обратить вспять уничтожение Таноса путешествиями во времени."),
    73: (None, "Good Will Hunting", ["drama", "romance"], ["drama", "melancholy", "positivity", "contemplative", "emotional"], "us", "Юный гений-дворник из Бостона проходит терапию у психолога и учится принимать себя."),
    74: (None, "12th Fail", ["drama", "biography"], ["drama", "positivity", "emotional"], "in", "Юноша из бедной деревни преодолевает коррупцию и провалы на пути к мечте стать полицейским."),
    75: (None, "Coco", ["animation", "adventure", "family", "music"], ["positivity", "melancholy", "emotional", "adventure", "drama"], "us", "Мальчик попадает в Страну мёртвых и раскрывает семейную тайну, чтобы вернуться и играть музыку."),
    76: (None, "Toy Story", ["animation", "comedy", "family", "adventure"], ["comedy", "positivity", "adventure", "emotional"], "us", "Игрушки мальчика Энди живут своей жизнью и соперничают за внимание, пока не теряются в большом мире."),
    77: (None, "The Dark Knight Rises", ["action", "thriller", "drama"], ["action", "thriller", "tension", "darkness", "epic"], "us", "Сломленный Брюс Уэйн возвращается, чтобы противостоять революционеру Бэйну, захватившему Готэм."),
    78: (None, "Amadeus", ["drama", "biography", "music", "history"], ["drama", "melancholy", "contemplative", "emotional"], "eu", "Завистливый придворный композитор вспоминает свою одержимость и соперничество с гениальным Моцартом."),
    79: (None, "Your Name", ["animation", "romance", "fantasy"], ["romance", "melancholy", "positivity", "surreal", "emotional"], "asia", "Парень и девушка, живущие в разных городах, начинают меняться телами и пытаются найти друг друга."),
    80: (None, "3 Idiots", ["comedy", "drama"], ["comedy", "positivity", "drama", "emotional"], "in", "Трое студентов инженерного колледжа бросают вызов давлению системы и ищут своё призвание."),
    81: (None, "Braveheart", ["war", "drama", "history", "action"], ["epic", "action", "drama", "violence", "darkness"], "us", "Шотландец Уильям Уоллес поднимает восстание против английского владычества после гибели жены."),
    82: (None, "Das Boot", ["war", "drama", "thriller"], ["tension", "darkness", "drama", "contemplative"], "eu", "Экипаж немецкой подлодки во Второй мировой переживает удушающую клаустрофобию охоты и глубинных бомб."),
    83: (None, "Princess Mononoke", ["animation", "fantasy", "adventure"], ["epic", "adventure", "darkness", "contemplative", "emotional"], "asia", "Проклятый юноша ищет исцеление и оказывается между духами леса и людьми, губящими природу."),
    84: (None, "The Witch's Forest", ["fantasy", "horror", "drama"], ["darkness", "tension", "surreal", "contemplative"], "us", "В проклятом лесу разворачивается мрачная история о древнем зле и тех, кто осмелился в него войти."),
    85: (None, "Attack on Titan: The Last Attack", ["animation", "fantasy", "action"], ["action", "tension", "darkness", "violence", "epic"], "asia", "Финальная битва человечества против титанов решает судьбу мира в эпическом противостоянии."),
    86: (None, "Oldboy", ["thriller", "drama", "crime", "detective"], ["thriller", "tension", "darkness", "violence", "surreal"], "asia", "Мужчина, заточённый в одиночной камере 15 лет, выходит и ищет того, кто разрушил его жизнь."),
    87: (None, "Dr. Strangelove", ["comedy", "war"], ["comedy", "darkness", "surreal", "contemplative"], "us", "Безумный генерал запускает ядерный удар по СССР, и кабинет президента пытается предотвратить конец света."),
    88: (None, "The Odyssey", ["fantasy", "adventure", "drama"], ["epic", "adventure", "contemplative", "drama"], "us", "Царь Итаки Одиссей десять лет пробивается домой сквозь мифы и испытания после Троянской войны."),
    89: (None, "American Beauty", ["drama", "comedy"], ["drama", "melancholy", "darkness", "contemplative", "surreal"], "us", "Потерявшийся в кризисе бюрократ влюбляется в подругу дочери и переосмысляет свою благополучную жизнь."),
    90: (None, "Capernaum", ["drama", "crime"], ["drama", "melancholy", "darkness", "emotional"], "other", "Двенадцатилетний беженец из трущоб Бейрута подаёт в суд на родителей за то, что дали ему жизнь."),
    91: (None, "Singin' in the Rain", ["comedy", "romance", "musical", "music"], ["comedy", "positivity", "romance"], "us", "Звезда немого кино переживает переход к звуку и влюбляется в юную хористку в золотом Голливуде."),
    92: (None, "Once Upon a Time in America", ["drama", "crime"], ["drama", "melancholy", "violence", "darkness", "epic"], "us", "Друзья детства из еврейского гетто Нью-Йорка вырастают в гангстеров и проходят через десятилетия."),
    93: (None, "Joker", ["drama", "thriller", "crime"], ["drama", "darkness", "tension", "melancholy"], "us", "Неудачник-комик Готэма срывается в насилие и становится символом хаоса в расколотом городе."),
    94: (None, "Toy Story 3", ["animation", "comedy", "family", "adventure"], ["comedy", "positivity", "melancholy", "emotional", "adventure"], "us", "Повзрослевший Энди собирается в колледж, а игрушки попадают в детский сад и устраивают побег."),
    95: (None, "Star Wars: Episode VI - Return of the Jedi", ["scifi", "adventure", "action"], ["scifi", "adventure", "epic", "positivity"], "us", "Люк спасает отца от тёмной стороны, а повстанцы наносят Империи последний удар."),
    96: (None, "Come and See", ["war", "drama"], ["darkness", "drama", "surreal", "tension", "emotional"], "other", "Белорусский мальчик вступает в партизаны и проходит через ад оккупации, теряя детство."),
    97: (None, "Incendies", ["drama", "war", "detective"], ["drama", "darkness", "melancholy", "tension", "emotional"], "other", "Близнецы после смерти матери отправляются на Ближний Восток разгадывать её тайну и своё происхождение."),
    98: (None, "Requiem for a Dream", ["drama", "thriller"], ["drama", "darkness", "tension", "melancholy", "surreal"], "us", "Четверо наркоманов скатываются в бездну зависимости, теряя мечты и себя."),
    99: (None, "Ikiru", ["drama", "biography"], ["drama", "melancholy", "contemplative", "emotional"], "asia", "Бюрократ, узнав о смертельном диагнозе, ищет смысл в последних месяцах и обретает его в детской площадке."),
    100: (None, "The Hunt", ["drama", "thriller"], ["drama", "tension", "darkness", "melancholy"], "eu", "Ложно обвинённый в насилии над ребёнком, воспитатель теряет всё в маленьком обществе."),
    101: (None, "Eternal Sunshine of the Spotless Mind", ["drama", "scifi", "romance"], ["romance", "melancholy", "surreal", "drama", "emotional"], "us", "Бывшие возлюбленные стирают друг друга из памяти — но чувство пробивается через процедуру."),
    102: (None, "The Apartment", ["comedy", "drama", "romance"], ["comedy", "romance", "melancholy", "drama"], "us", "Скромный клерк, сдающий начальникам свою квартиру для свиданий, влюбляется в лифтёршу."),
    103: (None, "Lawrence of Arabia", ["drama", "adventure", "biography", "war"], ["epic", "adventure", "contemplative", "drama"], "eu", "Британский офицер объединяет арабские племена в восстании против Османской империи в пустыне."),
    104: (None, "Heat", ["thriller", "crime", "drama"], ["thriller", "tension", "drama", "violence"], "us", "Профессиональный вор и одержимый детектив сходятся в личной войне по ночам Лос-Анджелеса."),
    105: (None, "Scarface", ["drama", "crime", "thriller"], ["drama", "violence", "darkness", "tension"], "us", "Кубинский беженец Тони Монтана поднимается на вершину наркоторговли Майами и падает в насилии."),
    106: (None, "Up", ["animation", "comedy", "adventure", "family"], ["comedy", "positivity", "melancholy", "adventure", "emotional"], "us", "Старик привязывает к дому тысячи шаров и летит в Южную Америку — с неожиданным юным попутчиком."),
    107: (None, "Reservoir Dogs", ["thriller", "crime"], ["thriller", "tension", "violence", "darkness"], "us", "После неудачного ограбления бандиты пытаются понять, кто из них — внедрённый полицейский."),
    108: (None, "2001: A Space Odyssey", ["scifi", "adventure"], ["scifi", "contemplative", "surreal"], "us", "От обезьяны с костью к звёздному вратам: сага об искусственном интеллекте и эволюции человечества."),
    109: (None, "Double Indemnity", ["detective", "noir", "thriller", "crime"], ["thriller", "tension", "darkness", "contemplative"], "us", "Страховой агент и жена клиента замышляют идеальное убийство ради страховки."),
    110: (None, "Taare Zameen Par", ["drama", "family"], ["drama", "positivity", "melancholy", "emotional"], "in", "Маленький мальчик с дислексией страдает в школе, пока не встречает учителя, который видит в нём звезду."),
    111: (None, "North by Northwest", ["thriller", "detective", "adventure"], ["thriller", "tension", "adventure"], "us", "Рекламщика ошибочно принимают за шпиона и преследуют через всю Америку агенты и полиция."),
    112: (None, "Full Metal Jacket", ["war", "drama"], ["darkness", "tension", "surreal", "drama"], "us", "Две части: жестокая муштра новобранцев и абсурд войны в разрушенном Хюэ."),
    113: (None, "I'm Still Here", ["drama", "biography"], ["drama", "melancholy", "tension", "emotional"], "other", "Семья переживает исчезновение отца при военной диктатуре и хранит его память годами."),
    114: (None, "A Separation", ["drama", "detective"], ["drama", "tension", "melancholy", "contemplative"], "in", "Развод пары и уход престарелого отца запускают цепь конфликтов, в которой нет правых."),
    115: (None, "Die Hard", ["action", "thriller"], ["action", "thriller", "tension", "violence"], "us", "Полицейский на рождественской вечеринке один противостоит террористам, захватившим небоскрёб."),
    116: (None, "Indiana Jones and the Last Crusade", ["adventure", "action"], ["adventure", "action", "comedy", "tension"], "us", "Индиана Джонс отправляется на поиски Святого Грааля и спасает отца, похищенного нацистами."),
    117: (None, "M", ["thriller", "crime", "detective", "noir"], ["thriller", "tension", "darkness", "contemplative"], "eu", "Полиция и криминальный мир Берлина одновременно охотятся на серийного детского убийцу."),
    118: (None, "To Kill a Mockingbird", ["drama", "detective"], ["drama", "positivity", "melancholy", "contemplative", "emotional"], "us", "Адвокат на Юге защищает чернокожего, ложно обвинённого в насилии, пока дети наблюдают расизм близко."),
    119: (None, "Amelie", ["comedy", "romance", "drama"], ["romance", "positivity", "melancholy", "comedy", "contemplative"], "eu", "Застенчивая официантка решает тайно устроить счастье окружающим — и находит своё."),
    120: (None, "Citizen Kane", ["drama", "detective", "biography"], ["drama", "melancholy", "contemplative", "darkness"], "us", "Журналист разгадывает смысл последнего слова магната — «розовый бутон» — и раскрывает его жизнь."),
    121: (None, "Vertigo", ["thriller", "romance", "noir", "detective"], ["thriller", "tension", "surreal", "melancholy", "romance"], "us", "Детектив с боязнью высоты следит за женой друга и влюбляется в неё в Сан-Франциско."),
    122: (None, "The Sting", ["crime", "comedy", "detective"], ["comedy", "tension", "thriller", "adventure"], "us", "Два афериста из Чикаго 30-х задумывают сложную месть мафиози, убившему их товарища."),
    123: (None, "The Truman Show", ["drama", "comedy", "scifi"], ["drama", "contemplative", "surreal", "comedy"], "us", "Труман не знает, что вся его жизнь — телешоу, и однажды решает проверить край мира."),
    124: (None, "The Wolf of Wall Street", ["drama", "comedy", "crime", "biography"], ["comedy", "drama", "darkness", "tension"], "us", "Брокер Джордан Белфорт строит империю на жадности и наркотиках, пока ФБР идёт по следу."),
    125: (None, "A Clockwork Orange", ["scifi", "thriller", "crime"], ["scifi", "darkness", "surreal", "violence", "tension"], "eu", "Подросток-насильник проходит программу условного исправления и теряет волю выбирать добро и зло."),
    126: (None, "1917", ["war", "drama", "action"], ["tension", "drama", "action", "darkness"], "eu", "Двое британских солдат получают задание пересечь линию фронта и предупредить отряд о засаде."),
    127: (None, "Metropolis", ["scifi", "drama"], ["scifi", "contemplative", "surreal", "drama"], "eu", "В городе будущего сын правителя опускается в подземелье к рабочим и влюбляется в пророчицу Марию."),
    128: (None, "Shutter Island", ["thriller", "detective", "drama"], ["thriller", "tension", "surreal", "darkness", "contemplative"], "us", "Маршал расследует исчезновение пациентки психбольницы на острове и теряет связь с реальностью."),
    129: (None, "Snatch", ["crime", "comedy", "thriller"], ["comedy", "thriller", "tension", "violence"], "eu", "Лондонские бандиты, боксёры и воры наперегонки гоняются за украденным бриллиантом."),
    130: (None, "Downfall", ["drama", "war", "biography", "history"], ["drama", "darkness", "tension", "melancholy"], "eu", "Последние дни Гитлера в бункере под развалинами Берлина в апреле 1945 года."),
    131: (None, "L.A. Confidential", ["crime", "thriller", "noir", "detective"], ["thriller", "tension", "darkness", "drama"], "us", "Трое очень разных копов в коррумпированном Лос-Анджелесе 50-х раскрывают сеть убийств и подстав."),
    132: (None, "Green Book", ["drama", "comedy", "biography", "music"], ["drama", "comedy", "positivity", "emotional"], "us", "Грубоватый вышибала-итальянец возит чернокожего пианиста по южным штатам 60-х годов."),
    133: (None, "Dangal", ["drama", "biography", "sport"], ["drama", "positivity", "tension", "emotional"], "in", "Бывший борец тренирует дочерей стать чемпионками, ломая стереотипы о девочках в спорте."),
    134: (None, "Bicycle Thieves", ["drama", "crime"], ["drama", "melancholy", "contemplative", "emotional"], "eu", "Безработный отец в послевоенном Риме ищет украденный велосипед, без которого потеряет работу."),
    135: (None, "Judgment at Nuremberg", ["drama", "history", "war"], ["drama", "darkness", "contemplative", "tension"], "us", "Американский судья ведёт процесс над немецкими судьями и сталкивается с вопросом вины при тирании."),
    136: (None, "Jurassic Park", ["scifi", "adventure", "thriller"], ["scifi", "adventure", "tension", "thriller"], "us", "Учёные и внуки миллиардера оказываются в парке с возрождёнными динозаврами, вышедшими из-под контроля."),
    137: (None, "Batman Begins", ["action", "thriller", "drama", "crime"], ["action", "thriller", "tension", "darkness", "drama"], "us", "Брюс Уэйн проходит обучение у Лиги теней и возвращается в Готэм, чтобы стать Бэтменом."),
    138: (None, "Oppenheimer", ["drama", "biography", "history"], ["drama", "tension", "darkness", "contemplative", "emotional"], "us", "Физик Роберт Оппенгеймер руководит Манхэттенским проектом и платит совестью за атомную бомбу."),
    139: (None, "For a Few Dollars More", ["western", "action"], ["adventure", "tension", "violence", "epic"], "eu", "Два охотника за головами объединяются, чтобы взять неуловимого бандита и его банду."),
    140: (None, "Woman in the Dunes", ["drama", "thriller"], ["drama", "surreal", "contemplative", "tension", "melancholy"], "asia", "Энтомолог попадает в ловушку: жители заставляют его вечно выкапывать песок вместе с женщиной."),
    141: (None, "There Will Be Blood", ["drama", "biography"], ["drama", "darkness", "tension", "melancholy", "contemplative"], "us", "Алчный нефтепромышленник начала века строит империю и разрушает всё человеческое вокруг."),
    142: (None, "Hamilton", ["drama", "musical", "biography", "history"], ["drama", "positivity", "comedy", "epic"], "us", "Музыкальная сага о жизни Александра Гамильтона и рождении Америки в хип-хопе и рэпе."),
    143: (None, "Some Like It Hot", ["comedy", "romance", "crime"], ["comedy", "positivity", "romance"], "us", "Два музыканта, случайно ставших свидетелями мафиозной расправы, бегут во Флориду под видом женщин."),
    144: (None, "Taxi Driver", ["drama", "crime", "thriller"], ["drama", "darkness", "tension", "melancholy", "violence"], "us", "Одинокий ночной таксист Нью-Йорка сползает в безумие и решает «очистить» город."),
    145: (None, "The Father", ["drama", "detective"], ["drama", "melancholy", "tension", "emotional"], "eu", "Старик, теряющий память из-за деменции, пытается понять, что реально, пока дочь ищет ему сиделку."),
    146: (None, "The Sixth Sense", ["thriller", "detective", "horror", "drama"], ["thriller", "tension", "surreal", "melancholy", "darkness"], "us", "Мальчик видит мёртвых людей, и психолог-неудачник пытается ему помочь — с неожиданным финалом."),
    147: (None, "All About Eve", ["drama", "comedy"], ["drama", "melancholy", "tension", "contemplative"], "us", "Молодая поклонница внедряется в жизнь стареющей звезды театра и крадёт её славу."),
    148: (None, "The Kid", ["comedy", "drama", "family"], ["comedy", "melancholy", "positivity", "emotional", "drama"], "us", "Бродяжка Чаплин находит брошенного младенца и растит его пять лет, пока власти не хотят забрать."),
    149: (None, "Ran", ["drama", "war", "history"], ["epic", "drama", "darkness", "melancholy", "contemplative"], "asia", "Стареющий лорд делит царство между тремя сыновьями и теряет всё в огне предательства и войны."),
    150: (None, "The Thing", ["horror", "scifi", "thriller"], ["tension", "darkness", "thriller", "scifi", "surreal"], "us", "Учёные антарктической станции сталкиваются с инопланетным существом, имитирующим своих жертв."),
    151: (None, "Prisoners", ["thriller", "drama", "detective", "crime"], ["thriller", "tension", "darkness", "drama", "melancholy"], "us", "Отцы двух пропавших девочек идут на всё, чтобы найти похитителя, пока детектив ведёт свою охоту."),
    152: (None, "Casino", ["drama", "crime", "biography"], ["drama", "violence", "tension", "darkness"], "us", "Игрок руководит казино мафии в Лас-Вегасе, пока дружба с гангстером и жена разрушают империю."),
    153: (None, "No Country for Old Men", ["thriller", "crime", "drama"], ["thriller", "tension", "darkness", "violence", "contemplative"], "us", "Случайный свидетель забирает чемодан денег и бежит от хладнокровного киллера и стареющего шерифа."),
    154: (None, "Top Gun: Maverick", ["action", "drama"], ["action", "tension", "positivity", "adventure"], "us", "Постаревший лётчик-ас тренирует молодых выпускников для невыполнимой миссии и сталкивается с прошлым."),
    155: (None, "Kill Bill: Vol. 1", ["action", "thriller", "crime"], ["action", "thriller", "violence", "surreal"], "us", "Невеста выходит из комы и начинает методично истреблять свой бывший отряд наёмников."),
    156: (None, "Pan's Labyrinth", ["fantasy", "drama", "war"], ["darkness", "surreal", "melancholy", "drama", "contemplative"], "eu", "Девочка в фашистской Испании бежит от жестокости в мир тёмных сказок и опасных испытаний фавна."),
    157: (None, "Unforgiven", ["western", "drama"], ["drama", "darkness", "violence", "tension", "contemplative"], "us", "Состарившийся убийца берётся за последнее дело и снова берёт в руки ружьё ради мести."),
    158: (None, "A Beautiful Mind", ["drama", "biography", "detective"], ["drama", "surreal", "melancholy", "contemplative", "emotional"], "us", "Гениальный математик-шизофреник борется с галлюцинациями и выигрывает Нобелевскую премию."),
    159: (None, "Howl's Moving Castle", ["animation", "fantasy", "romance", "adventure"], ["romance", "positivity", "surreal", "adventure", "emotional"], "asia", "Девушка, превращённая ведьмой в старуху, ищет спасения в бродячем замке волшебника Хаула."),
    160: (None, "The Treasure of the Sierra Madre", ["adventure", "drama", "western"], ["adventure", "drama", "tension", "darkness", "contemplative"], "us", "Двое бродяг ищут золото в горах Мексики и сходят с ума от жадности и паранойи."),
    161: (None, "Klaus", ["animation", "comedy", "family", "adventure"], ["comedy", "positivity", "emotional", "melancholy"], "eu", "Ленивый почтальон в мрачном городке на севере выдумывает историю о добром леснике — и рождается Санта."),
    162: (None, "Finding Nemo", ["animation", "adventure", "comedy", "family"], ["comedy", "positivity", "adventure", "emotional"], "us", "Отец-рыбка пересекает океан в поисках сына, похищенного ныряльщиком."),
    163: (None, "Project End of the World", ["scifi", "drama", "thriller"], ["scifi", "darkness", "tension", "contemplative"], "us", "Команда сталкивается с последними днями человечества в научно-фантастическом фильме о конце света."),
    164: (None, "The Elephant Man", ["drama", "biography", "history"], ["drama", "melancholy", "darkness", "contemplative", "emotional"], "eu", "Уродливый Джон Меррик спасён врачом из человеческого выставочного балагана и обретает достоинство."),
    165: (None, "Yojimbo", ["action", "thriller", "adventure"], ["action", "thriller", "tension", "violence", "contemplative"], "asia", "Ронин-самурай натравливает два враждующих клана друг на друга в раздираемом бандитами городке."),
    166: (None, "The Great Escape", ["war", "adventure", "thriller", "drama"], ["adventure", "tension", "drama", "positivity"], "eu", "Союзные военнопленные организуют массовый побег из немецкого лагеря через подкопы."),
    167: (None, "Demon Slayer: Infinity Castle", ["animation", "fantasy", "action"], ["action", "tension", "violence", "darkness", "emotional"], "asia", "Танджиро и его друзья проникают в бесконечную крепость для финальной битвы с демонами."),
    168: (None, "Monty Python and the Holy Grail", ["comedy", "adventure", "fantasy"], ["comedy", "positivity", "surreal", "adventure"], "eu", "Король Артур и рыцари в абсурдном квесте за Граалем сталкиваются с французами, кроликом и кокосами."),
    169: (None, "Dial M for Murder", ["detective", "thriller", "noir", "crime"], ["thriller", "tension", "contemplative", "darkness"], "us", "Бывший теннисист замышляет идеальное убийство жены, но план даёт сбой."),
    170: (None, "The Secret in Their Eyes", ["detective", "drama", "thriller"], ["drama", "thriller", "melancholy", "tension", "romance"], "other", "Судебный клерк десятилетиями не может забыть нераскрытое убийство и свою несбывшуюся любовь."),
    171: (None, "Gone with the Wind", ["drama", "romance", "war", "history"], ["drama", "romance", "melancholy", "epic", "emotional"], "us", "Своенравная Скарлетт переживает Гражданскую войну, потерю и любовь к непостижимому Ретту Батлеру."),
    172: (None, "Lock, Stock and Two Smoking Barrels", ["crime", "comedy", "thriller"], ["comedy", "thriller", "tension", "violence"], "eu", "Четверо друзей-картёжщиков проигрывают мафиози и придумывают ограбление, чтобы расплатиться."),
    173: (None, "Catch Me If You Can", ["comedy", "drama", "crime", "biography"], ["comedy", "positivity", "adventure", "drama"], "us", "Подросток подделывает чеки на миллионы и уходит от ФБР, пока агент не начинает игру в кошки-мышки."),
    174: (None, "Chinatown", ["detective", "drama", "noir", "thriller"], ["thriller", "tension", "darkness", "drama", "contemplative"], "us", "Частный детектив в Лос-Анджелесе 30-х раскрывает коррупционную аферу с водой и семейные тайны."),
    175: (None, "V for Vendetta", ["scifi", "thriller", "drama"], ["scifi", "thriller", "tension", "darkness", "drama"], "eu", "В тоталитарной Британии будущего таинственный мститель в маске ведёт девушку к восстанию."),
    176: (None, "Dead Poets Society", ["drama", "comedy"], ["drama", "positivity", "melancholy", "contemplative", "emotional"], "us", "Новый учитель литературы учит мальчиков-аристократов «ловить миг» и думать своей головой."),
    177: (None, "Inside Out", ["animation", "comedy", "family", "drama"], ["comedy", "positivity", "melancholy", "emotional", "contemplative"], "us", "В голове девочки, переезжающей в новый город, пять эмоций пытаются справиться с кризисом."),
    178: (None, "Harry Potter and the Deathly Hallows: Part 2", ["fantasy", "adventure", "drama"], ["epic", "adventure", "tension", "darkness", "emotional"], "eu", "Гарри, Рон и Гермиона ищут крестражи и сходятся с Волан-де-Мортом в последней битве за Хогвартс."),
    179: (None, "Trainspotting", ["drama", "crime"], ["drama", "darkness", "surreal", "melancholy", "comedy"], "eu", "Группа эдинбургских героинщиков между зависимостью и попыткой вырваться в нормальную жизнь."),
    180: (None, "Three Billboards Outside Ebbing, Missouri", ["drama", "crime", "comedy"], ["drama", "darkness", "comedy", "tension", "melancholy"], "us", "Мать убитой девушки арендует три билборда против бездействия полиции и раскалывает городок."),
    181: (None, "The Best of Youth", ["drama", "family"], ["drama", "melancholy", "contemplative", "emotional", "epic"], "eu", "Два брата из Рима проживают сорок лет — от 60-х до 2000-х — сквозь семью, политику и любовь."),
    182: (None, "Barry Lyndon", ["drama", "adventure", "war", "history"], ["drama", "contemplative", "melancholy", "epic"], "eu", "Ирландский авантюрист XVIII века пробивается в аристократию через войны, браки и падения."),
    183: (None, "Rashomon", ["detective", "drama", "crime"], ["drama", "surreal", "contemplative", "darkness", "tension"], "asia", "Разные свидетели убийства самурая рассказывают несовместимые версии — истина ускользает."),
    184: (None, "The Bridge on the River Kwai", ["war", "drama", "adventure"], ["drama", "tension", "contemplative", "epic"], "eu", "Британские военнопленные строят мост для японцев, а командование засылает диверсантов его взорвать."),
    185: (None, "Ben-Hur", ["drama", "adventure", "war", "history"], ["epic", "adventure", "drama", "tension", "emotional"], "us", "Иудейский князь, преданный и порабощённый римлянами, проходит через гонки колесниц и месть."),
    186: (None, "The Wild Robot", ["animation", "scifi", "adventure", "family"], ["scifi", "positivity", "emotional", "melancholy", "adventure"], "us", "Робот, выброшенный на необитаемый остров, учится у животных быть матерью гусёнка."),
    187: (None, "Hacksaw Ridge", ["war", "drama", "biography"], ["tension", "drama", "violence", "positivity", "emotional"], "us", "Пацифист-медик отказывается брать оружие и спасает десятки солдат под огнём на Окинаве."),
    188: (None, "Warrior", ["drama", "sport"], ["drama", "tension", "emotional", "melancholy"], "us", "Два брата-бойца ММА сходятся в клетке ради семьи, денег и искупления прошлого."),
    189: (None, "Ratatouille", ["animation", "comedy", "family", "adventure"], ["comedy", "positivity", "adventure", "emotional"], "us", "Гений-крысёнок мечтает стать шеф-поваром и тайно помогает неумелому помощнику в парижском ресторане."),
    190: (None, "Mad Max: Fury Road", ["scifi", "action", "adventure"], ["scifi", "action", "tension", "adventure", "surreal"], "us", "В постапокалиптической пустыне Макс и Фуриоза бегут от тирана, не останавливая погоню."),
    191: (None, "Million Dollar Baby", ["drama", "sport"], ["drama", "melancholy", "darkness", "tension", "emotional"], "us", "Суровый тренер берётся за упрямую боксёршу, и они вместе доходят до трагического финала."),
    192: (None, "Children of Heaven", ["drama", "family"], ["drama", "melancholy", "positivity", "emotional"], "in", "Брат и сестра из бедной тегеранской семьи делят одни ботинки и тайком пытаются вернуть утраченное."),
    193: (None, "Fargo", ["crime", "drama", "thriller"], ["thriller", "tension", "darkness", "comedy", "drama"], "us", "Беременная шериф расследует нелепое убийство, нанятое заезжим автомобильным менеджером."),
    194: (None, "My Neighbor Totoro", ["animation", "fantasy", "family"], ["positivity", "melancholy", "contemplative", "emotional", "surreal"], "asia", "Две сестры переезжают в деревню и знакомятся с лесными духами, пока мать лежит в больнице."),
    195: (None, "Gran Torino", ["drama", "crime"], ["drama", "tension", "melancholy", "positivity", "emotional"], "us", "Престарелый ветеран-расист защищает от банды соседей-азиатов и находит в них семью."),
    196: (None, "How to Train Your Dragon", ["animation", "fantasy", "adventure", "family"], ["adventure", "positivity", "emotional", "comedy"], "us", "Викинг-неудачник дружит с драконом и меняет отношения своего народа с крылатыми."),
    197: (None, "12 Years a Slave", ["drama", "biography", "history"], ["drama", "darkness", "melancholy", "tension", "emotional"], "us", "Свободный чернокожий похищен в рабство и двенадцать лет выносит жестокость плантаций Юга."),
    198: (None, "Memories of Murder", ["detective", "drama", "thriller", "crime"], ["thriller", "tension", "darkness", "melancholy", "drama"], "asia", "Два деревенских детектива охотятся за серийным убийцей в Корее 80-х и заходят в тупик."),
    199: (None, "Raging Bull", ["drama", "biography", "sport"], ["drama", "darkness", "violence", "melancholy", "tension"], "us", "Чемпион-боксёр на ринге и вне его разрушает себя ревностью, насилием и паранойей."),
    200: (None, "The Grand Budapest Hotel", ["comedy", "adventure", "crime"], ["comedy", "positivity", "melancholy", "adventure", "contemplative"], "eu", "Легендарный консьерж отеля и его портье ввязываются в охоту за украденной картиной."),
    201: (None, "Monsters, Inc.", ["animation", "comedy", "family", "fantasy"], ["comedy", "positivity", "adventure", "emotional"], "us", "Два профессиональных «пугателя» случайно привозят ребёнка в мир монстров и пытаются вернуть её."),
    202: (None, "Before Sunrise", ["romance", "drama"], ["romance", "melancholy", "positivity", "contemplative", "emotional"], "eu", "Американец и француженка знакомятся в поезде и прогуливают ночь по Вене, понимая, что влюбляются."),
    203: (None, "Blade Runner", ["scifi", "noir", "thriller"], ["scifi", "contemplative", "darkness", "melancholy", "thriller"], "us", "Охотник за репликантами в неоновом Лос-Анджелесе ловит беглецов и сомневается в своей человечности."),
    204: (None, "Ford v Ferrari", ["drama", "biography", "sport"], ["drama", "tension", "positivity", "adventure", "emotional"], "us", "Конструктор и гонщик строят для Ford революционный болид, чтобы обойти Ferrari в Ле-Мане."),
    205: (None, "Gone Girl", ["thriller", "drama", "detective", "crime"], ["thriller", "tension", "darkness", "drama", "surreal"], "us", "Жена героя пропадает в годовщину свадьбы, и пресса с полицией раскручивают его как убийцу."),
    206: (None, "Jaws", ["thriller", "adventure", "horror"], ["thriller", "tension", "darkness", "adventure"], "us", "Шеф полиции, ихтиолог и моряк охотятся на гигантскую акулу, терроризирующую курортный городок."),
    207: (None, "Chainsaw Man - The Movie: Reze Arc", ["animation", "fantasy", "action"], ["action", "darkness", "violence", "surreal", "romance"], "asia", "Дэндзи влюбляется в загадочную Резу, скрывающую связь с оружейным заговором и демонами."),
    208: (None, "In the Name of the Father", ["drama", "biography", "history"], ["drama", "darkness", "melancholy", "tension", "emotional"], "eu", "Ирландец, ложно обвинённый в теракте, и его отец десятилетиями сидят в тюрьме и борются за оправдание."),
    209: (None, "Spider-Man: No Way Home", ["scifi", "action", "adventure"], ["scifi", "action", "adventure", "positivity", "emotional"], "us", "После раскрытия личности Питер просит Доктора Стрэндже стереть память и открывает мультивселенную."),
    210: (None, "A Silent Voice", ["animation", "drama", "romance"], ["drama", "melancholy", "romance", "emotional", "contemplative"], "asia", "Бывший хулиган ищет прощения у глухой девочки, над которой издевался в школе, и учится принимать себя."),
    211: (None, "Wild Tales", ["comedy", "drama", "thriller", "crime"], ["comedy", "darkness", "tension", "thriller", "surreal"], "other", "Шесть историй о мести, ярости и абсурде повседневности, доведённых до предела."),
    212: (None, "The Gold Rush", ["comedy", "adventure", "family"], ["comedy", "positivity", "melancholy", "adventure"], "us", "Бродяжка-золотопатель на Аляске ищет золото, выживает в хижине и влюбляется в танцовщицу салона."),
    213: (None, "Mary and Max", ["animation", "drama", "comedy"], ["drama", "melancholy", "comedy", "positivity", "emotional"], "other", "Девочка из Австралии и нью-йоркский аутист двадцать лет переписываются и спасают друг друга от одиночества."),
    214: (None, "Sherlock Jr.", ["comedy", "detective"], ["comedy", "surreal", "contemplative", "adventure"], "us", "Киномеханик засыпает и врывается в фильм на экране, превращаясь в гениального детектива."),
    215: (None, "Rocky", ["drama", "sport"], ["drama", "positivity", "melancholy", "emotional", "tension"], "us", "Неудачник-боксёр из Филадельфии получает невероятный шанс на бой за титул и находит себя."),
    216: (None, "Pirates of the Caribbean: The Curse of the Black Pearl", ["adventure", "fantasy", "action"], ["adventure", "action", "comedy", "tension", "positivity"], "us", "Кузнец и эксцентричный пират Джек Воробей спасают губернаторскую дочь от проклятой команды."),
    217: (None, "Logan", ["scifi", "drama", "action"], ["drama", "melancholy", "darkness", "action", "emotional"], "us", "Постаревший Росомаха сопровождает девочку-мутанта к убежищу в мире, где мутанты исчезают."),
    218: (None, "The Deer Hunter", ["drama", "war"], ["drama", "darkness", "tension", "melancholy", "emotional"], "us", "Друзья из заводского городка уходят на войну во Вьетнам и возвращаются навсегда сломленными."),
    219: (None, "The Wages of Fear", ["thriller", "drama", "adventure"], ["thriller", "tension", "drama", "darkness"], "eu", "Отчаявшиеся мужчины везут грузовики с нитроглицерином по горным дорогам, чтобы потушить нефтяной пожар."),
    220: (None, "The General", ["comedy", "adventure", "war"], ["comedy", "adventure", "action", "positivity"], "us", "Машинист преследует угнанный северянами локомотив и спасает невесту в годы Гражданской войны."),
    221: (None, "Mr. Smith Goes to Washington", ["drama", "comedy"], ["drama", "positivity", "comedy", "emotional"], "us", "Наивный юный сенатор обнаруживает коррупцию и держит бесконечный флибустьер за правду."),
    222: (None, "Maharaja", ["thriller", "drama", "crime", "detective"], ["thriller", "tension", "darkness", "violence", "drama"], "in", "Парикмахер ищет вора, укравшего мусорное ведро, за которым скрывается страшная личная тайна."),
    223: (None, "Tokyo Story", ["drama", "family"], ["contemplative", "melancholy", "drama", "emotional"], "asia", "Пожилая пара из провинции приезжает к взрослым детям в Токио и сталкивается с равнодушием времени."),
    224: (None, "The Sound of Music", ["musical", "romance", "family", "biography"], ["romance", "positivity", "emotional", "comedy"], "us", "Юная монашка становится гувернанткой семерых детей овдовевшего капитана и возвращает музыку в дом."),
    225: (None, "A Quiet Place Part II", ["horror", "thriller", "scifi"], ["tension", "thriller", "darkness", "scifi"], "us", "Семья без слуха выходит в постапокалиптический мир, где твари убивают по звуку."),
    226: (None, "La Haine", ["drama", "crime"], ["drama", "tension", "darkness", "melancholy", "violence"], "eu", "Трое парней из парижского гетто бродят сутки после беспорядков, не зная, кто из них доживёт до утра."),
    227: (None, "Spotlight", ["drama", "detective", "biography", "crime"], ["drama", "tension", "contemplative", "emotional"], "us", "Команда журналистов расследует системное насилие священников Бостона и выходит на церковный заговор."),
    228: (None, "The Terminator", ["scifi", "action", "thriller"], ["scifi", "action", "thriller", "tension", "darkness"], "us", "Киборг из будущего отправлен убить мать будущего лидера сопротивления, но защитник пришёл следом."),
    229: (None, "The Best Years of Our Lives", ["drama", "war"], ["drama", "melancholy", "positivity", "emotional", "contemplative"], "us", "Трое ветеранов возвращаются домой после войны и пытаются найти место в изменившейся Америке."),
    230: (None, "Wild Strawberries", ["drama", "biography"], ["contemplative", "melancholy", "drama", "emotional"], "eu", "Стареющий профессор едет за наградой и в воспоминаниях и снах переосмысляет прожитую жизнь."),
    231: (None, "The Third Man", ["detective", "noir", "thriller"], ["thriller", "tension", "darkness", "contemplative"], "eu", "Писатель расследует загадочную гибель друга в послевоенной Вене и выходит на теневого «третьего человека»."),
    232: (None, "On the Waterfront", ["drama", "crime"], ["drama", "tension", "romance", "emotional"], "us", "Боксёр-докер противостоит коррумпированному профсоюзу и поднимается против боссов порта."),
    233: (None, "The Incredibles", ["animation", "scifi", "adventure", "family"], ["adventure", "action", "comedy", "positivity", "tension"], "us", "Семья супергероев, скрывающая силы, вынуждена снова надеть плащи ради спасения мира и друг друга."),
    234: (None, "The Big Lebowski", ["comedy", "crime", "detective"], ["comedy", "surreal", "positivity", "contemplative"], "us", "Безработный лоботряс «Чувак» путает имена и втягивается в абсурдную криминальную аферу с выкупом."),
    235: (None, "Hachi: A Dog's Tale", ["drama", "family", "biography"], ["drama", "melancholy", "emotional"], "us", "Пёс годами ждёт умершего хозяина на вокзале, став символом верности и любви."),
    236: (None, "Before Sunset", ["romance", "drama"], ["romance", "melancholy", "contemplative", "emotional", "positivity"], "eu", "Девять лет спустя мужчина и женщина случайно встречаются в Париже и прогуливают день до его отлёта."),
    237: (None, "The Iron Giant", ["animation", "scifi", "adventure", "family"], ["scifi", "adventure", "positivity", "emotional", "melancholy"], "us", "Мальчик в годы холодной войны прячет дружелюбного гигантского робота от параноидальных военных."),
    238: (None, "The Exorcist", ["horror", "thriller", "detective"], ["darkness", "tension", "thriller", "surreal"], "us", "Мать и священники пытаются изгнать беса, завладевшего маленькой девочкой."),
    239: (None, "Room", ["drama", "thriller", "detective"], ["drama", "tension", "melancholy", "positivity", "emotional"], "other", "Мать и пятилетний сын бегут из замкнутой комнаты, где прожили в плену, и учатся жить в большом мире."),
    240: (None, "Platoon", ["war", "drama"], ["darkness", "tension", "violence", "drama", "contemplative"], "us", "Студент-доброволец во Вьетнаме оказывается между двумя командирами и теряет невинность в джунглях."),
    241: (None, "Hotel Rwanda", ["drama", "war", "biography", "history"], ["drama", "tension", "darkness", "emotional"], "other", "Отельер прячет беженцев в отеле во время геноцида в Руанде, рискуя всем ради спасения."),
    242: (None, "Rush", ["drama", "biography", "sport"], ["drama", "tension", "action", "positivity"], "eu", "Соперничество гонщиков Формулы-1 Лауды и Ханта в сезоне 1976 года, где они толкают друг друга к пределу."),
    243: (None, "The Battle of Algiers", ["war", "drama", "history"], ["tension", "darkness", "drama", "contemplative", "violence"], "other", "Хроника борьбы алжирского Фронта национального освобождения с французской колониальной властью."),
    244: (None, "The Seventh Seal", ["fantasy", "drama"], ["contemplative", "darkness", "melancholy", "surreal", "drama"], "eu", "Рыцарь возвращается из крестового похода и играет в шахматы со смертью, ища смысл в чумной Швеции."),
    245: (None, "Stand by Me", ["drama", "adventure"], ["drama", "melancholy", "positivity", "adventure", "emotional"], "us", "Четверо мальчишек идут по рельсам искать тело погибшего и проживают последнее лето детства."),
    246: (None, "The Wizard of Oz", ["fantasy", "adventure", "family", "musical"], ["adventure", "positivity", "surreal", "comedy", "emotional"], "us", "Девочку Дороти ураганом заносит в волшебную страну, и с друзьями она идёт к волшебнику Изумрудного города."),
    247: (None, "My Father and My Son", ["drama", "comedy"], ["drama", "melancholy", "positivity", "comedy", "emotional"], "other", "Леворадикальный сын возвращается из тюрьмы к отцу-консерватору и пытается помириться ради маленького сына."),
    248: (None, "The Invisible Guest", ["detective", "thriller", "drama", "crime"], ["thriller", "tension", "darkness", "surreal", "contemplative"], "eu", "Успешный бизнесмен обвинён в убийстве любовницы, и его адвокат за одну ночь строит защиту из лжи."),
    249: (None, "The Passion of Joan of Arc", ["drama", "biography", "history"], ["drama", "darkness", "melancholy", "contemplative", "emotional"], "eu", "Девятнадцатилетняя Жанна на суде инквизиции: пытки, вера и пламя в немом крупноплановом шедевре."),
    250: (None, "Gangs of Wasseypur", ["drama", "crime", "action"], ["drama", "violence", "darkness", "tension", "epic"], "in", "Три поколения семейной вендетты в индийском шахтёрском городке разворачиваются на фоне десятилетий."),
}

# Ручные slug'и для фильмов, уже существовавших в исходном movies.js
MANUAL_IDS = {
    1: "shawshank", 3: "dark-knight", 12: "forrest-gump", 13: "inception",
    17: "interstellar", 20: "se7en", 32: "spirited-away", 35: "parasite",
    41: "whiplash", 59: "memento", 62: "spider-verse", 75: "coco",
    101: "eternal-sunshine", 106: "up", 119: "amelie", 123: "truman-show",
    190: "mad-max-fury-road", 200: "grand-budapest", 205: "gone-girl",
    7: "schindlers-list", 22: "silence-of-the-lambs", 27: "life-is-beautiful",
    108: "2001-a-space-odyssey", 143: "some-like-it-hot", 223: "tokyo-story",
}

# ---------------------------------------------------------------------------
# Парсинг списка IMDb Top 250
# ---------------------------------------------------------------------------
YEAR_OVERRIDE = {250: 2012}  # у последней записи отсутствовала строка с годом


def parse_imdb(path):
    """Возвращает {rank: (title_ru, year)} из текстового дампа IMDb."""
    with open(path, "r", encoding="utf-8") as f:
        lines = f.read().split("\n")
    entries = {}
    i = 0
    while i < len(lines):
        m = re.match(r"^#(\d+)$", lines[i].strip())
        if m:
            rank = int(m.group(1))
            title = lines[i + 1].strip() if i + 1 < len(lines) else ""
            year_line = lines[i + 2].strip() if i + 2 < len(lines) else ""
            ym = re.search(r"(\d{4})", year_line)
            year = int(ym.group(1)) if ym else None
            if rank in YEAR_OVERRIDE:
                year = YEAR_OVERRIDE[rank]
            if year is None:
                raise ValueError("Не удалось определить год для ранга %d" % rank)
            entries[rank] = (title, year)
            i += 3
        else:
            i += 1
    return entries


# ---------------------------------------------------------------------------
# Утилиты
# ---------------------------------------------------------------------------
def slugify(s):
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    s = s.strip("-")
    return s or "film"


def feature_vector(gen_en, moods_en, year, region):
    """Multi-hot жанры (22) + multi-hot настроения (15) + декада (1) + регион (5) = 43."""
    v = [0.0] * FEATURE_DIMS
    for g in gen_en:
        if g in GENRE_IDX:
            v[GENRE_IDX[g]] = 1.0
    for m in moods_en:
        if m in MOOD_IDX:
            v[len(GENRES_EN) + MOOD_IDX[m]] = 1.0
    # нормализованное десятилетие по году (1920..2025 -> 0..1)
    decade_norm = max(0.0, min(1.0, (year - 1920) / 105.0))
    v[len(GENRES_EN) + len(MOODS)] = decade_norm
    # one-hot регион
    if region in REGION_IDX:
        v[len(GENRES_EN) + len(MOODS) + 1 + REGION_IDX[region]] = 1.0
    return v


def cosine(a, b):
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


def softmax(logits):
    m = max(logits)
    exps = [math.exp(x - m) for x in logits]
    s = sum(exps)
    return [e / s for e in exps]


def clip01(v):
    return max(0.0, min(1.0, v))


# ---------------------------------------------------------------------------
# k-NN регрессия
# ---------------------------------------------------------------------------
TEMPERATURE = 3.0
NOISE_STD = 0.02


def regress(feat, ref_feats):
    """Возвращает 10-мерный вектор через softmax-взвешенное среднее эталонов."""
    sims = [cosine(feat, rf) for rf in ref_feats]
    weights = softmax([s * TEMPERATURE for s in sims])
    vec = [0.0] * 10
    for w, rv in zip(weights, REF_VECTORS.values()):
        for k in range(10):
            vec[k] += w * rv[k]
    # лёгкий шум для реализма (детерминированный сид)
    vec = [clip01(x + random.gauss(0.0, NOISE_STD)) for x in vec]
    return vec


# ---------------------------------------------------------------------------
# Генерация
# ---------------------------------------------------------------------------
def augment_moods(gen_en, moods_en):
    """Эвристика feature-engineering: чистые боевики (без явной
    позитивности) обычно жёсткие, мрачные и напряжённые — добавляем
    'tension', 'darkness' и 'thriller', чтобы поднять близость к
    эталонам tension (Молчание ягнят) и thriller (Семь) и получить
    адекватные высокие tension/thriller/darkness для action-фильмов.
    На позитивные боевики (Топ Ган, Звёздные войны, Мстители: Финал)
    не распространяется — они сохраняют adventure/epic характер."""
    m = list(moods_en)
    if "action" in gen_en and "positivity" not in m:
        for mood in ("tension", "darkness", "thriller"):
            if mood not in m:
                m.append(mood)
    return m


def build_films():
    parsed = parse_imdb(IMDB_LIST)
    ref_feats = []
    ref_ranks = list(REF_VECTORS.keys())
    for rank in ref_ranks:
        _, orig, gen_en, moods_en, region, _ = FILM_DATA[rank]
        _, year = parsed[rank]
        moods_aug = augment_moods(gen_en, moods_en)
        ref_feats.append(feature_vector(gen_en, moods_aug, year, region))

    films = []
    for rank in range(1, 251):
        id_override, orig, gen_en, moods_en, region, desc = FILM_DATA[rank]
        title, year = parsed[rank]
        genres_ru = [GENRE_RU[g] for g in gen_en]
        film_id = MANUAL_IDS.get(rank) or slugify(orig)
        poster = POSTERS.get(rank, "")
        moods_aug = augment_moods(gen_en, moods_en)

        if rank in REF_VECTORS:
            vector = list(REF_VECTORS[rank])
        else:
            feat = feature_vector(gen_en, moods_aug, year, region)
            vector = regress(feat, ref_feats)

        films.append({
            "id": film_id,
            "title": title,
            "orig": orig,
            "year": year,
            "genres": genres_ru,
            "desc": desc,
            "posterUrl": poster,
            "vector": vector,
        })
    return films


# ---------------------------------------------------------------------------
# Запись movies.js
# ---------------------------------------------------------------------------
def js_str(s):
    """Безопасная JS-строка в одинарных кавычках."""
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def fmt_vec(v):
    return "[" + ", ".join("%.2f" % clip01(x) for x in v) + "]"


def write_js(films, path):
    lines = []
    lines.append("/* ============================================================")
    lines.append(" * CinePulse — каталог фильмов (250, IMDb Top 250)")
    lines.append(" *")
    lines.append(" * Векторы сгенерированы ML-скриптом ml/generate_vectors.py")
    lines.append(" * методом k-NN регрессии по 10 эталонным фильмам.")
    lines.append(" * Порядок координат: [драма, комедия, триллер, фантастика,")
    lines.append(" *  мелодрама, напряжённость, меланхоличность, позитивность,")
    lines.append(" *  мрачность, созерцательность]; значения в [0; 1].")
    lines.append(" * ============================================================ */")
    lines.append("(function (global) {")
    lines.append("  'use strict';")
    lines.append("")
    lines.append("  const CP = global.CP = global.CP || {};")
    lines.append("")
    lines.append("  CP.MOVIES = [")
    for f in films:
        genres = ", ".join(js_str(g) for g in f["genres"])
        entry = (
            "    { id: %s, title: %s, orig: %s, year: %d,\n"
            "      genres: [%s],\n"
            "      desc: %s,\n"
            "      posterUrl: %s,\n"
            "      vector: %s },"
        ) % (
            js_str(f["id"]), js_str(f["title"]), js_str(f["orig"]), f["year"],
            genres,
            js_str(f["desc"]),
            js_str(f["posterUrl"]),
            fmt_vec(f["vector"]),
        )
        lines.append(entry)
    lines.append("  ];")
    lines.append("})(typeof window !== 'undefined' ? window : globalThis);")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
def main():
    random.seed(42)
    films = build_films()
    write_js(films, OUT_JS)

    # Краткий отчёт
    print("Сгенерировано фильмов: %d" % len(films))
    # Проверки
    ids = [f["id"] for f in films]
    assert len(ids) == len(set(ids)), "Обнаружены дубликаты id!"
    for f in films:
        assert len(f["vector"]) == 10, "Вектор не 10-мерный у %s" % f["id"]
        assert all(0.0 <= x <= 1.0 for x in f["vector"]), "Значение вне [0,1] у %s" % f["id"]
        for key in ("id", "title", "orig", "year", "genres", "desc", "posterUrl", "vector"):
            assert key in f, "Нет поля %s у %s" % (key, f.get("id"))
    # Проверка эталонов
    ref_check = {
        1: 0, 143: 1, 20: 2, 108: 3, 119: 4,
        22: 5, 27: 6, 12: 7, 7: 8, 223: 9,
    }
    for rank, dim in ref_check.items():
        idx = rank - 1
        v = films[idx]["vector"]
        assert abs(v[dim] - 1.0) < 1e-9, "Эталон #%d не максимизирует своё измерение" % rank
    print("Файл записан: %s" % OUT_JS)
    print("Все проверки пройдены.")


if __name__ == "__main__":
    main()
