import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseHistorySearchCommand, searchChatHistory, matchesChat, formatHistorySummary } from '../web/src/history-search.js';
import { renameChat } from '../web/src/chat-store.js';
import catalog from '../plugins/catalog.json';

describe('chat history search voice and typed commands', () => {
  test.each([
    ['find what I asked about pdfs', 'pdfs'],
    ['Find what I asked about PDFs.', 'PDFs'],
    ['please find what I asked about docker compose', 'docker compose'],
    ['can you find what I asked about pricing?', 'pricing'],
    ['show what we talked about React hooks', 'React hooks'],
    ['what did I ask about pdfs?', 'pdfs'],
    ['what did I ask you about auth?', 'auth'],
    ['search chat history for invoices', 'invoices'],
    ['search my chat history about deployment', 'deployment'],
    ['find in chat history: tailwind', 'tailwind'],
    ['search past chats for sqlite', 'sqlite'],
    ['search my chats for coffee shop', 'coffee shop'],
    ['search my chat history', ''],
  ])('"%s" parses to query "%s"', (input, query) => {
    expect(parseHistorySearchCommand(input)).toEqual({ cmd: 'historySearch', query });
  });

  test('ordinary requests are left to the chat', () => {
    const ordinary = [
      'what is the weather',
      'build me a shop',
      'search the web for pdfs',
      'find a good restaurant in Tokyo',
      'how do I search chat history in React?',
      'explain chat history search',
      'write a very long story about what I asked in a chat once upon a time when everything went on and on and on',
      '',
      null,
    ];
    for (const input of ordinary) expect(parseHistorySearchCommand(input)).toBeNull();
  });

  test('catalog lists chat.history-search as ready with phrases the parser understands', () => {
    const p = catalog.plugins.find((x) => x.id === 'chat.history-search');
    expect(p).toBeDefined();
    expect(p.status).toBe('ready');
    expect(p.group).toBe('Voice and chat');
    for (const v of p.voice) expect(parseHistorySearchCommand(v)?.cmd).toBe('historySearch');
  });
});

describe('chat history matching and ranking', () => {
  const chats = [
    {
      id: 'c1',
      at: 1000,
      title: 'Coffee shop website',
      msgs: [
        { role: 'user', content: 'Build a one-page website for my coffee shop' },
        { role: 'assistant', content: 'Here is your site.' },
        { role: 'user', content: 'Can you also help me merge pdfs for the menu?' },
      ],
      memo: '',
    },
    {
      id: 'c2',
      at: 2000,
      title: 'Merge PDFs tool',
      msgs: [
        { role: 'user', content: 'How do I shrink this document?' },
        { role: 'assistant', content: 'Use Studio to shrink or merge pdfs locally.' },
      ],
      memo: '',
    },
    {
      id: 'c3',
      at: 3000,
      title: 'Bakery landing page',
      msgs: [
        { role: 'user', content: 'Make a bakery menu page' },
        { role: 'assistant', content: 'Published.' },
      ],
      memo: 'Earlier user asked about exporting pdfs for print.',
    },
  ];

  test('finds matches across user messages, titles, assistant replies, and memo, prioritizing user questions', () => {
    const hits = searchChatHistory(chats, 'pdfs');
    expect(hits.map((h) => h.id)).toEqual(['c1', 'c2', 'c3']);
    expect(hits[0].role).toBe('user');
    expect(hits[0].snippet).toContain('merge pdfs');
    expect(hits[1].role).toBe('title');
    expect(hits[2].role).toBe('memo');
  });

  test('matches multi-word queries and returns false for non-matching chats', () => {
    expect(searchChatHistory(chats, 'bakery menu').map((h) => h.id)).toEqual(['c3']);
    expect(searchChatHistory(chats, 'kubernetes')).toEqual([]);
    expect(searchChatHistory(chats, '')).toEqual([]);
    expect(matchesChat(chats[0], 'merge pdfs')).toBe(true);
    expect(matchesChat(chats[0], 'kubernetes')).toBe(false);
    expect(matchesChat(chats[0], '')).toBe(true);
  });

  test('finds renamed chats by name, original title, and message text, and shows the new name', () => {
    const renamed = renameChat(chats, 'c1', 'Taxes 2026');
    const {query} = parseHistorySearchCommand('find what I asked about Taxes 2026');
    for (const text of [query, 'Coffee shop website', 'merge pdfs for the menu']) {
      expect(matchesChat(renamed[0], text)).toBe(true);
      const hits = searchChatHistory(renamed, text);
      expect(hits.map(({id, title}) => ({id, title}))).toEqual([{id: 'c1', title: 'Taxes 2026'}]);
      expect(formatHistorySummary(text, hits)).toContain('- **Taxes 2026**');
    }
  });

  test('formats summaries for hits and empty results', () => {
    const hits = searchChatHistory(chats, 'pdfs');
    const summary = formatHistorySummary('pdfs', hits);
    expect(summary).toContain('Found 3 matching chats for **pdfs**');
    expect(summary).toContain('**Coffee shop website** — You asked:');
    expect(formatHistorySummary('k8s', [])).toBe('No past chats in this browser matched "k8s".');
  });

  test('escapes Markdown punctuation in a custom name and its matching snippet', () => {
    const renamed = renameChat(chats, 'c1', 'Taxes *2026* [draft]');
    const hits = searchChatHistory(renamed, '2026');
    const summary = formatHistorySummary('2026', hits);
    const escaped = String.raw`Taxes \*2026\* \[draft\]`;
    expect(summary).toContain(`**${escaped}**`);
    expect(summary).toContain(`Title: ${escaped}`);
  });
});

describe('App.jsx and Plugins.jsx wiring', () => {
  test('wires chat.history-search in submit, dictate, sidebar filter, and plugin picker', () => {
    const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
    const app = src('../web/src/App.jsx');
    for (const needle of ["from './history-search.js'", 'toHistorySearch(task)', 'toHistorySearch(text)', 'matchesChat(c, filter)', 'onHistorySearch={']) expect(app).toContain(needle);
    expect(src('../web/src/Plugins.jsx')).toContain("p.id === 'chat.history-search'");
  });
});
