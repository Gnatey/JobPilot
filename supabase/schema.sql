-- JobPilot — schéma Supabase
-- À coller dans Supabase > SQL Editor > New query > Run.
-- Chaque table est protégée par Row Level Security : chaque utilisateur ne voit que ses données.


-- Profil "maître" (toute l'expérience, source de vérité pour générer les CV)
create table if not exists profiles (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Offres analysées
create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  url text,
  source text,                -- linkedin, indeed, france_travail, wttj, autre
  external_id text,           -- id France Travail, etc.
  title text,
  company text,
  location text,
  contract text,
  raw_text text,
  extracted jsonb,            -- infos structurées extraites par Claude
  analysis jsonb,             -- score détaillé + recommandations
  score int,
  decision text,              -- accepted, rejected
  reject_reason text,
  created_at timestamptz not null default now()
);
create index if not exists offers_user_idx on offers(user_id, created_at desc);

-- Candidatures (le "Notion")
create table if not exists applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  offer_id uuid references offers on delete set null,
  company text not null,
  title text not null,
  url text,
  location text,
  contract text,
  status text not null default 'a_postuler',
  channel text,               -- France Travail, LinkedIn, Indeed, WTTJ, Spontanée, Cooptation, Malt...
  cv_variant text,            -- data_bi, ba_amoa, autre
  score int,
  applied_at date,
  next_action_at date,
  contact text,
  salary text,
  notes text,
  last_email_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists applications_user_idx on applications(user_id, updated_at desc);

-- Historique des statuts (pour mesurer délais et taux de conversion)
create table if not exists status_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  application_id uuid not null references applications on delete cascade,
  from_status text,
  to_status text not null,
  changed_at timestamptz not null default now()
);

create or replace function log_status_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into status_history(user_id, application_id, from_status, to_status)
    values (new.user_id, new.id, null, new.status);
  elsif new.status is distinct from old.status then
    insert into status_history(user_id, application_id, from_status, to_status)
    values (new.user_id, new.id, old.status, new.status);
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists applications_status_ins on applications;
create trigger applications_status_ins after insert on applications
  for each row execute function log_status_change();

create or replace function touch_application() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into status_history(user_id, application_id, from_status, to_status)
    values (new.user_id, new.id, old.status, new.status);
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists applications_status_upd on applications;
create trigger applications_status_upd before update on applications
  for each row execute function touch_application();

-- Documents générés (CV, lettres, préparation d'entretien)
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  offer_id uuid references offers on delete cascade,
  application_id uuid references applications on delete set null,
  kind text not null,         -- cv, lettre, prep, relance
  variant text,               -- cible : data_bi, ba_amoa...
  template text,              -- classique, moderne, esn, compact
  reused_from uuid,           -- CV réutilisé depuis un autre document
  content jsonb not null,
  created_at timestamptz not null default now()
);

-- Connexion Gmail (lecture seule)
create table if not exists gmail_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  email text,
  refresh_token text not null,
  last_sync_at timestamptz,
  created_at timestamptz not null default now()
);

-- Emails liés à la recherche d'emploi
create table if not exists emails (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  gmail_id text not null,
  thread_id text,
  from_addr text,
  subject text,
  snippet text,
  received_at timestamptz,
  category text,              -- accuse_reception, refus, entretien, test, offre, relance_recruteur, autre
  application_id uuid references applications on delete set null,
  created_at timestamptz not null default now(),
  unique(user_id, gmail_id)
);

-- Offres recommandées (alertes emploi lues dans Gmail + recherches automatiques)
create table if not exists recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  source text,                -- LinkedIn, Indeed, APEC, France Travail...
  origin text,                -- email, search
  dedupe_key text not null,
  title text,
  company text,
  location text,
  url text,
  snippet text,
  quick_score int,
  matched text[],
  status text not null default 'new',  -- new, analyzed, accepted, rejected
  reject_reason text,          -- trop_senior, lieu, salaire, metier, secteur, contrat, entreprise, autre
  decided_at timestamptz,
  senior boolean not null default false, -- demande plus d'expérience que le profil
  offer_id uuid references offers on delete set null,
  email_id text,
  received_at timestamptz default now(),
  created_at timestamptz not null default now(),
  unique(user_id, dedupe_key)
);

-- Analyses d'auto-amélioration
create table if not exists insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  content jsonb not null,
  created_at timestamptz not null default now()
);

-- Recherches sauvegardées (l'"enquête")
create table if not exists searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  name text,
  criteria jsonb not null,
  auto boolean not null default true,   -- relancée chaque matin
  created_at timestamptz not null default now()
);

