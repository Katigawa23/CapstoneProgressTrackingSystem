import { randomUUID } from "node:crypto"
import { withProjectJournalLock } from "@/lib/server-capstone-phases"
import { listAssignedCoordinatorProgramLabels } from "@/lib/server-coordinator-assignments"
import { getDb } from "@/lib/server-db"
import { finalProjectType, MAX_FINAL_PDF_BYTES, parseSystemUrl, type FinalProject } from "@/lib/final-materials"
import { ensureProjectsSchema } from "@/lib/server-project-repository"
import { createNotification } from "@/lib/server-notification-repository"

type Actor = { id: string; role: string }
type Row = Omit<FinalProject, "status"> & { status: FinalProject["status"] | null }
let schema: Promise<unknown> | undefined

async function ensureSchema() {
  await ensureProjectsSchema()
  schema ??= getDb().query(`
    select pg_advisory_xact_lock(817293008);
    create table if not exists project_final_materials (
      project_id uuid primary key references projects(id) on delete cascade,
      title text not null,
      type text not null constraint project_final_materials_type_nonempty check (btrim(type) <> ''),
      student_ids text[] not null,
      members text[] not null,
      advisers text[] not null,
      pdf bytea,
      system_url text,
      revision uuid,
      status text check (status in ('pending','returned','published')),
      remarks text,
      reviewed_by text,
      check (status is null or (pdf is not null and revision is not null)),
      check (status is null or type <> 'Capstone' or system_url is not null)
    );
    alter table project_final_materials
      add column if not exists keywords text[] not null default '{}',
      add column if not exists abstract text;
    do $$
    begin
      if exists (
        select 1 from pg_constraint
        where conrelid = 'project_final_materials'::regclass
          and conname = 'project_final_materials_type_check'
      ) then
        alter table project_final_materials
          drop constraint project_final_materials_type_check,
          add constraint project_final_materials_type_nonempty check (btrim(type) <> '');
      end if;
    end $$;
    alter table project_final_materials enable row level security;
    create index if not exists project_final_materials_published on project_final_materials (title) where status='published';
  `).catch((error) => {
    schema = undefined
    throw error
  })
  await schema
}

async function coordinatorPrograms(actor: Actor) {
  return actor.role === "faculty"
    ? (await listAssignedCoordinatorProgramLabels(actor.id)).map((label) => label.toLowerCase())
    : []
}

const coordinatorScope = `(lower(p.program) = any($2::text[])
  or ($1='tester-coordinator' and cardinality($2::text[])=0 and p.owner_user_id=$1))`
const publishedScope = "m.status='published' and p.repository_published_at is not null"

const fields = `p.id, p.project_name as title, m.type, p.group_type_label as "groupTypeLabel", term.label as "syTerm",
  extract(year from p.completed_at at time zone 'Asia/Manila')::integer as year,
  m.members, m.advisers, m.status, m.keywords, m.abstract, m.system_url as "systemUrl"`

export async function listFinalProjects(actor: Actor, view: "published" | "own" | "review") {
  await ensureSchema()
  const programs = view === "review" ? await coordinatorPrograms(actor) : []
  if (view === "review" && actor.role !== "faculty") return []
  if (view === "own" && actor.role !== "student") return []
  if (view === "published" && actor.role !== "student" && actor.role !== "faculty") return []
  const scope = view === "published" ? publishedScope
    : view === "own" ? "$1=any(m.student_ids)" : coordinatorScope
  const params = view === "published" ? [] : view === "own" ? [actor.id] : [actor.id, programs]
  const { rows } = await getDb().query<Row>(`
    select ${fields}, ${view === "published" ? 'null as remarks, null as revision' : 'm.remarks, m.revision'}
    from project_final_materials m join projects p on p.id=m.project_id
    left join project_configuration_options term on term.id = p.sy_term_id and term.category = 'sy_term'
    where p.completed_at is not null and ${scope} order by p.completed_at desc, p.project_name
  `, params)
  return rows.map((row): FinalProject => ({ ...row, status: row.status ?? "missing" }))
}

export class FinalMaterialsError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

