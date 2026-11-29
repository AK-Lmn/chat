// Connectors in plugins/catalog.json that are not built yet (status "soon"). A typed or spoken request for one gets a
// plain "not connected yet" answer from chat itself, so the model never pretends it can post to Slack or read Linear.

import catalog from '../../plugins/catalog.json';
import { parseGdriveCommand } from '../../src/plugin-gdrive.js';
import { parseGithubPluginCommand } from '../../src/plugin-github.js';
import { parseLinearCommand } from '../../src/plugin-linear.js';
import { parseNotionCommand } from '../../src/plugin-notion.js';
import { parseSlackCommand } from '../../src/plugin-slack.js';

// Each connector's own parser, keyed by its catalog id. A match means the person asked that connector to do something.
const PARSERS = { slack: parseSlackCommand, linear: parseLinearCommand, github: parseGithubPluginCommand, 'google-drive': parseGdriveCommand, notion: parseNotionCommand };

export const SOON_CONNECTORS = catalog.plugins.filter((p) => p.group === 'Connectors' && p.status === 'soon');

export function parseConnectorCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;
  for (const p of SOON_CONNECTORS) {
    const c = PARSERS[p.id]?.(raw);
    if (c) return { id: p.id, title: p.title, action: c.cmd };
  }
  return null;
}

export function connectorReply(c) {
  return `${c.title} is not connected to Flisk Chat yet, so nothing was sent or read. It is listed as coming soon in Plugins.`;
}
