import { plugins, projects } from '$lib/stores';

$effect.root(() => {
  $effect(() => {
    const p = plugins.plugins;
    if (projects.loaded && p.fetchedAt === null && !p.loading && !p.error) void plugins.load();
  });
});
