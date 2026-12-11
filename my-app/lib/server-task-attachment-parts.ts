import { getDb } from "@/lib/server-db"

let schemaReady: Promise<unknown> | undefined

export async function taskAttachmentParts() {
  const db = getDb()
  schemaReady ??= db.query(`
    create table if not exists public.task_attachment_upload_parts (
      user_id text not null,
      task_id uuid not null,
      upload_id uuid not null,
      part integer not null,
      contents bytea not null,
      received_at timestamptz not null default now(),
      primary key (user_id, task_id, upload_id, part)
    );
    alter table public.task_attachment_upload_parts enable row level security;
    revoke all on public.task_attachment_upload_parts from public, anon, authenticated, service_role;
    create index if not exists task_attachment_upload_parts_received_idx
      on public.task_attachment_upload_parts (received_at);
  `).catch((error) => {
    schemaReady = undefined
    throw error
  })
  await schemaReady
  return db
}
