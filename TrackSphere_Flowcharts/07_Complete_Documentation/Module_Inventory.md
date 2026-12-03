# Module Inventory

## Super Admin

- Microsoft and tester entry, dashboard and scoped project inspection; registered-user lookup and stored role change; faculty verification, revocation and restoration; coordinator assignment; project settings and landing banner; personal account and logout.

## Coordinator

- Program-scoped dashboard and group search; student verification; group creation and participant assignment; members and assigned adviser; Capstone phase and bulk actions; project archiving and restoration; Board, Roadmap, Milestones and Weekly Journal monitoring; task evidence inspection; completed project review and publication; personal notifications and logout.

## Adviser

- Faculty verification and eligible resubmission; assigned project dashboard; Board and Backlog; Members and Adviser; task details, comments, files, links, review and completion or revision; Roadmap and Milestones; Weekly Journal review and feedback; eligible survey reporting; personal notifications, profile and logout.

## Student

- Microsoft and student profile verification; project picker and group workspace; Board, Backlog and subtasks; Members and Adviser; task status, artifacts and comments; Roadmap, Milestones, Archive and Weekly Journal; survey creation and results; final materials, project repository and searching; personal notifications, profile and logout.

## External respondent

- Shared survey access only where survey access permits it; respondent information, question branching, validation, file submission and confirmation.

## Scope notes

- No standalone announcement or general activity-log module was found. Dashboard activity and task events are implemented. Microsoft account synchronization, stored role updates and faculty access revocation are implemented. A separate create, deactivate or archive console for all user accounts was not found.

## Identity and permission

- backend/auth/access-control.ts, microsoft.ts and session.ts; my-app/app/api/auth; my-app/lib/server-auth.ts, server-admin-viewer.ts, server-project-access.ts and server-coordinator-assignments.ts. The serving page and route checks determine access. Sidebar visibility is only one part of this determination.

## Project and task operation

- my-app/components/app-sidebar.tsx; my-app/app/coordinator; my-app/app/(dashboard)/dashboard; my-app/app/api/projects and backlog-items; backend/repositories. Historical workflow settings code exists; the current create-group UI does not expose the preset selector.

## Academic and survey records

- my-app/lib/server-capstone-phases.ts, capstone-calendar.ts, server-weekly-journal-repository.ts, server-task-chapter-repository.ts, server-final-materials.ts, server-task-survey.ts and server-research-progress.ts; members, final-materials, survey, notifications and journal route handlers.

## Schema verification scope

- Schema evidence combines backend/sql, runtime initialization, and a read-only table and privilege inventory of the connected capstone_db Supabase project. Figure behavior reflects the local workspace at commit 265070d with existing working-tree edits.

## Live database permission finding

- The public schema has 32 tables. The anonymous database role has SELECT and UPDATE grants on 13 tables with row-level security disabled, including weekly journals, activity events, notifications and program coordinator assignments. Application guards documented in the charts apply to application routes. Access through the data API was not tested.

## Coordinator view caveat

- Coordinator navigation filters faculty workspace links and uses its own Board route. A separate Coordinator Backlog module is not documented; shared route and resource permission are evaluated independently. The coordinator journal view does not grant adviser feedback permission.
