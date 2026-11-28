// Claude's News tools, as one in-process MCP server (claudeos_news) that turns.ts adds to each session.
// Read-only: the headlines from the feeds the family has switched on (newsFeed, the same read the News app uses),
// and which News topics are on or off (topicsView, the same list as Settings).
// Each call is an ordinary tool call, so it goes through canUseTool (the approval card on the tablet) first.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { newsFeed } from './news.ts';
import { setTopic, topicsView } from './topics.ts';

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });

/** The news_headlines reply: up to count stories, newest first, each as "source: title". read defaults to newsFeed. */
export async function newsHeadlines({ count }: { count?: number }, read: typeof newsFeed = newsFeed) {
  let r;
  try { r = await read(); } catch { return text('The news couldn’t be read just now. Try again in a little while.', true); }
  // every feed failed and nothing is saved: say the feeds did not answer, not that the topics are off
  if (r.status === 'error' && !(r.items ?? []).length) return text('The news feeds did not answer. Check that the computer running ClaudeOS is connected to the internet.', true);
  const items = r.items ?? [];
  if (!items.length) return text('No headlines are in the news right now. The news topics may all be switched off in Settings.', true);
  const n = Math.min(count ?? 5, items.length);
  // a feed that failed is named, so the reply says the stories may be incomplete (as the News screen does)
  const failed = (r.sources ?? []).filter(s => s.status === 'error').map(s => `${s.name} did not load${s.stale ? ' (showing its stories from before)' : ''}`);
  const note = failed.length ? `\n(${failed.join('; ')}.)` : '';
  // the stories past the count are counted, so Claude can say how many more there are (the failed-feed note stays last)
  const more = items.length - n;
  const moreSay = more ? `\nAnd ${more} more ${more === 1 ? 'headline' : 'headlines'}.` : '';
  return text(items.slice(0, n).map(i => `${i.source}: ${i.title}`).join('\n') + moreSay + note);
}

/** The news_topics reply: each News topic and whether it is on, so Claude can say which are switched off. read defaults to topicsView. */
export function newsTopicsReply(read: () => { topics: { name: string; on: boolean }[] } = () => topicsView()) {
  let r;
  try { r = read(); } catch { return text('The news topics couldn’t be read just now. Try again in a little while.', true); }
  if (!r.topics.length) return text('There are no News topics.', true);
  return text(r.topics.map(t => `${t.name}: ${t.on ? 'on' : 'off'}`).join('\n'));
}

/** The news_set_topic reply: one topic switched on or off, by its name or id (the same save as Settings). view and set default to the topics and the save. */
export function newsSetTopicReply(
  { topic, on }: { topic: string; on: boolean },
  view: () => { topics: { id: string; name: string; on: boolean }[] } = () => topicsView(),
  set: (body: unknown) => { ok: boolean; error?: string } = (b) => setTopic(b),
) {
  let v: ReturnType<typeof view>;
  try { v = view(); } catch { return text('The News topics couldn’t be read just now. Try again in a little while.', true); }
  const want = topic.trim().toLowerCase();
  const hit = v.topics.find(t => t.id.toLowerCase() === want || t.name.trim().toLowerCase() === want);
  if (!hit) return text(`There’s no News topic called “${topic}”. The topics are: ${v.topics.map(t => t.name).join(', ')}.`, true);
  const r = set({ id: hit.id, on });
  if (!r.ok) return text(r.error === 'save_failed' ? 'The News topics couldn’t be saved just now. Try again in a little while.' : 'That didn’t work.', true);
  return text(`${hit.name} is ${on ? 'on' : 'off'}.`);
}

export const newsServer = createSdkMcpServer({
  name: 'claudeos_news',
  version: '1.0.0',
  tools: [
    tool('news_headlines',
      'Read the top headlines from the News app on the ClaudeOS tablet: the stories from the feeds the family has switched on, newest first, '
        + 'each with its source. Read-only. count: how many, 1 to 10 (the default is 5).',
      { count: z.number().int().min(1).max(10).optional() },
      (args) => newsHeadlines(args)),
    tool('news_set_topic',
      'Switch one News topic on or off on the ClaudeOS tablet (a news source the family reads), e.g. BBC technology. '
        + 'topic: its name or id, as news_topics gives it. on: true to switch it on, false to switch it off. Use it when the user asks to turn a news topic on or off.',
      { topic: z.string().min(1).max(80), on: z.boolean() },
      async ({ topic, on }) => newsSetTopicReply({ topic, on })),
    tool('news_topics',
      'List the News topics on the ClaudeOS tablet (the news sources the family can switch on or off in Settings), each with whether it is on. '
        + 'Read-only. Use it when there are no headlines, to say which topics are switched off.',
      {},
      async () => newsTopicsReply()),
  ],
});
