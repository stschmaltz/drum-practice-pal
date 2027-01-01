import { opArgs, type FakeResult, type QueryCall as FakeCall } from './fakeSupabase';

interface List {
  id: string;
  name: string;
  songIds: string[];
}

/**
 * The song_lists and song_list_items tables in memory, answering as PostgREST
 * does for what listsApi.ts sends. `answer` gives null for any other table.
 * `failNext(method, error)` refuses the next write of a kind before it is
 * carried out; `loseNext` carries it out and drops the answer; `holdNext`
 * gives the function that lets it through.
 */
export function listTable(initial: readonly List[] = []) {
  let lists = initial.map((list) => ({ ...list, songIds: [...list.songIds] }));
  const sent: { table: string; method: string; payload: unknown }[] = [];
  const fails = new Map<string, FakeResult['error']>();
  const loses = new Set<string>();
  const holds = new Map<string, Promise<void>>();
  let readsFail = false;

  const filter = (call: FakeCall, method: string, column: string) =>
    call.ops.find((op) => op.method === method && op.args[0] === column)?.args[1];

  function carryOut(call: FakeCall, method: string): FakeResult {
    if (call.table === 'song_lists') {
      const id = filter(call, 'eq', 'id') as string | undefined;
      const taken = (name: string, own?: string) =>
        lists.some((l) => l.id !== own && l.name.toLowerCase() === name.toLowerCase());
      if (method === 'insert') {
        const row = opArgs(call, 'insert')![0] as { id: string; name: string };
        if (lists.some((l) => l.id === row.id) || taken(row.name)) {
          return { data: null, error: { message: 'duplicate key', code: '23505' } };
        }
        lists.push({ id: row.id, name: row.name, songIds: [] });
        return { data: null, error: null };
      }
      if (method === 'update') {
        const { name } = opArgs(call, 'update')![0] as { name: string };
        if (taken(name, id)) return { data: null, error: { message: 'dup', code: '23505' } };
        const list = lists.find((l) => l.id === id);
        if (list) list.name = name;
        return { data: list ? { id: list.id } : null, error: null };
      }
      if (method === 'delete') {
        lists = lists.filter((l) => l.id !== id);
        return { data: null, error: null };
      }
      const rows = lists.map(({ id: listId, name }) => ({ id: listId, name }));
      if (id) return { data: rows.find((row) => row.id === id) ?? null, error: null };
      return { data: rows, error: null };
    }
    if (method === 'upsert') {
      const rows = opArgs(call, 'upsert')![0] as { list_id: string; song_id: string }[];
      if (rows.some((row) => !lists.some((l) => l.id === row.list_id))) {
        return { data: null, error: { message: 'foreign key', code: '23503' } };
      }
      for (const { list_id, song_id } of rows) {
        const list = lists.find((l) => l.id === list_id)!;
        if (!list.songIds.includes(song_id)) list.songIds.push(song_id);
      }
      return { data: null, error: null };
    }
    if (method === 'delete') {
      const listId = filter(call, 'eq', 'list_id');
      const songId = filter(call, 'eq', 'song_id');
      const songIds = (filter(call, 'in', 'song_id') as string[] | undefined) ?? [songId];
      const listIds = (filter(call, 'in', 'list_id') as string[] | undefined) ?? [listId];
      for (const list of lists.filter((l) => listIds.includes(l.id))) {
        list.songIds = list.songIds.filter((id) => !songIds.includes(id));
      }
      return { data: null, error: null };
    }
    return {
      data: lists.flatMap((l) => l.songIds.map((song_id) => ({ list_id: l.id, song_id }))),
      error: null,
    };
  }

  async function answer(call: FakeCall): Promise<FakeResult> {
    const method =
      ['insert', 'update', 'upsert', 'delete'].find((name) => opArgs(call, name)) ?? 'select';
    if (method !== 'select') {
      sent.push({ table: call.table, method, payload: opArgs(call, method)![0] });
      const held = holds.get(method);
      holds.delete(method);
      await held;
    }
    // Lists of rows, not the one row a write looks up.
    if (method === 'select' && readsFail && !filter(call, 'eq', 'id')) {
      return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
    }
    const failure = fails.get(method);
    if (failure) {
      fails.delete(method);
      return { data: null, error: failure };
    }
    const result = carryOut(call, method);
    if (!loses.delete(method)) return result;
    return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
  }

  return {
    handles: (call: FakeCall) => call.table === 'song_lists' || call.table === 'song_list_items',
    answer,
    sent,
    lists: () => lists,
    /** What another device made of them. */
    setLists: (next: readonly List[]) => {
      lists = next.map((list) => ({ ...list, songIds: [...list.songIds] }));
    },
    /** Every read of the lists drops, until turned off. */
    failReads: (on: boolean) => {
      readsFail = on;
    },
    failNext: (method: string, error: FakeResult['error']) => fails.set(method, error),
    loseNext: (method: string) => loses.add(method),
    holdNext: (method: string) => {
      let release!: () => void;
      holds.set(method, new Promise<void>((resolve) => (release = resolve)));
      return release;
    },
  };
}
