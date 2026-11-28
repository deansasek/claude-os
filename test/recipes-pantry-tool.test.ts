// Claude's recipes_pantry tool finds recipes from the ingredients the user has, each with what it is missing (src/apps/recipes/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { recipesPantryReply } from '../src/apps/recipes/server/tools.ts';

const recipe = (name: string, missing: string[]) => ({ id: name, name, serves: '', time: '', tag: '', steps: [], ingredients: [], matched: 2, missing }) as never;
const found = (list: unknown[]) => async () => ({ status: 'ok', recipes: list }) as never;

test('each recipe says what it is missing, the fewest first, or that the user has everything', async () => {
  const r = await recipesPantryReply({ have: 'chicken, rice' }, found([recipe('Chicken soup', ['carrot']), recipe('Chicken rice', [])]));
  assert.equal(r.content[0].text, 'Chicken soup: missing carrot\nChicken rice: you have everything');
});

test('no recipes, a failed search, and a pantry that is refused each say so plainly', async () => {
  const none = await recipesPantryReply({ have: 'zzz' }, found([]));
  assert.equal(none.isError, true);
  const failed = await recipesPantryReply({ have: 'rice' }, async () => ({ status: 'error', recipes: [], error: 'Pick at most 8 ingredients.' }) as never);
  assert.equal(failed.isError, true);
  assert.equal(failed.content[0].text, 'Pick at most 8 ingredients.');
});

test('the tool is wired in and its approval card has plain words', () => {
  const tools = readFileSync(new URL('../src/apps/recipes/server/tools.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  assert.ok(tools.includes("tool('recipes_pantry',"));
  assert.ok(cards.includes("'mcp__claudeos_recipes__recipes_pantry': { now: 'Look for recipes with what you have', past: 'Looked for recipes with what you have', doing: 'Looking for recipes with what you have' },"));
});

test('a name TheMealDB does not know is said, not dropped', async () => {
  const none = await recipesPantryReply({ have: 'chicken thighs' }, async () => ({ status: 'ok', recipes: [], unmatched: ['chicken thighs'] }) as never);
  assert.equal(none.isError, true);
  assert.equal(none.content[0].text, 'No recipe in TheMealDB uses “chicken thighs”.');
  const some = await recipesPantryReply({ have: 'chicken, rice' }, async () => ({ status: 'ok', recipes: [recipe('Rice pudding', ['milk'])], unmatched: ['chicken'] }) as never);
  assert.equal(some.content[0].text, 'Rice pudding: missing milk\n(No recipe in TheMealDB uses “chicken”.)');
});

test('more than five matching recipes: five are listed and the reply counts the rest', async () => {
  const seven = Array.from({ length: 7 }, (_, i) => recipe(`Dish ${i + 1}`, []));
  const r = await recipesPantryReply({ have: 'rice' }, found(seven));
  const lines = r.content[0].text.split('\n');
  assert.equal(lines.length, 6);
  assert.equal(lines[5], 'And 2 more recipes use these ingredients.');
  const six = await recipesPantryReply({ have: 'rice' }, found([...seven.slice(0, 5), recipe('Dish 6', [])]));
  assert.equal(six.content[0].text.split('\n').pop(), 'And 1 more recipe uses these ingredients.');
});

test('exactly five matching recipes: no "more" line', async () => {
  const five = Array.from({ length: 5 }, (_, i) => recipe(`Dish ${i + 1}`, []));
  const r = await recipesPantryReply({ have: 'rice' }, found(five));
  assert.equal(r.content[0].text.split('\n').length, 5);
  assert.ok(!r.content[0].text.includes('more'));
});
