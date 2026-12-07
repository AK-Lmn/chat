// Catalog phrases chat would otherwise hand to the model, which could pretend to have done them. Exact phrases only, so
// ordinary words ("undo that change in my code") still reach the model.
import catalog from '../../plugins/catalog.json';

// Studio views that open on their own; Studio's other tools are controls of the open editor, which takes no command for them.
const VIEWS = {'studio.merge-pdf': 'merge', 'studio.shrink-pdf': 'shrink', 'studio.watermark-pdf': 'mark', 'studio.photo-batch': 'photo'};
const EDITOR_ONLY = ['studio.rotate-flip', 'studio.adjust', 'studio.resize', 'studio.text', 'studio.undo-redo', 'studio.export'];

// The editor's view is 'editor', or 'editor/<tool>' when a plugin row opened it on one tool.
export const isEditor = (view) => String(view).split('/')[0] === 'editor';

const plain = (s) => String(s || '').toLowerCase().replace(/[.,!?]+/g, ' ').replace(/\s+/g, ' ').trim();

// {view, answer} or {answer}, or null for anything else.
export function parsePluginPhrase(text, {studio = ''} = {}) {
  const said = plain(text);
  const p = said && catalog.plugins.find((x) => x.group !== 'Connectors' && (x.voice || []).some((v) => plain(v) === said));
  if (!p) return null;
  if (p.status === 'soon') return {answer: `${p.title} is not in Flisk Chat yet, so nothing was done. It is listed as coming soon in Plugins.`};
  if (VIEWS[p.id]) return {view: VIEWS[p.id], answer: `Opened ${p.title} in the Studio panel. Add your files there: they stay in your browser.`};
  if (isEditor(studio) && EDITOR_ONLY.includes(p.id)) return {answer: `Studio does not take this from chat yet, so nothing changed. Use ${p.title} in the Studio panel.`};
  return null;
}
