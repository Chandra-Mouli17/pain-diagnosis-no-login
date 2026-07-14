-- Pain Diagnosis Supabase backend setup
-- Run this in Supabase Dashboard -> SQL Editor -> New Query -> Run

create table if not exists students (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  name text not null,
  email text unique not null,
  register_number text,
  department text,
  year text,
  section text,
  created_at timestamp with time zone default now()
);

create table if not exists student_patient_records (
  id uuid primary key default gen_random_uuid(),
  student_auth_id uuid not null references auth.users(id) on delete cascade,
  patient_id text,
  patient_name text not null,
  risk_level text,
  record_data jsonb not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create index if not exists idx_student_patient_records_student_auth_id
on student_patient_records(student_auth_id);

create index if not exists idx_student_patient_records_patient_id
on student_patient_records(patient_id);

alter table students enable row level security;
alter table student_patient_records enable row level security;

-- Remove old policies if you run this file more than once
drop policy if exists "students can read own profile" on students;
drop policy if exists "students can insert own profile" on students;
drop policy if exists "students can update own profile" on students;
drop policy if exists "students can read own records" on student_patient_records;
drop policy if exists "students can insert own records" on student_patient_records;
drop policy if exists "students can update own records" on student_patient_records;
drop policy if exists "students can delete own records" on student_patient_records;

create policy "students can read own profile"
on students for select
using (auth.uid() = auth_user_id);

create policy "students can insert own profile"
on students for insert
with check (auth.uid() = auth_user_id);

create policy "students can update own profile"
on students for update
using (auth.uid() = auth_user_id)
with check (auth.uid() = auth_user_id);

create policy "students can read own records"
on student_patient_records for select
using (auth.uid() = student_auth_id);

create policy "students can insert own records"
on student_patient_records for insert
with check (auth.uid() = student_auth_id);

create policy "students can update own records"
on student_patient_records for update
using (auth.uid() = student_auth_id)
with check (auth.uid() = student_auth_id);

create policy "students can delete own records"
on student_patient_records for delete
using (auth.uid() = student_auth_id);
