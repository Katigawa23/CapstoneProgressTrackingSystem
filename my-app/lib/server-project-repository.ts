import { randomUUID } from "crypto"
import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import type { PoolClient } from "pg"

import { getPreferredStorageMode } from "@backend/config/storage-mode"
import { ensureAnnouncementAssignmentSchema } from "@/lib/server-announcement-assignment-schema"
import { ensureProjectTermAssignments } from "@/lib/server-project-configuration"
import { getDb } from "@/lib/server-db"
import {
  canUseLocalFileFallback,
  shouldFallbackToLocalStore,
} from "@backend/db/fallback"
import { ensureMicrosoftLoginSchema } from "@backend/repositories/users-repository"
import { ensureCoordinatorAssignmentSchema } from "@/lib/server-coordinator-assignments"
import { lockGroupStudentSelections } from "@/lib/server-student-program-access"
import {
  dashboardProjects,
  isResearchApproach,
  PROJECT_METADATA_MAX_LENGTH,
  PROJECT_TITLE_MAX_LENGTH,
  type DashboardProject,
  type ResearchApproach,
} from "@/lib/projects"

type ProjectRecord = {
  id: string
  owner_user_id: string
  owner_name?: string | null
  owner_email?: string | null
  assigned_adviser?: DashboardProject["assignedAdviser"]
  member_user_ids: string[]
  member_project_roles?: Record<string, string>
  sprint_creator_user_ids: string[]
  project_name: string
  project_member: string[]
  project_adviser: string[]
  is_starred: boolean
  program: string
  year_level: string
  sy_term: string
  sy_term_id?: string | null
  assigned_sy_term?: string | null
  project_type: string
  group_type_label?: string | null
  research_approach?: ResearchApproach | null
  created_at: string
  completed_at?: Date | null
  is_archived: boolean
  archived_at?: string | null
  archived_by_user_id?: string | null
  archived_by_name?: string | null
  failure_remarks?: string | null
}

type ProjectStarredPreferenceRecord = {
  project_id: string
  user_id: string
}

type RawProjectRecord = Partial<ProjectRecord> & {
  project_description?: string
}

type CreateProjectInput = {
  name: string
  members: string[]
  advisers?: string[]
  starred?: boolean
  sprintCreatorUserIds?: string[]
  memberUserIds: string[]
  exclusiveStudentUserIds?: string[]
  memberAccess?: Array<{
    userId: string
    role: string
    canCreateSprint: boolean
  }>
  transferMemberUserIds?: string[]
  studentProgram?: { id: string; tenantId: string }
  program: string
  yearLevel: string
  syTerm: string
  syTermId?: string
  projectType: string
  groupTypeLabel?: string
  researchApproach?: ResearchApproach
}

export type ProjectMemberAccessView = {
  userId: string
  name: string
  email: string
  role: "student" | "faculty" | "admin"
  projectRole: string
  canCreateSprint: boolean
  isOwner: boolean
}

type ProjectStorageMode = "database" | "file"

const projectsFilePath = path.join(process.cwd(), ".data", "projects.json")
const projectStarredPreferencesFilePath = path.join(
  process.cwd(),
  ".data",
  "project-starred-preferences.json"
)

let schemaReady: Promise<void> | null = null
let storageModePromise: Promise<ProjectStorageMode> | null = null
let fallbackWarningShown = false

export class ProjectNameConflictError extends Error {
  constructor(projectName: string) {
    super(`Project "${projectName}" already exists.`)
    this.name = "ProjectNameConflictError"
  }
}

function uppercaseFirstCharacter(value: string) {
  if (!value) {
    return value
  }

  return value.charAt(0).toUpperCase() + value.slice(1)
}

function normalizeProjectNameForComparison(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
}

function normalizeRawProjectRecord(record: RawProjectRecord): ProjectRecord {
  return {
    id: typeof record.id === "string" ? record.id : randomUUID(),
    owner_user_id:
      typeof (record as { owner_user_id?: string }).owner_user_id === "string"
        ? (record as { owner_user_id?: string }).owner_user_id ?? ""
        : "",
    member_user_ids: Array.isArray((record as { member_user_ids?: unknown[] }).member_user_ids)
      ? ((record as { member_user_ids?: unknown[] }).member_user_ids ?? []).filter(
          (memberUserId): memberUserId is string => typeof memberUserId === "string"
        )
      : [],
    sprint_creator_user_ids: Array.isArray(
      (record as { sprint_creator_user_ids?: unknown[] }).sprint_creator_user_ids
    )
      ? ((record as { sprint_creator_user_ids?: unknown[] }).sprint_creator_user_ids ?? []).filter(
          (memberUserId): memberUserId is string => typeof memberUserId === "string"
        )
      : [],
    project_name:
      typeof record.project_name === "string" ? record.project_name : "",
    member_project_roles: record.member_project_roles && typeof record.member_project_roles === "object"
      ? Object.fromEntries(Object.entries(record.member_project_roles).filter(([, label]) => typeof label === "string"))
      : {},
    project_member: Array.isArray(record.project_member)
      ? record.project_member.filter((member): member is string => typeof member === "string")
      : [],
    project_adviser: Array.isArray((record as { project_adviser?: unknown[] }).project_adviser)
      ? ((record as { project_adviser?: unknown[] }).project_adviser ?? []).filter(
          (adviser): adviser is string => typeof adviser === "string"
        )
      : [],
    is_starred: record.is_starred === true,
    program: typeof record.program === "string" ? record.program : "",
    year_level: typeof record.year_level === "string" ? record.year_level : "",
    sy_term_id: record.sy_term_id,
    sy_term: typeof record.sy_term === "string" ? record.sy_term : "",
    project_type: typeof record.project_type === "string" ? record.project_type : "",
    group_type_label: typeof record.group_type_label === "string" ? record.group_type_label : null,
    research_approach: isResearchApproach(record.research_approach) ? record.research_approach : null,
    is_archived: record.is_archived === true,
    archived_at: typeof record.archived_at === "string" ? record.archived_at : null,
    archived_by_user_id:
      typeof record.archived_by_user_id === "string" ? record.archived_by_user_id : null,
    failure_remarks: typeof record.failure_remarks === "string" ? record.failure_remarks : null,
    created_at:
      typeof record.created_at === "string"
        ? record.created_at
        : new Date().toISOString(),
  }
}

function shouldUseFileFallback(error: unknown) {
  if (process.env.LOCAL_STORAGE_MODE?.trim().toLowerCase() === "database") {
    return false
  }

  return shouldFallbackToLocalStore(error)
}

export class StudentAlreadyAssignedError extends Error {
  constructor() {
    super("One or more students are already assigned to another group.")
    this.name = "StudentAlreadyAssignedError"
  }
}

export class ArchivedProjectRestoreConflictError extends Error {
  conflictingUserIds: string[]

  constructor(conflictingUserIds: string[], public outsideProgramScope = false) {
    super(outsideProgramScope
      ? "A student is already assigned to an active group outside your assigned programs."
      : "One or more students are already assigned to an active group.")
    this.name = "ArchivedProjectRestoreConflictError"
    this.conflictingUserIds = conflictingUserIds
  }
}

function showFallbackWarning(error: unknown) {
  if (fallbackWarningShown) {
    return
  }

  fallbackWarningShown = true

  const message = error instanceof Error ? error.message : String(error)

  console.warn(
    `Project storage is using local file data: ${message}`
  )
}

