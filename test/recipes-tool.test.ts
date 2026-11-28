// Claude's recipes_search tool searches the Recipes app's TheMealDB search (src/apps/recipes/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { recipesSearchReply } from '../src/apps/recipes/server/tools.ts';

const recipe = (name: string, tag: string, items: string[]) => ({
  name, serves: '', time: '', steps: [], tag,
  ingredients: items.map(item => ({ amount: '', item })),
}) as never;
const found = (recipes: unknown[]) => async () => ({ status: 'ok', recipes }) as never;

test('each recipe comes as its name, its tag and its main ingredients, up to the count asked', async () => {
  const r = await recipesSearchReply({ q: 'lasagne', count: 2 }, found([
    recipe('Lasagne', 'Italian · Pasta', ['Beef', 'Pasta', 'Cheese']),
    recipe('Vegetable lasagne', 'Italian · Vegetarian', ['Courgette']),
    recipe('Third', 'Other', ['Rice']),
  ]));
  assert.equal(r.content[0].text, 'Lasagne (Italian · Pasta): Beef, Pasta, Cheese\nVegetable lasagne (Italian · Vegetarian): Courgette\nAnd 1 more recipe matches “lasagne”.');
});

test('no match says so; a failed search says it could not be read', async () => {
  const none = await recipesSearchReply({ q: 'zzz' }, found([]));
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /No recipes match “zzz”/);
  const failed = await recipesSearchReply({ q: 'soup' }, async () => ({ status: 'error', recipes: [], error: 'down' }) as never);
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /couldn’t be read/);
});

test('the tool is wired into each session, and its approval card has plain words', () => {
  const turns = readFileSync(new URL('../src/apps/claude/server/turns.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  assert.ok(turns.includes('claudeos_recipes: recipesServer'));
  assert.ok(cards.includes("'mcp__claudeos_recipes__recipes_search': { now: 'Search recipes', past: 'Searched recipes', doing: 'Searching recipes' },"));
});

test('more matches than the count: the reply says how many more match the search', async () => {
  const seven = Array.from({ length: 7 }, (_, i) => recipe(`Dish ${i + 1}`, '', ['Rice']));
  const r = await recipesSearchReply({ q: 'rice' }, found(seven));
  const lines = r.content[0].text.split('\n');
  assert.equal(lines.length, 6);
  assert.equal(lines[5], 'And 2 more recipes match “rice”.');
  const six = await recipesSearchReply({ q: 'rice' }, found([...seven.slice(0, 5), recipe('Dish 6', '', ['Rice'])]));
  assert.equal(six.content[0].text.split('\n').pop(), 'And 1 more recipe matches “rice”.');
});

test('no line when the count covers every match, and none for a random-ideas search with no q', async () => {
  const five = Array.from({ length: 5 }, (_, i) => recipe(`Dish ${i + 1}`, '', ['Rice']));
  const exact = await recipesSearchReply({ q: 'rice' }, found(five));
  assert.ok(!exact.content[0].text.includes('more'));
  const seven = Array.from({ length: 7 }, (_, i) => recipe(`Dish ${i + 1}`, '', ['Rice']));
  const random = await recipesSearchReply({}, found(seven));
  assert.equal(random.content[0].text.split('\n').length, 5);
  assert.ok(!random.content[0].text.includes('match'));
});

test('ingredients past the sixth are counted, not dropped without a word', async () => {
  const eight = await recipesSearchReply({ q: 'stew' }, found([recipe('Stew', 'Other', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])]));
  assert.equal(eight.content[0].text, 'Stew (Other): A, B, C, D, E, F, and 2 more');
  const six = await recipesSearchReply({ q: 'stew' }, found([recipe('Stew', 'Other', ['A', 'B', 'C', 'D', 'E', 'F'])]));
  assert.equal(six.content[0].text, 'Stew (Other): A, B, C, D, E, F');
  const none = await recipesSearchReply({ q: 'stew' }, found([recipe('Stew', 'Other', [])]));
  assert.equal(none.content[0].text, 'Stew (Other): no ingredients listed');
});
