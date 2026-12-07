// POST /api/ui-fix (docs/adr/0004): one model call that mends the statements of an interface the page could not draw.
// The program and the errors are model and renderer text, so both go in as fenced data.
import { replyRule } from './lang.js';
import { PROMPTS } from './openui-prompt.generated.js';
import { connectorSection, uiTier } from './openui-prompt.js';
import { CONNECTOR_TOOLS } from './ui-tools.generated.js';
import { MAX_PROGRAM, splitUi } from './openui-text.js';
import { SAFETY, fence } from './safety.js';

export const MAX_FIX_ERRORS = 10;

const FIELDS = { code: 60, message: 400, statementId: 80, component: 80, hint: 400 };

export const cleanErrors = (errors) => (Array.isArray(errors) ? errors : [])
  .map((e) => Object.fromEntries(Object.entries(FIELDS).filter(([k]) => typeof e?.[k] === 'string' && e[k]).map(([k, max]) => [k, e[k].slice(0, max)])))
  .filter((e) => e.code || e.message)
  .slice(0, MAX_FIX_ERRORS);

export function fixMessages({ program, errors, lang = '' }) {
  const rule = replyRule(lang);
  // The tools the program already names, so a correction does not take them for unknown ones.
  const connectors = connectorSection(Object.keys(CONNECTOR_TOOLS).filter((n) => String(program).includes(n)));
  const system = `You repair an interface written in openui-lang. You get the program and the errors found while drawing it.
Reply with ONLY the statements that are changed or new, in one fenced openui-lang block. No JSON, no explanation. Do not send statements that stay the same.
${SAFETY}${rule ? `\n${rule}` : ''}

${PROMPTS[uiTier({ current: program })] || ''}${connectors ? `\n\n${connectors}` : ''}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Program:\n${fence(program, 'program')}\n\nErrors:\n${fence(JSON.stringify(errors), 'errors')}` },
  ];
}

// The statements in a model reply, or '' when it sent none: a fenced block (alone, after JSON or inside "say"), or bare lines.
export function cleanPatch(reply) {
  let text = String(reply ?? '').trim();
  if (text.startsWith('{')) {
    try {
      const say = JSON.parse(text).say;
      if (typeof say === 'string') text = say.trim();
    } catch { /* a block after the JSON is found below */ }
  }
  const blocks = splitUi(text).filter((p) => p.type === 'ui');
  let code = blocks.map((p) => p.code).join('\n');
  if (!blocks.length) {
    const lines = text.replace(/^```[\w-]*[ \t]*$/gm, '').split('\n');
    const first = lines.findIndex((l) => /^\s*\$?[A-Za-z_]\w*\s*=\s*\S/.test(l));
    code = first < 0 ? '' : lines.slice(first).join('\n');
  }
  code = code.trim();
  return code.length > MAX_PROGRAM || !/^\s*\$?[A-Za-z_]\w*\s*=/m.test(code) ? '' : code;
}
