import { NextResponse } from "next/server"
import { revalidatePath, revalidateTag } from "next/cache"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import {
  createProjectConfigurationOption,
  deleteProjectConfigurationOption,
  listProjectConfigurationOptions,
  type ProjectConfigurationCategory,
  updateProjectConfigurationOption,
} from "@/lib/server-project-configuration"
import { isProgramGroupType, PROJECT_METADATA_MAX_LENGTH, type ProgramGroupTypeOption } from "@/lib/projects"
import { listAssignedCoordinatorProgramLabels } from "@/lib/server-coordinator-assignments"

const categories = new Set<ProjectConfigurationCategory>([
  "program",
  "year_level",
  "group_type",
  "sy_term",
])

function isDuplicateError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505"
}

function isForeignKeyError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23503"
}

function readProgramGroupTypes(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 30) return null
  const options: ProgramGroupTypeOption[] = []
  const labels = new Set<string>()
  for (const item of value) {
    const label = typeof item?.label === "string" ? item.label.trim() : ""
    const key = label.toLowerCase()
    const workflow = item?.workflow
    if (!label || label.length > PROJECT_METADATA_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(label) ||
        ["other", "__other__"].includes(key) || labels.has(key) || !isProgramGroupType(workflow)) return null
    const reserved = ["Capstone", "Thesis", "Research"].find((type) => type.toLowerCase() === key)
    if (reserved && reserved !== workflow) return null
    labels.add(key)
    const requiresResearchApproach = item.requiresResearchApproach
    if (requiresResearchApproach !== undefined && typeof requiresResearchApproach !== "boolean") return null
    options.push({ label, workflow, requiresResearchApproach })
  }
  return options
}

export async function GET() {
  try {
    const user = await requireAuthenticatedUser()
    const options = await listProjectConfigurationOptions()
    const assignedPrograms = user.id === "tester-admin"
      ? []
      : await listAssignedCoordinatorProgramLabels(user.id)
    if (assignedPrograms.length > 0 || user.id === "tester-coordinator") {
      const allowed = new Set(assignedPrograms.map((label) => label.toLowerCase()))
      return NextResponse.json({ options: options.filter((option) => option.category !== "program" || allowed.has(option.label.toLowerCase())) })
    }
    return NextResponse.json({ options })
  } catch (error) {
    console.error("Failed to load project configuration", error)
    return NextResponse.json({ error: "Failed to load configuration options." }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    if (user.id !== "tester-admin") return NextResponse.json({ error: "Superadmin access is required." }, { status: 403 })
    const body = (await request.json()) as { category?: ProjectConfigurationCategory; label?: string; programGroupTypes?: unknown }
    const label = typeof body.label === "string" ? body.label.trim() : ""
    if (!body.category || !categories.has(body.category) || !label || label.length > PROJECT_METADATA_MAX_LENGTH) {
      return NextResponse.json({ error: "A valid category and label are required." }, { status: 400 })
    }
    const programGroupTypes = readProgramGroupTypes(body.programGroupTypes)
    if (body.category === "program" && !programGroupTypes) {
      return NextResponse.json({ error: "Enter at least one unique group type with a valid workflow." }, { status: 400 })
    }
    const option = await createProjectConfigurationOption(body.category, label, body.category === "program" ? programGroupTypes : null)
    return NextResponse.json({ option }, { status: 201 })
  } catch (error) {
    if (isDuplicateError(error)) return NextResponse.json({ error: "This option already exists." }, { status: 409 })
    console.error("Failed to create project configuration option", error)
    return NextResponse.json({ error: "Failed to add option." }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    if (user.id !== "tester-admin") return NextResponse.json({ error: "Superadmin access is required." }, { status: 403 })
    const body = (await request.json()) as { id?: string; label?: string; programGroupTypes?: unknown }
    const label = typeof body.label === "string" ? body.label.trim() : ""
    if (!body.id || !label || label.length > PROJECT_METADATA_MAX_LENGTH) {
      return NextResponse.json({ error: "A valid option and label are required." }, { status: 400 })
    }
    const programGroupTypes = readProgramGroupTypes(body.programGroupTypes)
    if (body.programGroupTypes !== undefined && !programGroupTypes) {
      return NextResponse.json({ error: "Enter at least one unique group type with a valid workflow." }, { status: 400 })
    }
    const option = await updateProjectConfigurationOption(body.id, label, programGroupTypes)
    if (!option) return NextResponse.json({ error: "Option not found." }, { status: 404 })
    if (option.category === "sy_term") {
      revalidateTag("projects", { expire: 0 })
      revalidatePath("/dashboard", "layout")
      revalidatePath("/coordinator", "layout")
    }
    return NextResponse.json({ option })
  } catch (error) {
    if (isDuplicateError(error)) return NextResponse.json({ error: "This option already exists." }, { status: 409 })
    console.error("Failed to update project configuration option", error)
    return NextResponse.json({ error: "Failed to update option." }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    if (user.id !== "tester-admin") return NextResponse.json({ error: "Superadmin access is required." }, { status: 403 })
    const id = new URL(request.url).searchParams.get("id")?.trim()
    if (!id) return NextResponse.json({ error: "Option id is required." }, { status: 400 })
    const deleted = await deleteProjectConfigurationOption(id)
    if (!deleted) return NextResponse.json({ error: "Option not found." }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (isForeignKeyError(error) && typeof error === "object" && error && "constraint" in error &&
        error.constraint === "projects_sy_term_id_fkey") {
      return NextResponse.json({ error: "This SY Term cannot be deleted because it is associated with existing projects." }, { status: 409 })
    }
    if (isForeignKeyError(error)) return NextResponse.json({ error: "Remove this program’s coordinator assignment in Coordinator Management, then try again." }, { status: 409 })
    console.error("Failed to delete project configuration option", error)
    return NextResponse.json({ error: "Failed to delete option." }, { status: 500 })
  }
}
