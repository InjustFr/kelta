import { t } from '$lib/i18n/index.svelte';
import type { ProjectId, SessionInfo } from '$lib/gen';
import { sessionSpawnTemplate } from '$lib/ipc/commands';
import { layout, sessions, toasts } from '$lib/stores';

export async function spawnTemplate(projectId: ProjectId, templateId: string): Promise<SessionInfo | null> {
  try {
    const created = await sessionSpawnTemplate({
      project_id: projectId,
      template_id: templateId,
      ctx: {
        repo_id: null,
        cwd: null,
        session_id: null,
        work_item_id: null,
        ticket: null,
        review: null,
        extra: {},
      },
      placement: 'new_tab',
    });
    for (const s of created) sessions.upsert(s);
    await layout.load(projectId).catch(() => null);
    return created[0] ?? null;
  } catch (err) {
    toasts.error(err, t('Starting the session failed'));
    return null;
  }
}
