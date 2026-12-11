import type { LocalTag, LocalTags } from '$lib/gen';
import * as ipc from '$lib/ipc/commands';

export type TagKind = 'tickets' | 'prs';

export class TagsStore {
  value = $state<LocalTags>({ tags: [], tickets: {}, prs: {} });
  onSaveError: (err: unknown) => void = () => {};

  async load(): Promise<void> {
    this.value = await ipc.tagsGet({});
  }

  of(kind: TagKind, key: string): LocalTag[] {
    const names = this.value[kind][key] ?? [];
    return this.value.tags.filter((t) => names.includes(t.name));
  }

  has(kind: TagKind, key: string, name: string): boolean {
    return this.value[kind][key]?.includes(name) ?? false;
  }

  live(name: string | null): string | null {
    return name !== null && this.value.tags.some((t) => t.name === name) ? name : null;
  }

  counts(kind: TagKind, keys: readonly string[]): { tag: LocalTag; n: number }[] {
    const on = this.value[kind];
    return this.value.tags.map((tag) => ({ tag, n: keys.filter((k) => on[k]?.includes(tag.name)).length }));
  }

  uses(name: string): number {
    return [...Object.values(this.value.tickets), ...Object.values(this.value.prs)].filter((v) =>
      v.includes(name),
    ).length;
  }

  toggle(kind: TagKind, key: string, name: string): Promise<void> {
    return this.#save((v) => {
      const cur = v[kind][key] ?? [];
      const next = cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name];
      return { ...v, [kind]: { ...v[kind], [key]: next } };
    });
  }

  put(oldName: string | null, tag: LocalTag): Promise<void> {
    return this.#save((v) => {
      const at = oldName === null ? -1 : v.tags.findIndex((t) => t.name === oldName);
      if (oldName !== null && at < 0) return v;
      const old = v.tags[at];
      const tags = at < 0 ? [...v.tags, tag] : v.tags.map((t, i) => (i === at ? tag : t));
      const rename = (m: Record<string, string[]>): Record<string, string[]> =>
        old && old.name !== tag.name
          ? Object.fromEntries(
              Object.entries(m).map(([k, x]) => [k, x.map((n) => (n === old.name ? tag.name : n))]),
            )
          : m;
      return { tags, tickets: rename(v.tickets), prs: rename(v.prs) };
    });
  }

  remove(name: string): Promise<void> {
    return this.#save((v) => ({ ...v, tags: v.tags.filter((t) => t.name !== name) }));
  }

  #queue: Promise<void> = Promise.resolve();

  #save(change: (v: LocalTags) => LocalTags): Promise<void> {
    return (this.#queue = this.#queue.then(() => this.#run(change)));
  }

  async #run(change: (v: LocalTags) => LocalTags): Promise<void> {
    const prev = this.value;
    try {
      const next = change(await ipc.tagsGet({}));
      this.value = next;
      this.value = await ipc.tagsSet({ tags: $state.snapshot(next) });
    } catch (err) {
      this.value = prev;
      this.onSaveError(err);
    }
  }
}