-- Row Level Security
do $$
declare t text;
begin
  foreach t in array array['profiles','offers','applications','status_history','documents','gmail_accounts','emails','insights','searches','recommendations']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "own rows" on %I', t);
    execute format('create policy "own rows" on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Diagnostics de CV (questionnaire d'accueil + analyses de CV redéposés)
create table if not exists diagnostics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  kind text not null,          -- onboarding, refresh
  answers jsonb,               -- réponses au questionnaire
  files text[],                -- noms des fichiers déposés
  content jsonb not null,      -- diagnostic
  proposed_profile jsonb,      -- profil proposé (à appliquer ou non)
  applied boolean not null default false,
  created_at timestamptz not null default now()
);
alter table diagnostics enable row level security;
drop policy if exists "own rows" on diagnostics;
create policy "own rows" on diagnostics for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Mise à jour 3 : agenda, entretiens et index de vitesse (identique à migration-3-upgrade.sql)
-- Heure des entretiens (alimente l'agenda et l'affichage du suivi)
alter table applications add column if not exists interview_at timestamptz;

-- Diagnostics de CV (si tu n'avais pas encore lancé migration-2)
create table if not exists diagnostics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  kind text not null,
  answers jsonb,
  files text[],
  content jsonb not null,
  proposed_profile jsonb,
  applied boolean not null default false,
  created_at timestamptz not null default now()
);
alter table diagnostics enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'diagnostics' and policyname = 'own rows') then
    create policy "own rows" on diagnostics for all using (user_id = auth.uid()) with check (user_id = auth.uid());
  end if;
end $$;

-- Index : les pages s'ouvrent plus vite quand la liste grandit
create index if not exists recommendations_todo_idx on recommendations(user_id, status, quick_score desc);
create index if not exists applications_offer_idx on applications(offer_id);
create index if not exists applications_followup_idx on applications(user_id, status, next_action_at);
create index if not exists documents_offer_idx on documents(offer_id, kind, created_at desc);
create index if not exists history_app_idx on status_history(application_id, changed_at desc);
create index if not exists emails_recent_idx on emails(user_id, received_at desc);
create index if not exists offers_url_idx on offers(user_id, url);

-- Mise à jour 4 : site ouvert à plusieurs personnes (identique à upgrade.sql)
-- Quota IA du jour, par personne : protège la clé gratuite partagée.
-- La personne peut lire son compteur mais pas le modifier : seule la fonction spend_ai() l'augmente.
create table if not exists ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default current_date,
  n int not null default 0,
  primary key (user_id, day)
);
alter table ai_usage enable row level security;
drop policy if exists "read own" on ai_usage;
create policy "read own" on ai_usage for select using (user_id = auth.uid());

create or replace function spend_ai(cost int, cap int) returns int
language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  if cost < 1 or cost > 20 then raise exception 'coût invalide'; end if;
  insert into ai_usage(user_id, day, n) values (auth.uid(), current_date, 0) on conflict do nothing;
  update ai_usage set n = n + cost
    where user_id = auth.uid() and day = current_date and n + cost <= cap
    returning n into used;
  return coalesce(used, -1); -- -1 = quota du jour atteint
end $$;
revoke all on function spend_ai(int, int) from public;
grant execute on function spend_ai(int, int) to authenticated;

-- Tâche du matin : qui a été traité en dernier (équité quand il y a plusieurs personnes)
alter table profiles add column if not exists cron_at timestamptz;

-- ===== Limitation des requêtes par personne (mise à jour 5) =====
-- Fenêtre fixe par personne et par « seau » : au-delà de p_max demandes dans p_window secondes, la fonction répond false.
-- La personne ne peut ni lire ni modifier le compteur : la table n'a aucune politique, seule la fonction (security definer) y écrit.
-- Tant que ce bloc n'est pas lancé, l'appli fonctionne comme avant (aucune limite).
create table if not exists rate_hits (
  user_id uuid not null references auth.users on delete cascade,
  bucket text not null,
  window_start timestamptz not null default now(),
  n int not null default 0,
  primary key (user_id, bucket)
);
alter table rate_hits enable row level security;

create or replace function rate_limit(p_bucket text, p_max int, p_window int) returns boolean
language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  if p_max < 1 or p_window < 1 or p_window > 86400 or length(p_bucket) > 40 then raise exception 'paramètres invalides'; end if;
  insert into rate_hits(user_id, bucket, window_start, n) values (auth.uid(), p_bucket, now(), 1)
  on conflict (user_id, bucket) do update set
    n = case when rate_hits.window_start < now() - make_interval(secs => p_window) then 1 else rate_hits.n + 1 end,
    window_start = case when rate_hits.window_start < now() - make_interval(secs => p_window) then now() else rate_hits.window_start end
  returning n into used;
  return used <= p_max;
