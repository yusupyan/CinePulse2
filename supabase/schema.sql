-- ============================================================
-- CinePulse — схема базы данных Supabase (PostgreSQL)
--
-- Назначение: создать таблицы для пользователей, анкет,
-- оценок и фидбека. Включает Row-Level Security (RLS) —
-- каждый пользователь видит и меняет ТОЛЬКО свои данные.
--
-- Как применить:
--   1. Зайди в Supabase Dashboard → SQL Editor → New query
--   2. Скопируй весь этот файл и вставь в редактор
--   3. Нажми Run (Ctrl+Enter)
--   4. Должно появиться сообщение "Success. No rows returned"
-- ============================================================

-- Включаем расширение для генерации UUID (если ещё не включено)
create extension if not exists "pgcrypto";

-- ============================================================
-- Таблица: profiles
-- Дополняет встроенную auth.users полями приложения (имя, возраст).
-- Создаётся автоматически при регистрации (см. триггер ниже).
-- ============================================================
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 40),
  age_category text not null check (
    age_category in ('до 14', '14–17', '18–24', '25–34', '35–44', '45+')
  ),
  created_at  timestamptz not null default now()
);

-- ============================================================
-- Таблица: questionnaires
-- Одна запись на пользователя (анкета перезаписывается при пересдаче).
-- answers — массив [{id, value}] длины 12
-- vector  — массив из 10 чисел [0;1]
-- ============================================================
create table if not exists public.questionnaires (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  answers      jsonb not null,
  vector       jsonb not null,
  submitted_at timestamptz not null default now(),
  unique (user_id)
);

-- ============================================================
-- Таблица: ratings
-- Оценка фильма от 1 до 5. Одна запись на пользователя+фильм.
-- first_rated_at сохраняется при переоценке — для стабильной
-- сортировки списка «Мои оценки».
-- ============================================================
create table if not exists public.ratings (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  movie_id       text not null,
  value          int  not null check (value between 1 and 5),
  first_rated_at timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, movie_id)
);

-- ============================================================
-- Таблица: feedback
-- Отметки «Интересно» / «Не интересно» по рекомендациям.
-- ============================================================
create table if not exists public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  movie_id   text not null,
  type       text not null check (type in ('interested', 'notInterested')),
  updated_at timestamptz not null default now(),
  unique (user_id, movie_id)
);

-- ============================================================
-- Триггер: автоматическое создание строки profiles при регистрации
-- Когда новый пользователь появляется в auth.users (через
-- supabase.auth.signUp), этот триггер создаёт строку в public.profiles.
-- Но: имя и возраст приходят из metadata регистрации (user_metadata).
-- ============================================================

-- Функция триггера: создаёт профиль с именем и возрастом из metadata
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, name, age_category)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', 'Аноним'),
    coalesce(new.raw_user_meta_data ->> 'ageCategory', '18–24')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Сам триггер: срабатывает после вставки в auth.users
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Row-Level Security (RLS)
-- Главное правило безопасности: пользователь видит и меняет
-- ТОЛЬКО свои данные. Включаем RLS на всех таблицах и прописываем
-- политики «только свои строки».
-- ============================================================

-- Включаем RLS
alter table public.profiles      enable row level security;
alter table public.questionnaires enable row level security;
alter table public.ratings       enable row level security;
alter table public.feedback      enable row level security;

-- ---- profiles ----
-- Пользователь видит только свой профиль
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

-- Пользователь может обновлять свой профиль (имя, возраст)
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Вставку делает только триггер (security definer), пользователю
-- INSERT не нужен — поэтому политику на INSERT не добавляем.

-- ---- questionnaires ----
drop policy if exists "questionnaires_select_own" on public.questionnaires;
create policy "questionnaires_select_own"
  on public.questionnaires for select
  using (auth.uid() = user_id);

drop policy if exists "questionnaires_insert_own" on public.questionnaires;
create policy "questionnaires_insert_own"
  on public.questionnaires for insert
  with check (auth.uid() = user_id);

drop policy if exists "questionnaires_update_own" on public.questionnaires;
create policy "questionnaires_update_own"
  on public.questionnaires for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "questionnaires_delete_own" on public.questionnaires;
create policy "questionnaires_delete_own"
  on public.questionnaires for delete
  using (auth.uid() = user_id);

-- ---- ratings ----
drop policy if exists "ratings_select_own" on public.ratings;
create policy "ratings_select_own"
  on public.ratings for select
  using (auth.uid() = user_id);

drop policy if exists "ratings_insert_own" on public.ratings;
create policy "ratings_insert_own"
  on public.ratings for insert
  with check (auth.uid() = user_id);

drop policy if exists "ratings_update_own" on public.ratings;
create policy "ratings_update_own"
  on public.ratings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "ratings_delete_own" on public.ratings;
create policy "ratings_delete_own"
  on public.ratings for delete
  using (auth.uid() = user_id);

-- ---- feedback ----
drop policy if exists "feedback_select_own" on public.feedback;
create policy "feedback_select_own"
  on public.feedback for select
  using (auth.uid() = user_id);

drop policy if exists "feedback_insert_own" on public.feedback;
create policy "feedback_insert_own"
  on public.feedback for insert
  with check (auth.uid() = user_id);

drop policy if exists "feedback_update_own" on public.feedback;
create policy "feedback_update_own"
  on public.feedback for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "feedback_delete_own" on public.feedback;
create policy "feedback_delete_own"
  on public.feedback for delete
  using (auth.uid() = user_id);

-- ============================================================
-- Готово. Проверка:
--   select * from public.profiles;        -- должна быть пустая
--   select * from public.questionnaires;  -- пустая
--   select * from public.ratings;         -- пустая
--   select * from public.feedback;        -- пустая
--
-- После регистрации первого пользователя в auth.users и profiles
-- появится по строке. Загляни в Table Editor → profiles, чтобы убедиться.
-- ============================================================
