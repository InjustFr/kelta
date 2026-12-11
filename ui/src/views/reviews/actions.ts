import { registerAction } from '$lib/actions';

import { openView } from '../../shell/nav';
import { listScope } from '../../shell/scope.svelte';

registerAction('reviews.open', (args) => {
  const projectId = args?.project_id as string | undefined;
  if (projectId) listScope.set(projectId);
  openView('reviews');
});
