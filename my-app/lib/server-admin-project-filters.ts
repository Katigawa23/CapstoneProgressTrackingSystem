import { getDb } from "@/lib/server-db"
import { listProjectConfigurationOptions } from "@/lib/server-project-configuration"

export async function listAdminProjectPrograms() {
  const options = await listProjectConfigurationOptions()
  return options.filter(({ category }) => category === "program").map(({ id, label, programGroupTypes }) => ({
    id, label, types: (programGroupTypes ?? []).map((type) => type.label),
  }))
}

export async function listFilteredAdminProjectIds(programId: string, type: string) {
  if (!programId && !type) return null
  const result = await getDb().query<{ id: string }>(`
    select project.id from projects project
    where project.is_archived = false and project.repository_published_at is null
      and ($2 = '' or lower(btrim(coalesce(nullif(project.group_type_label, ''), project.project_type))) = $2)
      and exists (
        select 1 from project_configuration_options program
        where program.category = 'program' and ($1 = '' or program.id::text = $1)
          and case when to_jsonb(project)->>'program_option_id' is not null
            then program.id::text = to_jsonb(project)->>'program_option_id'
            else lower(btrim(program.label)) = lower(btrim(project.program)) end
          and ($2 = '' or exists (
            select 1 from jsonb_array_elements(program.program_group_type_options) as option(value)
            where lower(btrim(option.value->>'label')) = $2
          ))
      )
  `, [programId, type])
  return result.rows.map(({ id }) => id)
}
