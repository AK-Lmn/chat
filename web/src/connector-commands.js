// Connectors in plugins/catalog.json that are not built yet (status "soon"). A typed or spoken request for one gets a
// plain "not connected yet" answer from chat itself, so the model never pretends it can post to Slack or read Linear.
// Slack has a full parser (post / search); the others match their catalog voice phrase exactly.
import catalog from '../../plugins/catalog.json';
import { parseSlackCommand } from '../../src/plugin-slack.js';

const POLITE = /^(?:hey flisk[,\s]+)?(?:please\s+|can you\s+|could you\s+)?/i;
export const SOON_CONNECTORS = catalog.plugins.filter((p) => p.group === 'Connectors' && p.status === 'soon');

const norm = (s) => String(s || '').trim().replace(POLITE, '').replace(/[.!?]+$/, '').trim().toLowerCase();

export function parseConnectorCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  const slackPlugin = SOON_CONNECTORS.find((p) => p.id === 'slack');
  if (slackPlugin) {
    const c = parseSlackCommand(raw);
    if (c) return { id: 'slack', title: slackPlugin.title, action: c.cmd };
  }
  const t = norm(raw);
  for (const p of SOON_CONNECTORS) {
    if (p.id === 'slack') continue;
    if (p.voice.some((v) => t === norm(v))) return { id: p.id, title: p.title, action: 'open' };
  }
  return null;
}

export function connectorReply(c) {
  return `${c.title} is not connected to Flisk Chat yet, so nothing was sent or read. It is listed as coming soon in Plugins.`;
}
