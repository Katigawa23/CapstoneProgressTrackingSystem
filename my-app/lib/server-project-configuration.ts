import { getDb } from "@/lib/server-db"
import {
  PROJECT_PROGRAM_OPTIONS,
  PROJECT_TYPE_OPTIONS,
  PROJECT_YEAR_LEVEL_OPTIONS,
  type ProgramGroupTypeOption,
} from "@/lib/projects"

export type ProjectConfigurationCategory = "program" | "year_level" | "group_type" | "sy_term"

export type ProjectConfigurationOption = {
  id: string
  category: ProjectConfigurationCategory
  label: string
  displayOrder: number
  programGroupTypes: ProgramGroupTypeOption[] | null
}

type OptionRow = {
  id: string
  category: ProjectConfigurationCategory
  label: string
  display_order: number
  program_group_type_options: ProgramGroupTypeOption[] | null
}

let schemaReady: Promise<void> | null = null

const defaults: Record<ProjectConfigurationCategory, readonly string[]> = {
  program: PROJECT_PROGRAM_OPTIONS,
  year_level: PROJECT_YEAR_LEVEL_OPTIONS,
  group_type: PROJECT_TYPE_OPTIONS,
  sy_term: [],
}

async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = getDb().query(`
      select pg_advisory_xact_lock(712940115);
      create table if not exists project_configuration_options (
        id uuid primary key default gen_random_uuid(),
        category text not null check (category in ('program', 'year_level', 'group_type', 'sy_term')),
        label text not null,
        display_order integer not null default 0,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      alter table project_configuration_options add column if not exists program_group_type text;
      alter table project_configuration_options add column if not exists program_group_types text[]
        check (program_group_types is null or (category = 'program'
          and cardinality(program_group_types) > 0
          and program_group_types <@ array['Capstone', 'Thesis', 'Research']));
      alter table project_configuration_options add column if not exists program_group_type_options jsonb;
      create unique index if not exists project_configuration_category_label_idx
      on project_configuration_options (category, lower(label));
      create or replace function public.tracksphere_unique_group_type_labels(options jsonb)
      returns boolean language sql immutable strict set search_path = pg_catalog as $$
        select case when jsonb_typeof(options) <> 'array' then false else (
          select count(*) = count(distinct lower(btrim(entry->>'label')))
          from jsonb_array_elements(options) as entries(entry)
        ) end
      $$;
      do $$ begin
        alter table project_configuration_options
          add constraint project_configuration_unique_group_type_labels
          check (public.tracksphere_unique_group_type_labels(program_group_type_options)) not valid;
      exception when duplicate_object then null;
      end $$;
      create table if not exists application_migrations (
        key text primary key,
        applied_at timestamptz not null default now()
      );
    `).then(async () => {
      const seedClaim = await getDb().query(
        `insert into application_migrations (key)
         values ('project_configuration_defaults_v1')
         on conflict do nothing
         returning key`
      )
      if (!seedClaim.rowCount) return
      for (const [category, labels] of Object.entries(defaults) as Array<[
        ProjectConfigurationCategory,
        readonly string[],
      ]>) {
        for (const [index, label] of labels.entries()) {
          await getDb().query(
            `insert into project_configuration_options (category, label, display_order)
             values ($1, $2, $3)
             on conflict do nothing`,
            [category, label, index]
          )
        }
      }
    }).then(async () => {
      await getDb().query(`
        update project_configuration_options
        set program_group_types = array[coalesce(program_group_type, case
          when regexp_replace(lower(label), '[^a-z]', '', 'g') in
            ('bsit', 'bsinformationtechnology', 'bachelorofscienceininformationtechnology')
          then 'Capstone' else 'Thesis' end)]
        where category = 'program' and program_group_types is null;
        update project_configuration_options
        set program_group_type_options = (
          select jsonb_agg(jsonb_build_object('label', value, 'workflow', value) order by position)
          from unnest(program_group_types) with ordinality as types(value, position)
        )
        where category = 'program' and program_group_type_options is null
      `)
    }).catch((error) => {
      schemaReady = null
      throw error
    })
  }
  await schemaReady
}