end $$;
revoke all on function rate_limit(text, int, int) from public;
grant execute on function rate_limit(text, int, int) to authenticated;

-- ===== Texte d'annonce gardé sur une ligne « À analyser » (mise à jour 6) =====
-- « Garder pour plus tard » : le texte collé reste attaché à SA ligne d'Offres & CV. Il revient quand on rouvre la ligne, et « Tout analyser » le lit
-- sans relire le site. Table à part pour ne pas alourdir les listes de candidatures ; supprimée avec la ligne. Tant que ce bloc n'est pas lancé,
-- « Garder » répond qu'il faut mettre la base à jour, et le reste de l'appli fonctionne comme avant.
create table if not exists application_texts (
  application_id uuid primary key references applications on delete cascade,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  body text not null,
  updated_at timestamptz not null default now()
);
alter table application_texts enable row level security;
drop policy if exists "own rows" on application_texts;
create policy "own rows" on application_texts for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== Date de publication des annonces (mise à jour 7) =====
-- La date à laquelle l'annonce a été publiée SUR LE SITE d'emploi (et non celle de son arrivée dans JobPilot), quand le site la donne :
-- elle permet de trier « les plus récentes » ou « les plus anciennes » selon l'âge réel de l'annonce. Colonne additive, vide par défaut.
-- Tant que ce bloc n'est pas lancé, tout fonctionne comme avant (le tri se fait sur la date d'arrivée).
alter table recommendations add column if not exists posted_at timestamptz;

