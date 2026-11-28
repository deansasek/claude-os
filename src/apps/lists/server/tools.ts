// Claude's Lists tools, as one in-process MCP server (claudeos_lists) that turns.ts adds to each session.
// Each call is an ordinary tool call, so it goes through canUseTool (the approval card on the tablet) first.
// They use the same store, and so the same checks and limits, as the tablet's own taps (server/store.ts).
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { MAX_LIST_NAME, MAX_TEXT, cleanText, findList, type FamilyList, type ListsResult } from '../api.ts';
import { addItem, clearDone, editItem, findItem, newList, readLists, removeItem, renameList, tickItem, untickAll } from './store.ts';
import { suggestions } from './history.ts';

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });

const names = (r: ListsResult) => r.lists.map(l => l.name).join(', ');

function show(l: FamilyList): string {
  if (!l.items.length) return `${l.name} (id ${l.id}): empty.`;
  const rows = l.items.map(i => (l.kind === 'notes' ? `- ${i.text}` : `- [${i.done ? 'x' : ' '}] ${i.text}`) + ` (id ${i.id})`);
  const open = l.items.filter(i => !i.done).length;
  const head = l.kind === 'notes' ? `${l.name} (id ${l.id}): ${l.items.length} note${l.items.length === 1 ? '' : 's'}` : `${l.name} (id ${l.id}): ${open} to do, ${l.items.length - open} ticked`;
  return `${head}\n${rows.join('\n')}`;
}

/** The lists_suggest reply: the items the family often buys that are not on the list now (the tablet's "+ item" chips). read and suggest default to the lists and the history. */
export function listsSuggestReply(list: string, read: () => ListsResult = readLists, suggest: (onList: string[]) => string[] = (items) => suggestions(items)) {
  const r = read();
  if (!r.ok) return text(r.error ?? 'Couldn’t read the lists.', true);
  const l = findList(r.lists, list);
  if (!l) return text(`There’s no list called “${list}”. The lists are: ${r.lists.map(x => x.name).join(', ')}.`, true);
  // the tablet's chips are for Shopping only: another list gets Shopping's suggestions, checked against Shopping's items, and is told so
  const shop = l.id === 'shopping' ? l : findList(r.lists, 'shopping');
  if (!shop) return text('There are no suggestions.');
  const lead = shop.id === l.id ? '' : 'Suggestions are only for Shopping. ';
  const items = suggest(shop.items.map(i => i.text));
  if (!items.length) return text(`${lead}Nothing to suggest for ${shop.name} yet.`);
  return text(`${lead}Often bought, and not on ${shop.name} now: ${items.join(', ')}.`);
}

/** The lists_untick_all reply: every ticked item on the list is unticked, nothing is removed. untick defaults to the store. */
export function listsUntickAllReply(list: string, untick: (listRef: string) => ListsResult = untickAll) {
  const r = untick(list);
  if (!r.ok) return text(`${r.error ?? 'That didn’t work.'}${/no list/.test(r.error ?? '') ? ` The lists are: ${names(r)}.` : ''}`, true);
  const name = findList(r.lists, list)?.name ?? list;
  const n = (r as { unticked?: number }).unticked ?? 0;
  if (!n) return text(`Nothing is ticked on ${name}.`);
  return text(`Unticked ${n} item${n === 1 ? '' : 's'} on ${name}.`);
}

