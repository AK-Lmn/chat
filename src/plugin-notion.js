// Notion integration plugin: parses page search, save, and creation requests.
const QUESTION = /^(?:what|why|how|who|when|where|explain)\b/i;
const NON_INTENT = /\b(?:write|script|program|application|website|clone|tutorial|library|package)\b/i;

export function parseNotionCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;

  let stripped = raw;
  while (/^(?:please|can you|could you)\s+/i.test(stripped)) {
    stripped = stripped.replace(/^(?:please|can you|could you)\s+/i, '').trim();
  }
  if (!stripped || QUESTION.test(stripped) || NON_INTENT.test(stripped)) return null;

  const savePrefix = stripped.match(/^save\s+(?:to\s+notion\b)?/i);
  if (savePrefix && /\bto\s+notion$/i.test(stripped)) {
    const title = stripped.replace(/^save\s+/i, '').replace(/\s*to\s+notion$/i, '').trim();
    return { cmd: 'save-to-notion', title };
  }

  const searchPrefix = stripped.match(/^(?:search|find|open)\s+notion\b/i);
  if (searchPrefix) {
    const after = stripped.slice(searchPrefix[0].length).trim();
    const query = after.replace(/^for\b/i, '').trim();
    return query ? { cmd: 'search-notion', query } : null;
  }

  const createPrefix = stripped.match(/^(?:create|add)\s+(?:a\s+)?notion\s+page\b/i);
  if (createPrefix) {
    const after = stripped.slice(createPrefix[0].length).trim();
    const title = after.replace(/^(?:for|titled)\b/i, '').trim();
    return title ? { cmd: 'create-page', title } : null;
  }

  return null;
}