export async function completeFinalProject(id: string, actor: Actor) {
  await ensureSchema()
  const programs = await coordinatorPrograms(actor)
  if (actor.role !== "faculty") throw new FinalMaterialsError("Only the assigned coordinator can complete this group.", 403)
  const completed = await withProjectJournalLock(id, async ({ client, project, schedule }) => {
    const type = finalProjectType(project.projectType)
    if (!type) throw new FinalMaterialsError("This group has no project type.")
    const { rowCount } = await client.query(`
      update projects p set completed_at=clock_timestamp()
      where p.id=$3 and p.completed_at is null and not p.is_archived and ${coordinatorScope}
      returning p.id
    `, [actor.id, programs, id])
    if (!rowCount) throw new FinalMaterialsError("This group is already completed or outside your assigned program.", 409)
    if (type === "Capstone" && !schedule?.resumedAt) {
      throw new FinalMaterialsError("Start Capstone 2 before completing the group.", 409)
    }
    await client.query(`
      insert into project_final_materials(project_id,title,type,student_ids,members,advisers)
      select p.id,p.project_name,$2,
        coalesce(students.ids,'{}'), coalesce(students.names,'{}'),
        case when adviser.name is null then p.project_adviser else array[adviser.name] end
      from projects p
      left join lateral (
        select array_agg(u.microsoft_user_id order by u.name,u.microsoft_user_id) as ids,
               array_agg(u.name order by u.name,u.microsoft_user_id) as names
        from (
          select distinct on (microsoft_user_id) microsoft_user_id,name,role
          from users where microsoft_user_id=any(p.member_user_ids)
          order by microsoft_user_id,login_at desc
        ) u where u.role='student'
      ) students on true
      left join lateral (
        select u.name from groups g join users u on u.microsoft_user_id=g.adviser_user_id
        where g.project_id=p.id order by g.updated_at desc,u.login_at desc limit 1
      ) adviser on true
      where p.id=$1
    `, [id, type])
    return true
  })
  if (!completed) throw new FinalMaterialsError("Group unavailable.", 404)
}

export async function submitFinalMaterials(id: string, actor: Actor, form: FormData) {
  if (actor.role !== "student") throw new FinalMaterialsError("Only student group members can submit materials.", 403)
  await ensureSchema()
  const { rows: [group] } = await getDb().query<{ type: FinalProject["type"] }>(`
    select type from project_final_materials where project_id=$1 and $2=any(student_ids)
  `, [id, actor.id])
  if (!group) throw new FinalMaterialsError("Completed group unavailable.", 404)
  const file = form.get("paper")
  if (!(file instanceof File) || !file.size) throw new FinalMaterialsError("Choose the complete final paper in PDF format.")
  if (file.size > MAX_FINAL_PDF_BYTES) throw new FinalMaterialsError("The PDF must be 4 MB or smaller.")
  const pdf = Buffer.from(await file.arrayBuffer())
  if (!/\.pdf$/i.test(file.name) || pdf.subarray(0, 5).toString() !== "%PDF-" ||
      !pdf.subarray(-1024).includes("%%EOF")) {
    throw new FinalMaterialsError("Upload a valid PDF file for the complete final paper.")
  }
  const systemUrl = group.type === "Capstone" ? parseSystemUrl(String(form.get("systemUrl") ?? "")) : null
  if (group.type === "Capstone" && (!systemUrl || systemUrl.length > 2048)) {
    throw new FinalMaterialsError("Enter a valid deployed system URL beginning with https:// or http://.")
  }
  const abstract = String(form.get("abstract") ?? "").trim()
  const rawKeywords = String(form.get("keywords") ?? "").trim()
  if (abstract.length > 3000 || rawKeywords.length > 300) {
    throw new FinalMaterialsError("Use up to 3,000 characters for the abstract and 300 for keywords.")
  }
  const keywords = [...new Set(rawKeywords.split(",").map((keyword) => keyword.trim()).filter(Boolean))]
  const revision = randomUUID()
  const { rowCount } = await getDb().query(`
    update project_final_materials set pdf=$3,system_url=$4,revision=$5,abstract=$6,keywords=$7,status='pending',remarks=null,reviewed_by=null
    where project_id=$1 and $2=any(student_ids) and (status is null or status='returned')
  `, [id, actor.id, pdf, systemUrl, revision, abstract || null, keywords])
  if (!rowCount) throw new FinalMaterialsError("This submission is already under review or published.", 409)
  try {
    const { rows } = await getDb().query<{ recipient: string }>(`
      select distinct u.microsoft_user_id as recipient
      from projects p join users u on lower(u.role) in ('faculty', 'adviser')
      where p.id=$1 and (
        exists (select 1 from program_coordinator_assignments ca
          join project_configuration_options o on o.id=ca.program_option_id
          where ca.faculty_user_id=u.microsoft_user_id and lower(o.label)=lower(p.program))
        or (u.microsoft_user_id='tester-coordinator' and p.owner_user_id=u.microsoft_user_id
          and not exists (select 1 from program_coordinator_assignments ca
            where ca.faculty_user_id=u.microsoft_user_id))
      )
    `, [id])
    await Promise.all(rows.map(({ recipient }) => createNotification({
      recipientUserId: recipient, actorUserId: actor.id, type: "final_materials_submitted",
      title: "Final materials ready for review", message: "A group submitted its final project materials.",
      href: "/coordinator/completed-projects", dedupeKey: `final-submitted:${revision}:${recipient}`,
    })))
  } catch (error) {
    console.error("Could not notify coordinators about final materials", error)
  }
}