function mapRow(row: OptionRow): ProjectConfigurationOption {
  return { id: row.id, category: row.category, label: row.label, displayOrder: row.display_order, programGroupTypes: row.program_group_type_options }
}

let termAssignmentsReady: Promise<void> | undefined

export async function ensureProjectTermAssignments() {
  await ensureSchema()
  termAssignmentsReady ??= getDb().query<{ ready: boolean }>(`
    select pg_advisory_xact_lock(712940116);
    do $$ begin
      if to_regclass('public.projects') is null then return; end if;

      alter table projects add column if not exists sy_term_id uuid;
      if not exists (
        select 1 from pg_constraint where conrelid = 'projects'::regclass
        and conname = 'projects_sy_term_id_fkey'
      ) then
        alter table projects add constraint projects_sy_term_id_fkey
          foreign key (sy_term_id) references project_configuration_options(id) on delete restrict;
      end if;
      create index if not exists projects_sy_term_id_idx on projects (sy_term_id) where sy_term_id is not null;

      insert into application_migrations (key) values ('project_sy_term_assignments_v1') on conflict do nothing;
      if found then
        update projects project set sy_term_id = term.id
        from project_configuration_options term
        where project.sy_term_id is null and term.category = 'sy_term'
          and lower(term.label) = lower(btrim(project.sy_term));
      end if;
    end $$;
    select to_regclass('public.projects') is not null as ready;
  `).then((results) => {
    const result = Array.isArray(results) ? results.at(-1) : results
    if (!result?.rows[0]?.ready) termAssignmentsReady = undefined
  }).catch((error) => {
    termAssignmentsReady = undefined
    throw error
  })
  await termAssignmentsReady
}

export async function listProjectConfigurationOptions() {
  await ensureSchema()
  const result = await getDb().query<OptionRow>(
    `select id, category, label, display_order, program_group_type_options
     from project_configuration_options
     order by category, display_order, label`
  )
  return result.rows.map(mapRow)
}

export async function getProgramGroupTypes(program: string) {
  await ensureSchema()
  const { rows: [option] } = await getDb().query<Pick<OptionRow, "program_group_type_options">>(
    `select program_group_type_options from project_configuration_options
     where category = 'program' and lower(label) = lower($1)`, [program]
  )
  return option?.program_group_type_options ?? []
}

export async function createProjectConfigurationOption(
  category: ProjectConfigurationCategory,
  label: string,
  programGroupTypes: ProgramGroupTypeOption[] | null
) {
  await ensureSchema()
  const result = await getDb().query<OptionRow>(
    `insert into project_configuration_options (category, label, program_group_type_options, display_order)
     values (
       $1,
       $2,
       $3,
       coalesce((select max(display_order) + 1 from project_configuration_options where category = $1), 0)
     )
     returning id, category, label, display_order, program_group_type_options`,
    [category, label, programGroupTypes ? JSON.stringify(programGroupTypes) : null]
  )
  return mapRow(result.rows[0])
}

export async function updateProjectConfigurationOption(id: string, label: string, programGroupTypes: ProgramGroupTypeOption[] | null) {
  await ensureProjectTermAssignments()
  const result = await getDb().query<OptionRow>(
    `update project_configuration_options
     set label = $2, program_group_type_options = coalesce($3, program_group_type_options), updated_at = now()
     where id = $1 and ($3::jsonb is null or category = 'program')
     returning id, category, label, display_order, program_group_type_options`,
    [id, label, programGroupTypes ? JSON.stringify(programGroupTypes) : null]
  )
  return result.rows[0] ? mapRow(result.rows[0]) : null
}

export async function deleteProjectConfigurationOption(id: string) {
  await ensureProjectTermAssignments()
  const result = await getDb().query(`delete from project_configuration_options where id = $1`, [id])
  return (result.rowCount ?? 0) > 0
}