-- ===== Dossier d'offre : éléments datés et type d'entretien (mise à jour 8) =====
-- Le dossier d'une candidature (Suivi) garde, datés : notes, e-mails collés, textes et entretiens. Un entretien est un « contact ou téléphone » (ne lance
-- pas la relance) ou un « entretien » (la lance, 14 jours après le dernier). La candidature retient le type du plus récent dans `interview_kind`
-- (la date reste dans `interview_at`). Additif et rejouable. Tant que ce bloc n'est pas lancé, tout fonctionne comme avant, sauf l'ajout d'éléments au
-- dossier, qui demande de mettre la base à jour.
alter table applications add column if not exists interview_kind text check (interview_kind in ('contact', 'entretien'));
create table if not exists application_entries (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications on delete cascade,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  kind text not null check (kind in ('note', 'email', 'text', 'interview')),
  title text,
  body text,
  at timestamptz not null default now(),
  interview_kind text check (interview_kind in ('contact', 'entretien')),
  created_at timestamptz not null default now()
);
create index if not exists application_entries_app_idx on application_entries (application_id, at desc);
alter table application_entries enable row level security;
drop policy if exists "own rows" on application_entries;
create policy "own rows" on application_entries for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== Photo du profil maître (mise à jour 9) =====
-- Une photo d'identité par personne, rangée À PART du profil (le profil est lu partout et recopié dans les consignes des IA : la photo n'y va jamais).
-- Elle n'apparaît sur un CV que si la personne l'y ajoute (case à droite du CV). Image JPEG déjà réduite par le navigateur (300 x 400), en base 64.
-- Additif et rejouable. Tant que ce bloc n'est pas lancé, tout fonctionne comme avant ; seul l'enregistrement d'une photo demande de mettre la base à jour.
create table if not exists profile_photos (
  user_id uuid primary key references auth.users on delete cascade default auth.uid(),
  data text not null check (length(data) <= 150000),
  updated_at timestamptz not null default now()
);
alter table profile_photos enable row level security;
drop policy if exists "own rows" on profile_photos;
create policy "own rows" on profile_photos for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== Connecteur Claude : jetons OAuth restreints, journal des appels, profil sans lien secret (mise à jour 10) =====
-- Le connecteur « JobPilot dans Claude » passe par le serveur OAuth de Supabase. Le jeton qu'il reçoit est un jeton ordinaire (même clé, même identifiant de personne)
-- avec une revendication de plus, `client_id` : il ouvre donc, tel quel, TOUTES les tables par l'API publique de Supabase, pas seulement la route /api/mcp de JobPilot.
-- Ce bloc ferme cette porte : des politiques RESTRICTIVES (elles s'ajoutent aux politiques « own rows », elles ne les remplacent pas) ne laissent passer un jeton
-- portant `client_id` que là où lib/mcp/access.ts le permet. Une session normale (sans `client_id`) n'est jamais touchée : l'appli fonctionne exactement comme avant.
--   rien du tout : profil brut (il porte le lien secret de l'agenda), Gmail, e-mails, photo, usage d'IA, diagnostics, analyses, recherches enregistrées ;
--   lecture seule : historique des étapes, textes d'annonces gardés ; offres : lecture, ajout, modification ; documents : lecture et ajout ; recommandations : lecture et modification (mise à jour 11) ;
--   candidatures : lecture, création, modification, jamais d'effacement ; éléments du dossier : lecture et ajout ;
--   journal du connecteur : le jeton y écrit, sans pouvoir le lire, le corriger ni l'effacer.
-- Additif et rejouable. Tant que ce bloc n'est pas lancé, le connecteur refuse de servir (oauth_guard_ready() renvoie faux ou n'existe pas).

-- Journal : une ligne par appel d'outil (nom, réussite, une phrase courte ; jamais un texte d'annonce ni d'e-mail). Visible dans Réglages.
create table if not exists mcp_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  at timestamptz not null default now(),
  tool text not null check (length(tool) <= 60),
  ok boolean not null default true,
  detail text check (length(detail) <= 200)
);
create index if not exists mcp_log_user_idx on mcp_log (user_id, at desc);
alter table mcp_log enable row level security;
drop policy if exists "own rows" on mcp_log;
create policy "own rows" on mcp_log for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Les politiques restrictives. `auth.jwt() ->> 'client_id'` est vide pour toute session normale et renseigné pour un jeton du serveur OAuth.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'gmail_accounts', 'emails', 'insights', 'searches', 'diagnostics', 'ai_usage', 'profile_photos'] loop
    execute format('drop policy if exists oauth_block on public.%I', t);
    execute format('create policy oauth_block on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
  foreach t in array array['mcp_log'] loop
    execute format('drop policy if exists oauth_no_select on public.%I', t);
    execute format('create policy oauth_no_select on public.%I as restrictive for select to authenticated using ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
  foreach t in array array['status_history', 'recommendations', 'application_texts'] loop
    execute format('drop policy if exists oauth_no_insert on public.%I', t);
    execute format('create policy oauth_no_insert on public.%I as restrictive for insert to authenticated with check ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
  foreach t in array array['status_history', 'documents', 'application_texts', 'application_entries', 'mcp_log'] loop
    execute format('drop policy if exists oauth_no_update on public.%I', t);
    execute format('create policy oauth_no_update on public.%I as restrictive for update to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
  foreach t in array array['offers', 'status_history', 'documents', 'recommendations', 'application_texts', 'application_entries', 'applications', 'mcp_log'] loop
    execute format('drop policy if exists oauth_no_delete on public.%I', t);
    execute format('create policy oauth_no_delete on public.%I as restrictive for delete to authenticated using ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
  -- Toute AUTRE table de la base (par exemple celles d'une autre appli qui partage ce projet Supabase) : fermée aux jetons du connecteur, dans le doute.
  -- Rien ne change pour une session normale (sans `client_id`). Sans effet sur une table dont la sécurité par ligne est coupée (elle est alors déjà ouverte à toute clé publique).
  -- Une table créée plus tard reste fermée au connecteur (il s'éteint) jusqu'à ce que ce script soit relancé.
  for t in
    select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'rate_hits'
      and not exists (select 1 from pg_policies q where q.schemaname = 'public' and q.tablename = c.relname and q.policyname like 'oauth\_%' and q.permissive = 'RESTRICTIVE')
  loop
    execute format('drop policy if exists oauth_block on public.%I', t);
    execute format('create policy oauth_block on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end $$;

-- Le profil pour le connecteur : le profil brut lui est fermé (il contient le lien secret de l'agenda), cette fonction le rend sans ce lien.
create or replace function oauth_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select data #- '{preferences,ics_token}' from profiles where user_id = auth.uid()
$$;
revoke all on function oauth_profile() from public;
grant execute on function oauth_profile() to authenticated;

-- Le verrou est-il en place ? /api/mcp refuse de servir tant que cette fonction ne répond pas vrai : toutes les politiques ci-dessus existent, la sécurité par ligne est active
-- sur ces tables, et AUCUNE table de la base n'est restée sans classement (une table ajoutée plus tard sans ses politiques éteint le connecteur au lieu de rester ouverte).
create or replace function oauth_guard_ready() returns boolean
language sql stable security definer set search_path = public, pg_catalog as $$
  select
    not exists (
      select 1 from (values
        ('profiles', 'oauth_block'), ('gmail_accounts', 'oauth_block'), ('emails', 'oauth_block'), ('insights', 'oauth_block'),
        ('searches', 'oauth_block'), ('diagnostics', 'oauth_block'), ('ai_usage', 'oauth_block'), ('profile_photos', 'oauth_block'),
        ('mcp_log', 'oauth_no_select'),
        ('status_history', 'oauth_no_insert'), ('recommendations', 'oauth_no_insert'), ('application_texts', 'oauth_no_insert'),
        ('status_history', 'oauth_no_update'), ('documents', 'oauth_no_update'), ('application_texts', 'oauth_no_update'), ('application_entries', 'oauth_no_update'), ('mcp_log', 'oauth_no_update'),
        ('offers', 'oauth_no_delete'), ('status_history', 'oauth_no_delete'), ('documents', 'oauth_no_delete'), ('recommendations', 'oauth_no_delete'), ('application_texts', 'oauth_no_delete'), ('application_entries', 'oauth_no_delete'), ('applications', 'oauth_no_delete'), ('mcp_log', 'oauth_no_delete')
      ) as want(t, p)
      where not exists (
        select 1 from pg_policies q
        where q.schemaname = 'public' and q.tablename = want.t and q.policyname = want.p and q.permissive = 'RESTRICTIVE'
      ) or not coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || want.t)), false)
    )
    and not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'rate_hits'
        and not exists (select 1 from pg_policies q where q.schemaname = 'public' and q.tablename = c.relname and q.policyname like 'oauth\_%' and q.permissive = 'RESTRICTIVE')
    )
    and to_regprocedure('public.oauth_profile()') is not null
$$;
revoke all on function oauth_guard_ready() from public;
grant execute on function oauth_guard_ready() to authenticated;

-- ===== Connecteur Claude : il cherche, analyse, classe et rédige pour la personne (mise à jour 11) =====
-- Le connecteur gagne de quoi DÉPOSER du travail, jamais d'effacer : offres (lecture, ajout, modification : l'analyse et la décision), documents (lecture et ajout : CV, lettres,
-- messages), recommandations (lecture et modification : « analysée », « écartée »). Rien n'est supprimable depuis le connecteur, nulle part. Le reste ne change pas.
-- Le bloc de la mise à jour 10 ci-dessus donne déjà ces droits sur une base neuve ; ce bloc retire, sur une base où la mise à jour 10 avait déjà été lancée, les anciennes
-- politiques restrictives devenues trop strictes. Additif et rejouable. Une session normale (sans `client_id`) n'est jamais touchée.
drop policy if exists oauth_no_insert on public.offers;
drop policy if exists oauth_no_insert on public.documents;
drop policy if exists oauth_no_update on public.offers;
drop policy if exists oauth_no_update on public.recommendations;

-- Numéro du verrou : l'Administration voit ainsi si la mise à jour 11 est faite (oauth_guard_ready() reste vrai avant comme après).
create or replace function oauth_guard_version() returns integer
language sql immutable as $$ select 11 $$;
revoke all on function oauth_guard_version() from public;
grant execute on function oauth_guard_version() to authenticated;

-- ===== Connecteur Claude : il lit la boîte Gmail de la personne, en lecture seule (mise à jour 12) =====
-- Le connecteur gagne deux outils (lister les e-mails, lire un e-mail) pour traiter les alertes emploi et les réponses de recruteurs sans passer par l'IA gratuite de l'appli.
-- Il lit Gmail LUI-MÊME, avec le jeton Google de la personne ; la table `gmail_accounts` reste fermée au jeton du connecteur (oauth_block, mise à jour 10) : cette fonction ne rend que
-- le jeton CHIFFRÉ de la personne du jeton (jamais celui d'une autre), que seul le serveur de JobPilot sait ouvrir (clé de chiffrement hors base). Rien ne change pour une session normale.
-- Additif et rejouable. Tant que ce bloc n'est pas lancé, les deux outils répondent « lance la mise à jour 12 » et le reste du connecteur marche comme avant.
create or replace function oauth_gmail_token() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', refresh_token, 'email', email) from gmail_accounts where user_id = auth.uid()
$$;
revoke all on function oauth_gmail_token() from public;
grant execute on function oauth_gmail_token() to authenticated;

-- Numéro du verrou : l'Administration voit ainsi si la mise à jour 12 est faite (oauth_guard_ready() reste vrai avant comme après).
create or replace function oauth_guard_version() returns integer
language sql immutable as $$ select 12 $$;
revoke all on function oauth_guard_version() from public;
grant execute on function oauth_guard_version() to authenticated;

-- ===== Client final d'une candidature (mise à jour 13) =====
alter table public.applications add column if not exists client text;
