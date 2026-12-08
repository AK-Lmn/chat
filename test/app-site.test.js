// Apps drawn from the service-definitions registry for visitors with no server.
import { describe, expect, test } from 'bun:test';
import { appShape, blueprint, cleanData, matchBlueprint } from '../src/app-site.js';
import { BLUEPRINTS } from '../src/blueprints.generated.js';
import { readSiteSpec, runTask, withSiteSpec } from '../src/loop.js';
import { taskPrompt } from '../src/prompt.js';
import { cleanSite, renderSite, str } from '../src/sites.js';

const ASKS = {
  clinic: 'Build a CRM for my dentist clinic with patients and appointments',
  'salon-booking': 'Make a booking system for a barber shop where clients pick a service and a time',
  invoice: 'Make an invoice generator I can print',
  helpdesk: 'Build a helpdesk for my school',
  inventory: 'Build an inventory tracker for a bike repair shop',
  'kanban-board': 'Build a project kanban board for a small team, I can add and move tasks',
  'habit-tracker': 'Build a habit tracker app where I can add habits and tick them off each day',
};

describe('matching', () => {
  test.each(Object.entries(ASKS))('%s', (id, ask) => expect(matchBlueprint(ask)?.id).toBe(id));
  test('a page about the subject, or another subject, is not the app', () => {
    for (const ask of ['a landing page for my invoice generator', 'a blog about good habits', 'A landing page for a dog walking service', 'Build a CRM website: Spider-Man vs Batman', 'A portfolio page for a wedding photographer']) expect(matchBlueprint(ask)).toBe(null);
  });
});

describe('every blueprint', () => {
  test.each(BLUEPRINTS.map((b) => [b.id, b]))('%s draws a page with its parts, services and a valid script', (id, bp) => {
    const html = renderSite(cleanSite({ layout: 'app', blueprint: id, title: 'T' }));
    for (const part of bp.parts) expect(html).toContain(`data-tab="${part.id}"`);
    expect(html).toContain('data-tab="_defs"');
    expect(html).toContain(bp.theme.paper);
    expect(bp.services.length).toBeGreaterThan(0);
    const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
    expect(() => new Function(script)).not.toThrow();
    expect(appShape(bp)).toContain(`"blueprint": "${id}"`);
  });
  test('no two look the same', () => expect(new Set(BLUEPRINTS.map((b) => `${b.theme.paper}${b.theme.accent}`)).size).toBe(BLUEPRINTS.length));
});

test('rows are held to the blueprint fields, and a missing list keeps the samples', () => {
  const bp = blueprint('clinic');
  const data = cleanData(bp, { appointments: [{ patient: 'Ann', date: 'tomorrow', time: '9', status: 'arrived', extra: 1 }, { reason: 'no name' }] }, str);
  expect(data.appointments).toEqual([{ patient: 'Ann', reason: '', date: '', time: '', status: 'Arrived' }]);
  expect(data.patients).toEqual(bp.parts[1].rows);
});

test('model words cannot leave the data block', () => {
  const html = renderSite(cleanSite({ layout: 'app', blueprint: 'kanban-board', title: '</title><img src=x>', data: { tasks: [{ title: '</script><script>alert(1)</script>' }] } }));
  expect(html).not.toContain('<img src=x>');
  expect(html).not.toContain('<script>alert(1)');
});

const ask = async (task, replies, computer = { offline: true }, history) => {
  const published = [];
  const r = await runTask({ task, history, computer, model: async () => ({ text: replies.shift() }), publish: async (h) => (published.push(h), { url: 'u' }), photo: async () => '' });
  return { r, published };
};

test('whatever layout the model picks, a blueprint ask publishes the app on the first step', async () => {
  for (const computer of [{ offline: true }, { noServer: true }]) {
    const { r, published } = await ask(ASKS.clinic, ['{"site": {"layout": "crm", "title": "Smile", "teams": [{"name": "A", "deals": [{"name": "d"}]}]}}', '{"say": "ok"}'], computer);
    expect(published).toHaveLength(1);
    expect(published[0]).toContain('data-tab="patients"');
    expect(r.steps[0].error).toBeUndefined();
  }
});

test('the prompt asks for the app, not a system or a CRM', () => {
  const prompt = taskPrompt({ task: ASKS.clinic, app: blueprint('clinic'), offline: true });
  expect(prompt).toContain('"blueprint": "clinic"');
  expect(prompt).not.toContain('This task is a CRM');
  expect(prompt).not.toContain('must be the "system" action');
});

test('with a cloud computer the blueprint is not used', async () => {
  const { published, r } = await ask(ASKS['kanban-board'], ['{"site": {"layout": "app", "title": "x"}}', '{"say": "ok"}'], {});
  expect(published).toEqual([]);
  expect(r.steps[0].error).toContain('no app blueprint');
});

test('the page keeps its spec for a later change', () => {
  const spec = cleanSite({ layout: 'app', blueprint: 'inventory', title: 'Bikes' });
  expect(readSiteSpec(withSiteSpec(renderSite(spec), spec))).toEqual(spec);
});

test('a part of an app never shares its tab with the service.json tab', () => {
  for (const bp of BLUEPRINTS) {
    const ids = [...renderSite(cleanSite({ layout: 'app', blueprint: bp.id, title: 'T' })).matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  }
});