export const listsServer = createSdkMcpServer({
  name: 'claudeos_lists',
  version: '1.0.0',
  tools: [
    tool('lists_read',
      'Read the family’s shared lists on the ClaudeOS tablet (Shopping, To-do, Notes, and any the family made). Read-only. '
        + 'list: a list’s name or id, or "all" (the default) for every list. Ticked items are marked [x].',
      { list: z.string().max(40).optional() },
      async ({ list }) => {
        const r = readLists();
        if (!r.ok) return text(r.error ?? 'Couldn’t read the lists.', true);
        if (!list || /^all$/i.test(list.trim())) return text(r.lists.map(show).join('\n\n'));
        const l = findList(r.lists, list);
        return l ? text(show(l)) : text(`There’s no list called “${list}”. The lists are: ${names(r)}.`, true);
      }),
    tool('lists_add',
      `Add one item to a family list on the ClaudeOS tablet, e.g. milk to Shopping. list: its name or id (shopping, todo, notes, ...). `
        + `text: the item or note, up to ${MAX_TEXT} characters. Call once per item. An item already there isn’t added twice.`,
      { list: z.string().max(40), text: z.string().max(400) },
      async ({ list, text: t }) => {
        // an item already on the list is not added twice: say so, rather than "Done" (addItem unticks a ticked one)
        const before = readLists();
        // the same text rule as addItem (cleanText, then an exact match, ignoring case)
        const same = before.ok ? findList(before.lists, list)?.items.find(i => cleanText(i.text).toLowerCase() === cleanText(t).toLowerCase()) : undefined;
        const r = addItem(list, t);
        if (!r.ok) return text(`${r.error ?? 'That didn’t work.'}${/no list/.test(r.error ?? '') ? ` The lists are: ${names(r)}.` : ''}`, true);
        const l = findList(r.lists, list);
        // a notes list has no ticks: it says how many notes, not "to do" (show() words it the same way)
        const open = l ? l.items.filter(i => !i.done).length : 0;
        const count = l?.kind === 'notes' ? ` (${l.items.length} note${l.items.length === 1 ? '' : 's'})` : l ? ` (${open} to do)` : '';
        if (same) return text(same.done ? `“${same.text}” was ticked, so it is back on ${l?.name ?? list}.` : `“${same.text}” is already on ${l?.name ?? list}.`);
        return text(`Done. “${r.item?.text}” is on ${l?.name ?? list}${count}.`);
      }),
    tool('lists_untick_all',
      'Untick every item on a family list on the ClaudeOS tablet, e.g. to reset the packing list. list: its name or id. '
        + 'Nothing is removed: the items stay on the list, unticked.',
      { list: z.string().max(40) },
      async ({ list }) => listsUntickAllReply(list)),
    tool('lists_tick',
      'Tick an item off a family list on the ClaudeOS tablet (or put it back with done: false). list: its name or id. '
        + 'Give the item’s id (from lists_read) or its text. Notes can’t be ticked.',
      { list: z.string().max(40), id: z.string().max(40).optional(), text: z.string().max(400).optional(), done: z.boolean().optional() },
      async ({ list, id, text: t, done }) => {
        if (!id && !t) return text('Say which item: its id or its text.', true);
        // the list must exist (and say which do), and an item already in the asked state says so, rather than "Done"
        const before = readLists();
        if (!before.ok) return text(before.error ?? 'Couldn’t read the lists.', true);
        const l = findList(before.lists, list);
        if (!l) return text(`There’s no list called “${list}”. The lists are: ${before.lists.map(x => x.name).join(', ')}.`, true);
        // the item tickItem will change (findItem, the store's own match), so the pre-check and the write agree; no match or several is not "same"
        const hit = findItem(l, id ? { id } : { text: t });
        const same = hit && hit !== 'many' ? hit : undefined;
        if (same && (done !== false) === same.done) return text(done !== false ? `“${same.text}” was already ticked off.` : `“${same.text}” was not ticked, so nothing changed.`);
        const r = tickItem(list, id ? { id } : { text: t }, done !== false);
        if (!r.ok) return text(r.error ?? 'That didn’t work.', true);
        return text(`Done. “${r.item?.text}” is ${r.item?.done ? 'ticked off' : 'back on the list'}.`);
      }),
    tool('lists_remove',
      'Remove one item from a family list on the ClaudeOS tablet, for good. list: its name or id. Give the item’s id (from lists_read) '
        + 'or its text. Ticked items can be removed too. Use lists_tick to just tick it off.',
      { list: z.string().max(40), id: z.string().max(40).optional(), text: z.string().max(400).optional() },
      async ({ list, id, text: t }) => {
        if (!id && !t) return text('Say which item: its id or its text.', true);
        const r = readLists();
        if (!r.ok) return text(r.error ?? 'Couldn’t read the lists.', true);
        const l = findList(r.lists, list);
        if (!l) return text(`There’s no list called “${list}”. The lists are: ${names(r)}.`, true);
        const hit = findItem(l, id ? { id } : { text: t });
        if (hit === 'many') return text('More than one item matches. Give its id from lists_read.', true);
        if (!hit) return text(`That item isn’t on ${l.name}.`, true);
        const out = removeItem(l.id, hit.id);
        if (!out.ok) return text(out.error ?? 'That didn’t work.', true);
        return text(`Removed “${hit.text}” from ${l.name}.`);
      }),
    tool('lists_edit',
      'Change the words of one item on a family list on the ClaudeOS tablet, e.g. “milk” to “oat milk”. The item keeps its place and whether it is ticked. '
        + 'list: its name or id. Give the item’s id (from lists_read) or its current text. to: the new words.',
      { list: z.string().max(40), id: z.string().max(40).optional(), text: z.string().max(400).optional(), to: z.string().max(400) },
      async ({ list, id, text: t, to }) => {
        if (!id && !t) return text('Say which item: its id or its text.', true);
        const r = readLists();
        if (!r.ok) return text(r.error ?? 'Couldn’t read the lists.', true);
        const l = findList(r.lists, list);
        if (!l) return text(`There’s no list called “${list}”. The lists are: ${names(r)}.`, true);
        const hit = findItem(l, id ? { id } : { text: t });
        if (hit === 'many') return text('More than one item matches. Give its id from lists_read.', true);
        if (!hit) return text(`That item isn’t on ${l.name}.`, true);
        const out = editItem(l.id, hit.id, to);
        if (!out.ok) return text(out.error ?? 'That didn’t work.', true);
        return text(`Changed “${hit.text}” to “${out.item?.text ?? to}” on ${l.name}.`);
      }),
    tool('lists_new',
      `Make a new family list on the ClaudeOS tablet, e.g. Garden jobs. name: its name, up to ${MAX_LIST_NAME} characters. It starts empty.`,
      { name: z.string().max(40) },
      async ({ name }) => {
        const r = newList(name);
        if (!r.ok) return text(r.error ?? 'That didn’t work.', true);
        return text(`Made the list “${name.trim()}”. It is empty.`);
      }),
    tool('lists_suggest',
      'Suggest the items the family often buys that are not on a family list now, e.g. for Shopping. list: its name or id. '
        + 'Read-only: nothing is added. Use it when the user asks what they are forgetting to buy.',
      { list: z.string().max(40) },
      async ({ list }) => listsSuggestReply(list)),
    tool('lists_rename',
      `Rename a family list on the ClaudeOS tablet. list: its current name or id. name: the new name, up to ${MAX_LIST_NAME} characters. The items stay on it.`,
      { list: z.string().max(40), name: z.string().max(40) },
      async ({ list, name }) => {
        const r = readLists();
        if (!r.ok) return text(r.error ?? 'Couldn’t read the lists.', true);
        const l = findList(r.lists, list);
        if (!l) return text(`There’s no list called “${list}”. The lists are: ${names(r)}.`, true);
        const out = renameList(l.id, name);
        if (!out.ok) return text(out.error ?? 'That didn’t work.', true);
        return text(`Renamed “${l.name}” to “${name.trim()}”.`);
      }),
    tool('lists_clear_done',
      'Clear the ticked-off items from a family list on the ClaudeOS tablet, for good. list: its name or id. The unticked items stay. '
        + 'Use it when the user says to clear or tidy a list after shopping.',
      { list: z.string().max(40) },
      async ({ list }) => {
        const r = clearDone(list);
        if (!r.ok) return text(`${r.error ?? 'That didn’t work.'}${/no list/.test(r.error ?? '') ? ` The lists are: ${names(r)}.` : ''}`, true);
        const l = findList(r.lists, list);
        // the number actually cleared (clearDone's removed): nothing ticked means nothing was cleared
        const removed = (r as { removed?: number }).removed ?? 0;
        const left = l ? ` ${l.items.length} left.` : '';
        if (!removed) return text(`Nothing on ${l?.name ?? list} was ticked, so nothing was cleared.${left}`);
        return text(`Cleared ${removed} ticked item${removed === 1 ? '' : 's'} from ${l?.name ?? list}.${left}`);
      }),
  ],
});