export async function ensureProjectsSchema() {
  if (!schemaReady) {
    schemaReady = ensureMicrosoftLoginSchema()
      .then(() =>
        getDb().query(`
        create table if not exists projects (
          id uuid primary key,
          owner_user_id text not null default '',
          member_user_ids text[] not null default '{}',
          sprint_creator_user_ids text[] not null default '{}',
          project_name text not null,
          project_member text[] not null default '{}',
          project_adviser text[] not null default '{}',
          is_starred boolean not null default false,
          program text not null default '',
          year_level text not null default '',
          sy_term text not null default '',
          project_type text not null default '',
          is_archived boolean not null default false,
          archived_at timestamptz,
          archived_by_user_id text,
          created_at timestamptz not null default now()
        );
      `)
      )
      .then(() =>
        getDb().query(`
        create table if not exists groups (
          id uuid primary key default gen_random_uuid(),
          project_id uuid not null references projects(id) on delete cascade,
          group_name text not null default '',
          adviser_user_id text references users(microsoft_user_id) on delete set null,
          created_by_user_id text references users(microsoft_user_id) on delete set null,
          member_user_ids text[] not null default '{}',
          sprint_creator_user_ids text[] not null default '{}',
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        );
      `)
      )
      .then(() =>
        getDb().query(`
        create table if not exists project_starred_preferences (
          project_id uuid not null references projects(id) on delete cascade,
          user_id text not null references users(microsoft_user_id) on delete cascade,
          created_at timestamptz not null default now(),
          primary key (project_id, user_id)
        );
      `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists owner_user_id text not null default '',
          add column if not exists workflow_transitions jsonb,
          add column if not exists workflow_board_columns jsonb,
          add column if not exists workflow_requires_chapter boolean not null default true,
          add column if not exists workflow_revision integer not null default 0;
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists member_user_ids text[] not null default '{}',
          add column if not exists member_project_roles jsonb not null default '{}';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists sprint_creator_user_ids text[] not null default '{}';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists project_adviser text[] not null default '{}';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists is_starred boolean not null default false;
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists is_archived boolean not null default false,
          add column if not exists archived_at timestamptz,
          add column if not exists completed_at timestamptz,
          add column if not exists repository_published_at timestamptz,
          add column if not exists archived_by_user_id text,
          add column if not exists failure_remarks text;
        `)
      )
      .then(() =>
        getDb().query(`
          alter table groups
          add column if not exists member_user_ids text[] not null default '{}';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table groups
          add column if not exists sprint_creator_user_ids text[] not null default '{}';
        `)
      )
      .then(() =>
        getDb().query(`
          create unique index if not exists groups_project_id_idx
          on groups(project_id);
        `)
      )
      .then(() =>
        getDb().query(`
          create index if not exists groups_adviser_user_id_idx
          on groups(adviser_user_id);
        `)
      )
      .then(() =>
        getDb().query(`
          create index if not exists project_starred_preferences_user_id_idx
          on project_starred_preferences(user_id, created_at desc);
        `)
      )
      .then(() =>
        getDb().query(`
          create index if not exists projects_created_at_idx
          on projects(created_at desc);
        `)
      )
      .then(() =>
        getDb().query(`
          insert into project_starred_preferences (project_id, user_id)
          select id, owner_user_id
          from projects
          where is_starred = true
            and owner_user_id <> ''
          on conflict (project_id, user_id) do nothing;
        `)
      )
      .then(() =>
        getDb().query(`
          create index if not exists projects_owner_user_id_idx
          on projects(owner_user_id);
        `)
      )
      .then(() =>
        getDb().query(`
          do $$
          begin
            if not exists (
              select 1
              from pg_constraint
              where conname = 'fk_projects_owner_user_id'
            ) then
              alter table projects
              add constraint fk_projects_owner_user_id
              foreign key (owner_user_id) references users(microsoft_user_id)
              on delete restrict;
            end if;
          end $$;
        `)
      )
      .then(() =>
        getDb().query(`
          do $$
          begin
            if exists (
              select 1
              from information_schema.columns
              where table_name = 'projects' and column_name = 'name'
            ) and not exists (
              select 1
              from information_schema.columns
              where table_name = 'projects' and column_name = 'project_name'
            ) then
              alter table projects rename column name to project_name;
            end if;
          end $$;
        `)
      )
      .then(() =>
        getDb().query(`
          do $$
          begin
            if exists (
              select 1
              from information_schema.columns
              where table_name = 'projects' and column_name = 'description'
            ) then
              alter table projects drop column description;
            end if;
          end $$;
        `)
      )
      .then(() =>
        getDb().query(`
          do $$
          begin
            if exists (
              select 1
              from information_schema.columns
              where table_name = 'projects' and column_name = 'members'
            ) and not exists (
              select 1
              from information_schema.columns
              where table_name = 'projects' and column_name = 'project_member'
            ) then
              alter table projects rename column members to project_member;
            end if;
          end $$;
        `)
      )
      .then(() =>
        getDb().query(`
          update groups
          set group_name = p.project_name,
              created_by_user_id = p.owner_user_id,
              member_user_ids = p.member_user_ids,
              sprint_creator_user_ids = p.sprint_creator_user_ids,
              updated_at = now()
          from projects p
          where groups.project_id = p.id;

          insert into groups (
            project_id,
            group_name,
            adviser_user_id,
            created_by_user_id,
            member_user_ids,
            sprint_creator_user_ids
          )
          select
            p.id,
            p.project_name,
            null,
            p.owner_user_id,
            p.member_user_ids,
            p.sprint_creator_user_ids
          from projects p
          where not exists (
            select 1
            from groups g
            where g.project_id = p.id
          );
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists program text not null default '';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists year_level text not null default '';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists sy_term text not null default '';
        `)
      )
      .then(() =>
        getDb().query(`
          alter table projects
          add column if not exists project_type text not null default '',
          add column if not exists group_type_label text,
          add column if not exists research_approach text;
          do $$
          begin
            if not exists (
              select 1 from pg_constraint
              where conrelid = 'projects'::regclass and conname = 'projects_research_approach_v2_check'
            ) then
              alter table projects drop constraint if exists projects_research_approach_check;
              alter table projects add constraint projects_research_approach_v2_check
                check (research_approach in ('Quantitative', 'Qualitative', 'Mixed Methods'));
            end if;
          end $$;
        `)
      )
      .then(() =>
        getDb().query(`
          update projects p
          set member_user_ids = (
            select coalesce(array_agg(distinct access_user_id), '{}')
            from (
              select unnest(p.member_user_ids) as access_user_id
              union
              select u.microsoft_user_id
              from users u
              where u.name = any(p.project_adviser)
                and lower(u.role) in ('faculty', 'adviser')
            ) access_users
          )
          where cardinality(p.project_adviser) > 0;

          update groups g
          set member_user_ids = p.member_user_ids,
              updated_at = now()
          from projects p
          where g.project_id = p.id;
        `)
      )
      .then(() => undefined)
      .catch((error) => {
        schemaReady = null
        throw error
      })
  }

  await schemaReady
  await ensureProjectTermAssignments()
  await ensureAnnouncementAssignmentSchema()
}

async function getStorageMode(): Promise<ProjectStorageMode> {
  if (!storageModePromise) {
    storageModePromise = (async () => {
      if (getPreferredStorageMode() === "file") {
        showFallbackWarning(
          "LOCAL_STORAGE_MODE is set to file, or development mode is using file storage by default."
        )
        return "file"
      }

      if (!process.env.DATABASE_URL) {
        if (!canUseLocalFileFallback()) {
          throw new Error(
            "DATABASE_URL is not set. Add your database connection string to .env.local and Vercel project settings."
          )
        }

        showFallbackWarning("DATABASE_URL is not set")
        return "file"
      }

      try {
        await ensureProjectsSchema()
        return "database"
      } catch (error) {
        if (!shouldUseFileFallback(error)) {
          throw error
        }

        showFallbackWarning(error)
        return "file"
      }
    })()
  }

  return storageModePromise
}

async function withProjectStore<T>(
  databaseAction: () => Promise<T>,
  fileAction: () => Promise<T>,
  allowDatabaseFallback = true
) {
  const storageMode = await getStorageMode()

  if (storageMode === "file") {
    return fileAction()
  }

  try {
    return await databaseAction()
  } catch (error) {
    if (!allowDatabaseFallback || !shouldUseFileFallback(error)) {
      throw error
    }

    showFallbackWarning(error)
    storageModePromise = Promise.resolve("file")
    return fileAction()
  }
}

async function readFileRecords() {
  try {
    const raw = await readFile(projectsFilePath, "utf8")
    const parsed = JSON.parse(raw) as RawProjectRecord[]
    return parsed.map(normalizeRawProjectRecord)
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String(error.code)
        : null

    if (code === "ENOENT") {
      return []
    }

    throw error
  }
}

async function writeFileRecords(records: ProjectRecord[]) {
  await mkdir(path.dirname(projectsFilePath), { recursive: true })
  await writeFile(projectsFilePath, JSON.stringify(records, null, 2), "utf8")
}

async function readFileStarredPreferences() {
  try {
    const raw = await readFile(projectStarredPreferencesFilePath, "utf8")
    const parsed = JSON.parse(raw) as unknown

    if (!Array.isArray(parsed)) {
      return [] as ProjectStarredPreferenceRecord[]
    }

    return parsed.filter(
      (record): record is ProjectStarredPreferenceRecord =>
        Boolean(
          record &&
            typeof record === "object" &&
            "project_id" in record &&
            "user_id" in record &&
            typeof (record as { project_id?: unknown }).project_id === "string" &&
            typeof (record as { user_id?: unknown }).user_id === "string"
        )
    )
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String(error.code)
        : null

    if (code === "ENOENT") {
      return []
    }

    throw error
  }
}

async function writeFileStarredPreferences(records: ProjectStarredPreferenceRecord[]) {
  await mkdir(path.dirname(projectStarredPreferencesFilePath), { recursive: true })
  await writeFile(
    projectStarredPreferencesFilePath,
    JSON.stringify(records, null, 2),
    "utf8"
  )
}

function normalizeProjectCreatedAt(value: unknown) {
  if (value instanceof Date) {
    const timestamp = value.getTime()

    if (!Number.isNaN(timestamp) && value.getUTCFullYear() > 1971) {
      return value.toISOString()
    }
  }

  if (typeof value !== "string") {
    return new Date().toISOString()
  }

  const timestamp = new Date(value).getTime()

  if (Number.isNaN(timestamp) || new Date(timestamp).getUTCFullYear() <= 1971) {
    return new Date().toISOString()
  }

  return value
}

function mapRecord(record: ProjectRecord): DashboardProject {
  return {
    id: record.id,
    name: record.project_name,
    ownerUserId: record.owner_user_id,
    ownerName: record.owner_name ?? undefined,
    ownerEmail: record.owner_email ?? undefined,
    members: record.project_member,
    advisers: record.project_adviser,
    assignedAdviser: record.assigned_adviser,
    sprintCreatorUserIds: record.sprint_creator_user_ids,
    starred: record.is_starred,
    memberUserIds: record.member_user_ids,
    program: typeof record.program === "string" ? record.program : "",
    yearLevel: typeof record.year_level === "string" ? record.year_level : "",
    syTermId: record.sy_term_id ?? undefined,
    syTerm: record.assigned_sy_term === undefined ? record.sy_term : record.assigned_sy_term ?? "",
    projectType: typeof record.project_type === "string" ? record.project_type : "",
    groupTypeLabel: record.group_type_label ?? undefined,
    researchApproach: isResearchApproach(record.research_approach) ? record.research_approach : undefined,
    createdAt: normalizeProjectCreatedAt(record.created_at),
    completedAt: record.completed_at ? new Date(record.completed_at).toISOString() : undefined,
    archivedAt: record.archived_at ?? undefined,
    archivedBy: record.archived_by_name ?? record.archived_by_user_id ?? undefined,
    failureRemarks: record.failure_remarks ?? undefined,
  }
}

function toRecord(project: DashboardProject, ownerUserId: string): ProjectRecord {
  return {
    id: project.id,
    owner_user_id: ownerUserId,
    member_user_ids: project.memberUserIds,
    sprint_creator_user_ids: project.sprintCreatorUserIds,
    project_name: project.name,
    project_member: project.members,
    project_adviser: project.advisers,
    is_starred: project.starred,
    program: project.program,
    year_level: project.yearLevel,
    sy_term: project.syTerm,
    sy_term_id: project.syTermId,
    project_type: project.projectType,
    group_type_label: project.groupTypeLabel,
    research_approach: project.researchApproach ?? null,
    created_at: new Date().toISOString(),
    is_archived: false,
    archived_at: null,
    archived_by_user_id: null,
  }
}

async function insertProjectRecord(record: ProjectRecord) {
  await getDb().query(
    `insert into projects (
       id,
       owner_user_id,
       member_user_ids,
       sprint_creator_user_ids,
       project_name,
       project_member,
       project_adviser,
       is_starred,
       program,
       year_level,
       sy_term,
       project_type,
       group_type_label,
       created_at,
       sy_term_id
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     on conflict (id) do nothing`,
    [
      record.id,
      record.owner_user_id,
      record.member_user_ids,
      record.sprint_creator_user_ids,
      record.project_name,
      record.project_member,
      record.project_adviser,
      record.is_starred,
      record.program,
      record.year_level,
      record.sy_term,
      record.project_type,
      record.group_type_label ?? null,
      record.created_at,
      record.sy_term_id ?? null,
    ]
  )
}

function normalizeProject(input: CreateProjectInput): DashboardProject {
  return {
    id: randomUUID(),
    name: uppercaseFirstCharacter(input.name.trim()).slice(0, PROJECT_TITLE_MAX_LENGTH),
    members: input.members,
    advisers: Array.isArray(input.advisers) ? input.advisers.filter(Boolean) : [],
    sprintCreatorUserIds: Array.isArray(input.sprintCreatorUserIds)
      ? input.sprintCreatorUserIds.filter(Boolean)
      : [],
    starred: input.starred === true,
    memberUserIds: input.memberUserIds.filter(Boolean),
    program: input.program.trim().slice(0, PROJECT_METADATA_MAX_LENGTH),
    yearLevel: input.yearLevel.trim().slice(0, PROJECT_METADATA_MAX_LENGTH),
    syTermId: input.syTermId,
    syTerm: input.syTerm.trim().slice(0, PROJECT_METADATA_MAX_LENGTH),
    projectType: input.projectType.trim().slice(0, PROJECT_METADATA_MAX_LENGTH),
    groupTypeLabel: input.groupTypeLabel,
    researchApproach: input.researchApproach,
    createdAt: new Date().toISOString(),
  }
}

export async function listProjects(ownerUserId: string) {
  await ensureCoordinatorAssignmentSchema()
  return withProjectStore(
    async () => {
      const result = await getDb().query<ProjectRecord>(
        `with latest_logins as (
           select distinct on (microsoft_user_id)
             microsoft_user_id,
             name,
             email,
             role
           from users
           order by microsoft_user_id, login_at desc
         )
         select
           projects.id,
           projects.owner_user_id,
           owner_login.name as owner_name,
           owner_login.email as owner_email,
           case when assigned_adviser.microsoft_user_id is not null then json_build_object(
             'id', assigned_adviser.microsoft_user_id, 'name', assigned_adviser.name, 'email', assigned_adviser.email
           ) end as assigned_adviser,
           coalesce(member_logins.member_user_ids, projects.member_user_ids) as member_user_ids,
           projects.sprint_creator_user_ids,
           projects.project_name,
           coalesce(member_logins.project_member, projects.project_member) as project_member,
           projects.project_adviser,
           (project_starred_preferences.project_id is not null) as is_starred,
           projects.program,
           projects.year_level,
           projects.sy_term, projects.sy_term_id,
           term.label as assigned_sy_term,
           projects.project_type,
           projects.group_type_label,
           projects.research_approach,
           projects.created_at, projects.completed_at
         from projects
         left join project_configuration_options term on term.id = projects.sy_term_id and term.category = 'sy_term'
         left join latest_logins owner_login
           on owner_login.microsoft_user_id = projects.owner_user_id
         left join lateral (
           select adviser_user_id
           from groups
           where groups.project_id = projects.id
           order by updated_at desc, id
           limit 1
         ) project_group on true
         left join latest_logins assigned_adviser
           on assigned_adviser.microsoft_user_id = project_group.adviser_user_id
         left join lateral (
           select
             array_agg(login.microsoft_user_id order by login.name asc, login.email asc) as member_user_ids,
             array_agg(login.name order by login.name asc, login.email asc) as project_member
           from unnest(projects.member_user_ids) as member_user_id
           inner join latest_logins login
             on login.microsoft_user_id = member_user_id
           where login.role not in ('faculty', 'adviser', 'admin')
         ) as member_logins on true
         left join project_starred_preferences
           on project_starred_preferences.project_id = projects.id
          and project_starred_preferences.user_id = $1
         where projects.is_archived = false and projects.repository_published_at is null
           and (
             $1 = 'tester-admin'
             or (
               exists (
                 select 1 from program_coordinator_assignments
                 where faculty_user_id = $1
               )
               and exists (
                 select 1
                 from program_coordinator_assignments coordinator_assignment
                 inner join project_configuration_options program_option
                   on program_option.id = coordinator_assignment.program_option_id
                 where coordinator_assignment.faculty_user_id = $1
                   and lower(program_option.label) = lower(projects.program)
               )
             )
             or (
               not exists (
                 select 1 from program_coordinator_assignments
                 where faculty_user_id = $1
               )
               and (
                 projects.owner_user_id = $1
                 or $1 = any(projects.member_user_ids)
                 or exists (
                   select 1
                   from users adviser_login
                   where adviser_login.microsoft_user_id = $1
                     and adviser_login.name = any(projects.project_adviser)
                 )
                 or exists (
                   select 1
                   from groups project_group
                   where project_group.project_id = projects.id
                     and $1 = any(project_group.member_user_ids)
                 )
               )
             )
           )
         order by projects.created_at desc`,
        [ownerUserId]
      )

      return [...dashboardProjects, ...result.rows.map(mapRecord)]
    },
    async () => {
      const records = await readFileRecords()
      const starredPreferences = await readFileStarredPreferences()
      const starredProjectIds = new Set(
        starredPreferences
          .filter((record) => record.user_id === ownerUserId)
          .map((record) => record.project_id)
      )

      return [
        ...dashboardProjects,
        ...records
          .filter(
            (record) =>
              !record.is_archived && (
                ownerUserId === "tester-admin" ||
                record.owner_user_id === ownerUserId ||
                record.member_user_ids.includes(ownerUserId)
              )
          )
          .map((record) =>
            mapRecord({
              ...record,
              is_starred: starredProjectIds.has(record.id),
            })
          ),
      ]
    }
  )
}

export async function listArchivedProjects(programs: string[]) {
  return withProjectStore(
    async () => {
      const result = await getDb().query<ProjectRecord>(
        `select
           projects.*, term.label as assigned_sy_term,
           coalesce(archiver.name, archiver.email, projects.archived_by_user_id) as archived_by_name
         from projects
         left join project_configuration_options term on term.id = projects.sy_term_id and term.category = 'sy_term'
         left join lateral (
           select name, email
           from users
           where microsoft_user_id = projects.archived_by_user_id
           order by login_at desc
           limit 1
         ) archiver on true
         where projects.is_archived = true and lower(btrim(projects.program)) = any($1::text[])
         order by projects.archived_at desc nulls last`,
        [programs],
      )

      return result.rows.map(mapRecord)
    },
    async () => {
      const records = await readFileRecords()
      return records.filter((record) => record.is_archived && programs.includes(record.program.trim().toLowerCase())).map(mapRecord)
    }
  )
}

const failedProjectAudience = `
  select u.microsoft_user_id as user_id
  from users u
  where (
    u.role = 'student' and (
      u.microsoft_user_id = any(p.member_user_ids) or exists (
        select 1 from groups g where g.project_id = p.id and u.microsoft_user_id = any(g.member_user_ids)
      )
    )
  ) or (
    lower(u.role) in ('faculty', 'adviser') and exists (
      select 1 from groups g where g.project_id = p.id and g.adviser_user_id = u.microsoft_user_id
    )
  )
`

export async function getFailedProjectForRecipient(projectId: string, userId: string) {
  await ensureProjectsSchema()
  const { rows: [project] } = await getDb().query<{
    title: string
    failureRemarks: string
    failedAt: string | null
    recordedBy: string | null
  }>(`
    select p.project_name as title, p.failure_remarks as "failureRemarks",
      p.archived_at::text as "failedAt", recorder.name as "recordedBy"
    from projects p
    left join users recorder on recorder.microsoft_user_id = p.archived_by_user_id
    where p.id = $1 and p.is_archived and p.failure_remarks is not null
      and $2 in (${failedProjectAudience})
  `, [projectId, userId])
  return project ?? null
}

export async function archiveProject(projectId: string, archivedByUserId: string, programs: string[], failureRemarks: string | null = null) {
  return withProjectStore(
    async () => {
      const update = `update projects
        set is_archived = true, archived_at = now(), archived_by_user_id = $2, failure_remarks = $4
        where id = $1 and is_archived = false and completed_at is null
          and lower(btrim(program)) = any($3::text[])
        returning *`
      const result = await getDb().query<ProjectRecord>(
        failureRemarks ? `
          with archived as (${update}), notified as (
            insert into notifications (recipient_user_id, actor_user_id, project_id, type, title, message, href, dedupe_key)
            select distinct recipient.user_id, $2, p.id, 'project_failed', 'Project marked as failed',
              p.project_name || ' was marked as failed. Open to read the coordinator’s remarks.',
              '/dashboard/failed-projects/' || p.id::text, 'project-failed:' || p.id::text || ':' || recipient.user_id
            from archived p cross join lateral (${failedProjectAudience}) recipient
            where recipient.user_id <> $2
            on conflict (dedupe_key) do nothing
          )
          select * from archived
        ` : update,
        [projectId, archivedByUserId, programs, failureRemarks]
      )
      return result.rows[0] ? mapRecord(result.rows[0]) : null
    },
    async () => {
      if (failureRemarks) throw new Error("Failed-project notifications require database storage.")
      const records = await readFileRecords()
      const record = records.find((item) => item.id === projectId && !item.is_archived && !item.completed_at &&
        programs.includes(item.program.trim().toLowerCase()))
      if (!record) return null
      record.is_archived = true
      record.archived_at = new Date().toISOString()
      record.archived_by_user_id = archivedByUserId
      record.failure_remarks = failureRemarks
      await writeFileRecords(records)
      return mapRecord(record)
    }
  )
}

export async function restoreArchivedProject(
  projectId: string,
  programs: string[],
  transferMemberUserIds: string[] = []
) {
  return withProjectStore(
    async () => {
      const archivedResult = await getDb().query<ProjectRecord>(
        `select * from projects where id = $1 and is_archived and failure_remarks is null
         and lower(btrim(program)) = any($2::text[]) limit 1`,
        [projectId, programs]
      )
      const archived = archivedResult.rows[0]
      if (!archived) return null

      const conflictResult = await getDb().query<{ member_user_id: string; program: string }>(
        `select distinct assigned.member_user_id, lower(btrim(program)) as program
         from projects
         cross join unnest(member_user_ids) assigned(member_user_id)
         where is_archived = false and completed_at is null
           and id <> $1
           and assigned.member_user_id = any($2::text[])`,
        [projectId, archived.member_user_ids]
      )
      const conflictIds = conflictResult.rows.map((row) => row.member_user_id)
      if (conflictResult.rows.some(({ program }) => !programs.includes(program))) {
        throw new ArchivedProjectRestoreConflictError([], true)
      }
      const approvedTransfers = new Set(transferMemberUserIds)
      if (conflictIds.some((userId) => !approvedTransfers.has(userId))) {
        throw new ArchivedProjectRestoreConflictError(conflictIds)
      }

      if (conflictIds.length > 0) {
        const transferredFrom = await getDb().query<{ id: string }>(
          `update projects
           set member_user_ids = array(
                 select user_id from unnest(member_user_ids) user_id
                 where not (user_id = any($1::text[]))
               ),
               sprint_creator_user_ids = array(
                 select user_id from unnest(sprint_creator_user_ids) user_id
                 where not (user_id = any($1::text[]))
               )
           where is_archived = false and completed_at is null
             and member_user_ids && $1::text[]
             and lower(btrim(program)) = any($2::text[])
           returning id`,
          [conflictIds, programs]
        )
        for (const previousProject of transferredFrom.rows) {
          await syncProjectGroupFromProject(previousProject.id)
        }
      }

      const result = await getDb().query<ProjectRecord>(
        `update projects
         set is_archived = false,
             archived_at = null,
             archived_by_user_id = null
         where id = $1 and is_archived and failure_remarks is null
           and lower(btrim(program)) = any($2::text[])
         returning *`,
        [projectId, programs]
      )
      await syncProjectGroupFromProject(projectId)
      return result.rows[0] ? mapRecord(result.rows[0]) : null
    },
    async () => {
      const records = await readFileRecords()
      const record = records.find((item) => item.id === projectId && item.is_archived &&
        !item.failure_remarks && programs.includes(item.program.trim().toLowerCase()))
      if (!record) return null
      const conflictingProjects = records.filter((item) => !item.is_archived && !item.completed_at &&
        item.id !== projectId && item.member_user_ids.some((id) => record.member_user_ids.includes(id)))
      if (conflictingProjects.some((item) => !programs.includes(item.program.trim().toLowerCase()))) {
        throw new ArchivedProjectRestoreConflictError([], true)
      }
      const conflicts = conflictingProjects
        .flatMap((item) => item.member_user_ids)
        .filter((userId) => record.member_user_ids.includes(userId))
      const uniqueConflicts = [...new Set(conflicts)]
      const approvedTransfers = new Set(transferMemberUserIds)
      if (uniqueConflicts.some((userId) => !approvedTransfers.has(userId))) {
        throw new ArchivedProjectRestoreConflictError(uniqueConflicts)
      }
      const transferred = new Set(uniqueConflicts)
      for (const item of conflictingProjects) {
        item.member_user_ids = item.member_user_ids.filter((id) => !transferred.has(id))
        item.sprint_creator_user_ids = item.sprint_creator_user_ids.filter((id) => !transferred.has(id))
      }
      record.is_archived = false
      record.archived_at = null
      record.archived_by_user_id = null
      await writeFileRecords(records)
      return mapRecord(record)
    }
  )
}

async function resolveProjectTerm(db: Pick<PoolClient, "query">, input: CreateProjectInput) {
  const { rows: [term] } = await db.query<{ id: string; label: string }>(
    "select id, label from project_configuration_options where category = 'sy_term' and (case when $1::text is not null then id::text = $1 else lower(label) = lower($2) end) for share",
    [input.syTermId ?? null, input.syTerm.trim()],
  )
  if (!term) throw Object.assign(new Error("Select a configured SY Term."), { code: "INVALID_SY_TERM" })
  return term
}

export async function createProject(input: CreateProjectInput, ownerUserId: string, requestId?: string) {
  return withProjectStore(
    async () => {
      const client = await getDb().connect()
      let stage = "begin"
      try {
        await client.query("begin")
        const project = normalizeProject(input)
        const normalizedProjectName = normalizeProjectNameForComparison(project.name)

        stage = "check-name"
        await client.query("select pg_advisory_xact_lock(hashtext('tracksphere-group-name'), hashtext($1))", [normalizedProjectName])
        const existingProjectResult = await client.query<{ id: string }>(
          `select id
           from projects
           where regexp_replace(lower(btrim(project_name)), '[^a-z0-9]+', '', 'g') = $1
           limit 1`,
          [normalizedProjectName]
        )

        if ((existingProjectResult.rowCount ?? 0) > 0) {
          throw new ProjectNameConflictError(project.name)
        }

        const studentSelections = [...new Set(input.exclusiveStudentUserIds ?? input.memberUserIds)]
          .filter((id) => id !== ownerUserId)
        const eligible = input.studentProgram
          ? await lockGroupStudentSelections(client, ownerUserId, input.studentProgram.tenantId,
            input.studentProgram.id, project.program, studentSelections)
          : null
        if (input.studentProgram && !eligible) {
          throw Object.assign(new Error("Student selection is no longer eligible."), { code: "STUDENT_SELECTION_INVALID" })
        }
        const resolveId = (id: string) => eligible?.get(id)?.id ?? id
        const requestedStudentUserIds = [...new Set(studentSelections.map(resolveId))]
        const requestedMemberUserIds = [...new Set([...input.memberUserIds.map(resolveId),
          ...(eligible ? requestedStudentUserIds : [])])].filter((id) => id !== ownerUserId)
        const memberAccess = (input.memberAccess ?? []).map((member) => ({ ...member, userId: resolveId(member.userId) }))
        if (eligible) {
          project.members = [...new Map([...eligible.values()].map(({ id, name }) => [id, name])).values()]
          for (const id of requestedStudentUserIds) {
            if (!memberAccess.some((member) => member.userId === id)) {
              memberAccess.push({ userId: id, role: "student", canCreateSprint: false })
            }
          }
        }
        const approvedTransferIds = new Set((input.transferMemberUserIds ?? []).map(resolveId))
        stage = "check-students"
        if (requestedStudentUserIds.length) {
          await client.query(
            `select microsoft_user_id from users
             where microsoft_user_id = any($1::text[]) order by microsoft_user_id for update`,
            [requestedStudentUserIds]
          )
        }
        const assignedResult = await client.query<{ member_user_id: string }>(
          `select distinct member_user_id
           from projects
           cross join unnest(member_user_ids) as assigned(member_user_id)
           where is_archived = false and completed_at is null
             and assigned.member_user_id = any($1::text[])`,
          [requestedStudentUserIds]
        )
        const assignedIds = assignedResult.rows.map((row) => row.member_user_id)

        if (assignedIds.some((memberUserId) => !approvedTransferIds.has(memberUserId))) {
          throw new StudentAlreadyAssignedError()
        }

        const transferIds = assignedIds.filter((memberUserId) =>
          approvedTransferIds.has(memberUserId)
        )

        if (transferIds.length > 0) {
          stage = "transfer-students"
          const transferredFrom = await client.query<{ id: string }>(
            `update projects
             set member_user_ids = array(
                   select existing.member_user_id
                   from unnest(member_user_ids) as existing(member_user_id)
                   where not (existing.member_user_id = any($1::text[]))
                 ),
                 sprint_creator_user_ids = array(
                   select existing.member_user_id
                   from unnest(sprint_creator_user_ids) as existing(member_user_id)
                   where not (existing.member_user_id = any($1::text[]))
                 ),
                 project_member = array(
                   select existing.member_name
                   from unnest(project_member) as existing(member_name)
                   where existing.member_name not in (
                     select name from users where microsoft_user_id = any($1::text[])
                     union all
                     select email from public.authorized_students
                     where ('authorized-student:' || id::text) = any($1::text[])
                   )
                 )
             where completed_at is null and not is_archived and member_user_ids && $1::text[]
             returning id`,
            [transferIds]
          )

          for (const previousProject of transferredFrom.rows) {
            await syncProjectGroupFromProject(previousProject.id, client)
          }
        }

        stage = "resolve-academic-term"
        const term = await resolveProjectTerm(client, input)
        project.syTermId = term.id
        project.syTerm = term.label

        stage = "insert-project"
        const result = await client.query<ProjectRecord>(
          `insert into projects (
             id,
             owner_user_id,
             member_user_ids,
             sprint_creator_user_ids,
             project_name,
             project_member,
             project_adviser,
             is_starred,
             program,
             year_level,
             sy_term,
             project_type,
             research_approach,
             group_type_label, sy_term_id
           )
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           returning
             id,
             owner_user_id,
             member_user_ids,
             sprint_creator_user_ids,
             project_name,
             project_member,
             project_adviser,
             is_starred,
             program,
             year_level,
             sy_term,
             project_type,
             research_approach,
             group_type_label, sy_term_id,
             created_at`,
          [
            project.id,
            ownerUserId,
            requestedMemberUserIds,
            (input.sprintCreatorUserIds ?? []).map(resolveId).filter((memberUserId) => memberUserId !== ownerUserId),
            project.name,
            project.members,
            project.advisers,
            project.starred,
            project.program,
            project.yearLevel,
            project.syTerm,
            project.projectType,
            project.researchApproach ?? null,
            project.groupTypeLabel ?? null,
            term.id,
          ]
        )

        stage = "sync-group"
        await syncProjectGroupFromProject(project.id, client)
        stage = "sync-member-access"
        await insertProjectMemberAccessRecords(project.id, ownerUserId, memberAccess, client)
        const createdProject = mapRecord(result.rows[0])
        stage = "commit"
        await client.query("commit")
        return createdProject
      } catch (error) {
        await client.query("rollback").catch(() => {
          console.error("Group creation rollback failed", { requestId, stage })
        })
        if (!(error instanceof ProjectNameConflictError) && !(error instanceof StudentAlreadyAssignedError)) {
          const code = typeof error === "object" && error && "code" in error ? error.code : undefined
          console.error("Group creation database failure", { requestId, stage, code })
        }
        throw error
      } finally {
        client.release()
      }
    },
    async () => {
      if (input.studentProgram) throw new Error("Student selection requires database storage.")
      const term = await resolveProjectTerm(getDb(), input)
      const project = normalizeProject({ ...input, syTerm: term.label, syTermId: term.id })
      const records = await readFileRecords()
      const normalizedProjectName = normalizeProjectNameForComparison(project.name)

      const duplicateProject = records.find(
        (record) =>
          normalizeProjectNameForComparison(record.project_name) === normalizedProjectName
      )

      if (duplicateProject) {
        throw new ProjectNameConflictError(project.name)
      }

      const requestedMemberUserIds = input.memberUserIds.filter(
        (memberUserId) => memberUserId !== ownerUserId
      )
      const requestedStudentUserIds = (input.exclusiveStudentUserIds ?? input.memberUserIds).filter(
        (memberUserId) => memberUserId !== ownerUserId
      )
      const approvedTransferIds = new Set(input.transferMemberUserIds ?? [])
      const assignedIds = new Set(
        records.flatMap((record) =>
          record.member_user_ids.filter((memberUserId) =>
            requestedStudentUserIds.includes(memberUserId)
          )
        )
      )

      if ([...assignedIds].some((memberUserId) => !approvedTransferIds.has(memberUserId))) {
        throw new StudentAlreadyAssignedError()
      }

      const transferredNames = new Set(
        input.members.filter((_, index) => approvedTransferIds.has(requestedStudentUserIds[index]))
      )
      for (const record of records) {
        record.member_user_ids = record.member_user_ids.filter(
          (memberUserId) => !approvedTransferIds.has(memberUserId)
        )
        record.sprint_creator_user_ids = record.sprint_creator_user_ids.filter(
          (memberUserId) => !approvedTransferIds.has(memberUserId)
        )
        record.project_member = record.project_member.filter(
          (memberName) => !transferredNames.has(memberName)
        )
      }

      records.unshift({
        ...toRecord(project, ownerUserId),
        member_user_ids: requestedMemberUserIds,
        sprint_creator_user_ids: (input.sprintCreatorUserIds ?? []).filter(
          (memberUserId) => memberUserId !== ownerUserId
        ),
      })
      await writeFileRecords(records)
      return project
    },
    false
  )
}

export async function updateProjectStarred(
  projectId: string,
  ownerUserId: string,
  starred: boolean
) {
  return withProjectStore(
    async () => {
      const accessResult = await getDb().query<{ id: string }>(
        `select id
         from projects
         where id = $1
           and (
             owner_user_id = $2
             or $2 = any(member_user_ids)
             or $2 = 'tester-admin'
             or exists (
               select 1
               from groups project_group
               where project_group.project_id = projects.id
                 and $2 = any(project_group.member_user_ids)
             )
             or exists (
               select 1
               from users adviser_login
               where adviser_login.microsoft_user_id = $2
                 and adviser_login.name = any(projects.project_adviser)
             )
             or exists (
               select 1
               from program_coordinator_assignments coordinator_assignment
               inner join project_configuration_options program_option
                 on program_option.id = coordinator_assignment.program_option_id
               where coordinator_assignment.faculty_user_id = $2
                 and lower(program_option.label) = lower(projects.program)
             )
           )
         limit 1`,
        [projectId, ownerUserId]
      )

      if ((accessResult.rowCount ?? 0) === 0) {
        return null
      }

      if (starred) {
        await getDb().query(
          `insert into project_starred_preferences (project_id, user_id)
           values ($1, $2)
           on conflict (project_id, user_id) do nothing`,
          [projectId, ownerUserId]
        )
      } else {
        await getDb().query(
          `delete from project_starred_preferences
           where project_id = $1
             and user_id = $2`,
          [projectId, ownerUserId]
        )
      }

      const result = await getDb().query<ProjectRecord>(
        `select
           projects.id,
           projects.owner_user_id,
           projects.member_user_ids,
           projects.sprint_creator_user_ids,
           projects.project_name,
           projects.project_member,
           projects.project_adviser,
           (project_starred_preferences.project_id is not null) as is_starred,
           projects.program,
           projects.year_level,
           projects.sy_term, projects.sy_term_id,
           term.label as assigned_sy_term,
           projects.project_type,
           projects.group_type_label,
           projects.research_approach,
           projects.created_at, projects.completed_at
         from projects
         left join project_configuration_options term on term.id = projects.sy_term_id and term.category = 'sy_term'
         left join project_starred_preferences
           on project_starred_preferences.project_id = projects.id
          and project_starred_preferences.user_id = $2
         where projects.id = $1`,
        [projectId, ownerUserId]
      )

      return result.rows[0] ? mapRecord(result.rows[0]) : null
    },
    async () => {
      const records = await readFileRecords()
      const matchingRecord = records.find(
        (record) =>
          record.id === projectId &&
          (
            record.owner_user_id === ownerUserId ||
            record.member_user_ids.includes(ownerUserId)
          )
      )

      if (!matchingRecord) {
        return null
      }

      const preferences = await readFileStarredPreferences()
      const nextPreferences = starred
        ? preferences.some(
            (record) =>
              record.project_id === projectId && record.user_id === ownerUserId
          )
          ? preferences
          : [...preferences, { project_id: projectId, user_id: ownerUserId }]
        : preferences.filter(
            (record) =>
              !(
                record.project_id === projectId && record.user_id === ownerUserId
              )
          )

      await writeFileStarredPreferences(nextPreferences)

      return mapRecord({
        ...matchingRecord,
        is_starred: starred,
      })
    }
  )
}

async function insertProjectMemberAccessRecords(
  projectId: string,
  ownerUserId: string,
  memberAccess: Array<{
    userId: string
    role: string
    canCreateSprint: boolean
  }>,
  client: PoolClient
) {
  const normalizedAccessByUserId = new Map<
    string,
    {
      userId: string
      role: string
      canCreateSprint: boolean
    }
  >()

  for (const member of memberAccess) {
    const userId = member.userId.trim()

    if (!userId || userId === ownerUserId) {
      continue
    }

    const role =
      member.role === "adviser"
        ? "faculty"
        : member.role === "faculty" || member.role === "admin" || member.role === "student"
          ? member.role
          : "student"
    const canCreateSprint =
      role === "faculty" || role === "admin" ? true : member.canCreateSprint === true

    normalizedAccessByUserId.set(userId, {
      userId,
      role,
      canCreateSprint,
    })
  }

  const normalizedAccess = [...normalizedAccessByUserId.values()]

  if (normalizedAccess.length === 0) {
    await syncProjectGroupFromProject(projectId, client)
    return
  }

  const memberUserIds = normalizedAccess.map((member) => member.userId)
  const sprintCreatorUserIds = normalizedAccess
    .filter((member) => member.canCreateSprint)
    .map((member) => member.userId)

  await client.query(
    `update groups
     set created_by_user_id = $2,
         member_user_ids = $3::text[],
         sprint_creator_user_ids = $4::text[],
         updated_at = now()
     where project_id = $1`,
    [projectId, ownerUserId, memberUserIds, sprintCreatorUserIds]
  )

  await client.query(
    `insert into groups (
       project_id,
       group_name,
       adviser_user_id,
       created_by_user_id,
       member_user_ids,
       sprint_creator_user_ids
     )
     select
       p.id,
       p.project_name,
       null,
       $2,
       $3::text[],
       $4::text[]
     from projects p
     where p.id = $1
       and not exists (
         select 1
         from groups g
         where g.project_id = p.id
       )`,
    [projectId, ownerUserId, memberUserIds, sprintCreatorUserIds]
  )
}

async function syncProjectGroupFromProject(projectId: string, database: Pick<PoolClient, "query"> = getDb()) {
  await database.query(
    `update groups
     set group_name = projects.project_name,
         created_by_user_id = projects.owner_user_id,
         member_user_ids = projects.member_user_ids,
         sprint_creator_user_ids = projects.sprint_creator_user_ids,
         updated_at = now()
     from projects
     where projects.id = $1
       and groups.project_id = projects.id`,
    [projectId]
  )

  await database.query(
    `insert into groups (
       project_id,
       group_name,
       adviser_user_id,
       created_by_user_id,
       member_user_ids,
       sprint_creator_user_ids
     )
     select
       p.id,
       p.project_name,
       null,
       p.owner_user_id,
       p.member_user_ids,
       p.sprint_creator_user_ids
     from projects p
     where p.id = $1
       and not exists (
         select 1
         from groups g
         where g.project_id = p.id
       )`,
    [projectId]
  )
}

export async function ensureProjectExists(projectId: string, ownerUserId: string) {
  return withProjectStore(
    async () => {
      const existingProject = await getDb().query<{ id: string }>(
        `select id
         from projects
         where id = $1
           and (
             owner_user_id = $2
             or $2 = any(member_user_ids)
           )
         limit 1`,
        [projectId, ownerUserId]
      )

      if ((existingProject.rowCount ?? 0) > 0) {
        return
      }

      const fileRecords = await readFileRecords()
      const matchingRecord = fileRecords.find(
        (record) =>
          record.id === projectId &&
          (
            record.owner_user_id === ownerUserId ||
            record.member_user_ids.includes(ownerUserId)
          )
      )

      if (!matchingRecord) {
        return
      }

      await insertProjectRecord(matchingRecord)
    },
    async () => undefined
  )
}

export async function canUserCreateSprintInProject(
  projectId: string,
  userId: string,
  userRole: "student" | "faculty" | "admin"
) {
  if (userRole === "faculty" || userRole === "admin") {
    return true
  }

  return withProjectStore(
    async () => {
      const result = await getDb().query<{ can_create_sprint: boolean }>(
        `select (
           p.owner_user_id = $2
           or $2 = any(coalesce(g.sprint_creator_user_ids, p.sprint_creator_user_ids))
         ) as can_create_sprint
         from projects p
         left join groups g
           on g.project_id = p.id
         where p.id = $1
           and (
             p.owner_user_id = $2
             or $2 = any(p.member_user_ids)
           )
         limit 1`,
        [projectId, userId]
      )

      return result.rows[0]?.can_create_sprint === true
    },
    async () => {
      const records = await readFileRecords()
      const project = records.find(
        (record) =>
          record.id === projectId &&
          (record.owner_user_id === userId || record.member_user_ids.includes(userId))
      )

      if (!project) {
        return false
      }

      return project.owner_user_id === userId || project.sprint_creator_user_ids.includes(userId)
    }
  )
}

function normalizeProjectMemberRole(role: string): "student" | "faculty" | "admin" {
  if (role === "faculty" || role === "admin") {
    return role
  }

  return "student"
}

function canManageProjectMembers(userRole: "student" | "faculty" | "admin") {
  return userRole === "faculty" || userRole === "admin"
}

export async function listProjectMembers(
  projectId: string,
  userId: string,
  userRole: "student" | "faculty" | "admin"
): Promise<ProjectMemberAccessView[]> {
  return withProjectStore(
    async () => {
      const access = await getDb().query<{ can_access: boolean }>(
        `select exists (
           select 1
           from projects p
           where p.id = $1
             and (
               p.owner_user_id = $2
               or $2 = any(p.member_user_ids)
               or $3 in ('faculty', 'admin')
             )
         ) as can_access`,
        [projectId, userId, userRole]
      )

      if (access.rows[0]?.can_access !== true) {
        return []
      }

      const result = await getDb().query<{
        user_id: string
        name: string
        email: string
        role: string
        can_create_sprint: boolean
        project_role: string
        is_owner: boolean
      }>(
        `with project_scope as (
           select *
           from projects
           where id = $1
           limit 1
         ),
         group_scope as (
           select *
           from groups
           where project_id = $1
           limit 1
         ),
         project_people as (
           select owner_user_id as user_id
           from project_scope
           union
           select unnest(member_user_ids) as user_id
           from project_scope
         ),
         latest_logins as (
           select distinct on (microsoft_user_id)
             microsoft_user_id,
             name,
             email,
             role
           from users
           order by microsoft_user_id, login_at desc
         )
         select
           people.user_id,
           coalesce(login.name, people.user_id) as name,
           coalesce(login.email, '') as email,
           case
             when project_scope.owner_user_id = people.user_id then coalesce(nullif(login.role, ''), 'faculty')
             else coalesce(nullif(login.role, ''), 'student')
          end as role,
          case
            when project_scope.owner_user_id = people.user_id then true
            else people.user_id = any(
              coalesce(group_scope.sprint_creator_user_ids, project_scope.sprint_creator_user_ids)
            )
           end as can_create_sprint,
           project_scope.owner_user_id = people.user_id as is_owner,
           coalesce(project_scope.member_project_roles ->> people.user_id, '') as project_role
         from project_people people
         cross join project_scope
         left join group_scope
           on true
         left join latest_logins login
           on login.microsoft_user_id = people.user_id
         where project_scope.owner_user_id <> people.user_id
           and coalesce(login.role, 'student') not in ('faculty', 'admin')
         order by is_owner desc, name asc, email asc`,
        [projectId]
      )

      return result.rows.map((row) => ({
        userId: row.user_id,
        name: row.name,
        email: row.email,
        role: normalizeProjectMemberRole(row.role),
        projectRole: row.project_role,
        canCreateSprint: row.can_create_sprint === true,
        isOwner: row.is_owner === true,
      }))
    },
    async () => {
      const records = await readFileRecords()
      const project = records.find(
        (record) =>
          record.id === projectId &&
          (
            record.owner_user_id === userId ||
            record.member_user_ids.includes(userId) ||
            canManageProjectMembers(userRole)
          )
      )

      if (!project) {
        return []
      }

      return project.member_user_ids.map((memberUserId, index) => ({
        userId: memberUserId,
        name: project.project_member[index] ?? memberUserId,
        email: "",
        role: "student",
        projectRole: project.member_project_roles?.[memberUserId] ?? "",
        canCreateSprint: project.sprint_creator_user_ids.includes(memberUserId),
        isOwner: false,
      }))
    }
  )
}

export async function updateOwnProjectRole(projectId: string, userId: string, label: string) {
  return withProjectStore(
    async () => {
      const result = await getDb().query(
        `update projects
         set member_project_roles = case when $3::text = ''
           then member_project_roles - $2::text
           else jsonb_set(member_project_roles, array[$2::text], to_jsonb($3::text))
         end
         where id = $1 and $2 = any(member_user_ids) and owner_user_id <> $2
           and not is_archived and repository_published_at is null`,
        [projectId, userId, label]
      )
      return Boolean(result.rowCount)
    },
    async () => {
      const records = await readFileRecords()
      const project = records.find((record) => record.id === projectId && !record.is_archived &&
        record.owner_user_id !== userId && record.member_user_ids.includes(userId))
      if (!project) return false
      const roles = { ...project.member_project_roles }
      if (label) roles[userId] = label
      else delete roles[userId]
      project.member_project_roles = roles
      await writeFileRecords(records)
      return true
    },
    false
  )
}

export async function updateProjectMemberAccess(
  projectId: string,
  targetUserId: string,
  input: {
    projectRole: string
    canCreateSprint: boolean
  },
  actorUserId: string,
  actorRole: "student" | "faculty" | "admin"
): Promise<ProjectMemberAccessView | null> {
  return withProjectStore(
    async () => {
      const target = await getDb().query<{
        owner_user_id: string
        target_name: string
        target_email: string
        target_role: string
        current_can_create_sprint: boolean
        actor_can_access: boolean
      }>(
        `select
           p.owner_user_id,
           login.name as target_name,
           login.email as target_email,
           coalesce(login.role, 'student') as target_role,
           $2 = any(coalesce(g.sprint_creator_user_ids, p.sprint_creator_user_ids)) as current_can_create_sprint,
           (
             p.owner_user_id = $3
             or $3 = any(p.member_user_ids)
             or $4 in ('faculty', 'admin')
           ) as actor_can_access
         from projects p
         inner join users login
           on login.microsoft_user_id = $2
         left join groups g
           on g.project_id = p.id
         where p.id = $1
         limit 1`,
        [projectId, targetUserId, actorUserId, actorRole]
      )

      const targetRow = target.rows[0]

      if (
        !targetRow ||
        targetRow.owner_user_id === targetUserId ||
        ["faculty", "admin"].includes(targetRow.target_role) ||
        targetRow.actor_can_access !== true
      ) {
        return null
      }

      const nextProjectRole = input.projectRole.trim().slice(0, 40)
      const nextCanCreateSprint = canManageProjectMembers(actorRole)
        ? input.canCreateSprint === true
        : targetRow.current_can_create_sprint === true

      await getDb().query(
        `update projects
         set member_user_ids = case
               when $2 = any(member_user_ids) then member_user_ids
               else array_append(member_user_ids, $2)
             end,
             project_member = case
               when not ($4 = any(project_member)) then array_append(project_member, $4)
               else project_member
             end,
             sprint_creator_user_ids = case
               when $3 = true and not ($2 = any(sprint_creator_user_ids)) then array_append(sprint_creator_user_ids, $2)
               when $3 = false then array_remove(sprint_creator_user_ids, $2)
               else sprint_creator_user_ids
             end
         where id = $1`,
        [
          projectId,
          targetUserId,
          nextCanCreateSprint,
          targetRow.target_name,
        ]
      )

      await syncProjectGroupFromProject(projectId)

      return {
        userId: targetUserId,
        name: targetRow.target_name,
        email: targetRow.target_email,
        role: "student",
        projectRole: nextProjectRole,
        canCreateSprint: nextCanCreateSprint,
        isOwner: false,
      }
    },
    async () => null
  )
}

export async function addProjectStudentMember(
  projectId: string,
  targetUserId: string,
  actorUserId: string,
  actorRole: "student" | "faculty" | "admin",
  transferApproved = false
): Promise<ProjectMemberAccessView | null> {
  if (!canManageProjectMembers(actorRole)) {
    return null
  }

  return withProjectStore(
    async () => {
      const target = await getDb().query<{
        owner_user_id: string
        target_name: string
        target_email: string
        target_role: string
      }>(
        `select
           p.owner_user_id,
           login.name as target_name,
           login.email as target_email,
           coalesce(login.role, 'student') as target_role
         from projects p
         inner join users login
           on login.microsoft_user_id = $2
         where p.id = $1
           and (
             p.owner_user_id = $3
             or $3 = any(p.member_user_ids)
             or $4 in ('faculty', 'admin')
           )
         limit 1`,
        [projectId, targetUserId, actorUserId, actorRole]
      )

      const targetRow = target.rows[0]

      if (
        !targetRow ||
        targetRow.owner_user_id === targetUserId ||
        ["faculty", "admin"].includes(targetRow.target_role)
      ) {
        return null
      }

      const existingAssignments = await getDb().query<{ id: string }>(
        `select id
         from projects
         where id <> $1 and completed_at is null and not is_archived
           and $2 = any(member_user_ids)`,
        [projectId, targetUserId]
      )

      if ((existingAssignments.rowCount ?? 0) > 0 && !transferApproved) {
        throw new StudentAlreadyAssignedError()
      }

      if ((existingAssignments.rowCount ?? 0) > 0) {
        await getDb().query(
          `update projects
           set member_user_ids = array_remove(member_user_ids, $1),
               sprint_creator_user_ids = array_remove(sprint_creator_user_ids, $1),
               project_member = array_remove(project_member, $2)
           where id <> $3 and completed_at is null and not is_archived
             and $1 = any(member_user_ids)`,
          [targetUserId, targetRow.target_name, projectId]
        )

        for (const previousProject of existingAssignments.rows) {
          await syncProjectGroupFromProject(previousProject.id)
        }
      }

      await getDb().query(
        `update projects
         set member_user_ids = case
               when $2 = any(member_user_ids) then member_user_ids
               else array_append(member_user_ids, $2)
             end,
             project_member = case
               when $3 = any(project_member) then project_member
               else array_append(project_member, $3)
             end,
             sprint_creator_user_ids = array_remove(sprint_creator_user_ids, $2)
         where id = $1`,
        [projectId, targetUserId, targetRow.target_name]
      )

      await syncProjectGroupFromProject(projectId)

      return {
        userId: targetUserId,
        name: targetRow.target_name,
        email: targetRow.target_email,
        role: "student",
        projectRole: "",
        canCreateSprint: false,
        isOwner: false,
      }
    },
    async () => null
  )
}

export async function removeProjectStudentMember(
  projectId: string,
  targetUserId: string,
  actorUserId: string,
  actorRole: "student" | "faculty" | "admin"
): Promise<boolean> {
  if (!canManageProjectMembers(actorRole)) {
    return false
  }

  return withProjectStore(
    async () => {
      const target = await getDb().query<{
        owner_user_id: string
        target_name: string
        target_role: string
      }>(
        `select
           p.owner_user_id,
           coalesce(login.name, '') as target_name,
           coalesce(login.role, 'student') as target_role
         from projects p
         left join users login
           on login.microsoft_user_id = $2
         where p.id = $1
           and (
             p.owner_user_id = $3
             or $3 = any(p.member_user_ids)
             or $4 in ('faculty', 'admin')
           )
         limit 1`,
        [projectId, targetUserId, actorUserId, actorRole]
      )

      const targetRow = target.rows[0]

      if (
        !targetRow ||
        targetRow.owner_user_id === targetUserId ||
        ["faculty", "admin"].includes(targetRow.target_role)
      ) {
        return false
      }

      await getDb().query(
        `update projects
         set member_user_ids = array_remove(member_user_ids, $2),
             sprint_creator_user_ids = array_remove(sprint_creator_user_ids, $2),
             project_member = case
               when $3 <> '' then array_remove(project_member, $3)
               else project_member
             end
         where id = $1`,
        [projectId, targetUserId, targetRow.target_name]
      )

      await syncProjectGroupFromProject(projectId)

      return true
    },
    async () => false
  )
}