export async function reviewFinalMaterials(id: string, actor: Actor, input: {
  action?: unknown; remarks?: unknown; revision?: unknown; confirmed?: unknown
}) {
  if (actor.role !== "faculty") throw new FinalMaterialsError("Only the assigned coordinator can review submissions.", 403)
  await ensureSchema()
  const programs = await coordinatorPrograms(actor)
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() : ""
  const publish = input.action === "publish"
  if (publish ? input.confirmed !== true : input.action !== "return" || !remarks || remarks.length > 4000) {
    throw new FinalMaterialsError(publish ? "Confirm that you reviewed the final materials." : "Enter remarks of 1 to 4,000 characters.")
  }
  if (typeof input.revision !== "string") throw new FinalMaterialsError("Reload the submission before reviewing.")
  const { rowCount } = await getDb().query(`
    with reviewed as (
      update project_final_materials m set status=$5,remarks=$6,reviewed_by=$1
      from projects p where p.id=m.project_id and p.id=$3 and p.completed_at is not null
        and ${coordinatorScope} and m.status='pending' and m.revision::text=$4
      returning m.project_id
    )
    update projects set repository_published_at=case when $5='published' then clock_timestamp() else null end
    where id in (select project_id from reviewed)
  `, [actor.id, programs, id, input.revision, publish ? "published" : "returned", publish ? null : remarks])
  if (!rowCount) throw new FinalMaterialsError("This submission changed or is unavailable. Reload to see its current status.", 409)
  try {
    const { rows } = await getDb().query<{ recipient: string }>(`
      select u.microsoft_user_id as recipient from project_final_materials m
      join users u on u.microsoft_user_id=any(m.student_ids)
      where m.project_id=$1 and u.role='student'
    `, [id])
    await Promise.all(rows.map(({ recipient }) => createNotification({
      recipientUserId: recipient, actorUserId: actor.id,
      type: publish ? "final_materials_published" : "final_materials_returned",
      title: publish ? "Final materials approved" : "Final materials returned for revision",
      message: publish ? "Your project is now in the Project Library." : "Open your group submission to review the coordinator’s remarks.",
      href: "/dashboard/project-repository", dedupeKey: `final-reviewed:${input.revision}:${recipient}`,
    })))
  } catch (error) {
    console.error("Could not notify students about final materials", error)
  }
}

export async function readFinalPaper(id: string, actor: Actor) {
  if (actor.role !== "student" && actor.role !== "faculty") return null
  await ensureSchema()
  const programs = await coordinatorPrograms(actor)
  const scope = actor.role === "student"
    ? `(${publishedScope} or $1=any(m.student_ids))`
    : `(${publishedScope} or ${coordinatorScope})`
  const { rows: [row] } = await getDb().query<{ pdf: Buffer }>(`
    select m.pdf from project_final_materials m join projects p on p.id=m.project_id
    where p.id=$3 and p.completed_at is not null and m.pdf is not null and ${scope}
      and $2::text[] is not null
  `, [actor.id, programs, id])
  return row?.pdf ?? null
}
