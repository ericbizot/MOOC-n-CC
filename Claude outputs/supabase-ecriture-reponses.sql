-- À exécuter UNE FOIS dans Supabase : Projet → SQL Editor → coller → Run
-- Réutilise le même projet Supabase que Socle 300 / 300profs (mêmes tables
-- "classes" et "students", donc le même code classe + pseudo fonctionne
-- pour identifier un élève dans ce nouveau MOOC).

create table if not exists public.ecriture_reponses (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  seance_id int not null,
  texte text default '',
  correction jsonb,                 -- résumé du dernier passage LanguageTool (nb d'erreurs, détail)
  nb_erreurs int default 0,
  statut text not null default 'brouillon' check (statut in ('brouillon','rendu')),
  note_prof text,                   -- annotation / correction du professeur
  updated_at timestamptz not null default now(),
  unique (student_id, seance_id)
);

alter table public.ecriture_reponses enable row level security;

-- Élèves (clé publique "anon", pas de session) : accès complet à leurs propres
-- lignes. Même logique pragmatique que la table "responses" déjà en place.
drop policy if exists "anon full access ecriture_reponses" on public.ecriture_reponses;
create policy "anon full access ecriture_reponses"
on public.ecriture_reponses
for all
to anon
using (true)
with check (true);

-- Professeurs connectés (Supabase Auth, mêmes comptes que 300profs) :
-- lecture et modification uniquement des réponses des élèves de LEURS classes.
drop policy if exists "profs select ecriture_reponses" on public.ecriture_reponses;
create policy "profs select ecriture_reponses"
on public.ecriture_reponses
for select
to authenticated
using (
  exists (
    select 1 from public.students s
    join public.classes c on c.id = s.class_id
    where s.id = ecriture_reponses.student_id
      and c.teacher_id = auth.uid()
  )
);

drop policy if exists "profs update ecriture_reponses" on public.ecriture_reponses;
create policy "profs update ecriture_reponses"
on public.ecriture_reponses
for update
to authenticated
using (
  exists (
    select 1 from public.students s
    join public.classes c on c.id = s.class_id
    where s.id = ecriture_reponses.student_id
      and c.teacher_id = auth.uid()
  )
);

create index if not exists ecriture_reponses_student_idx on public.ecriture_reponses(student_id);
