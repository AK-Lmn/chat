// Slack integration plugin: parses channel message and search requests.
const QUESTION = /^(?:what|why|how|who|when|where|explain)\b/i;
const NON_INTENT = /\b(?:write|script|program|application|website|clone|tutorial|library|package)\b/i;

export function parseSlackCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return null;

  const stripped = raw.replace(/^(?:please|can you|could you)\s+/i, '').trim();
  if (!stripped || QUESTION.test(stripped) || NON_INTENT.test(stripped)) return null;

  const barePost = stripped.match(/^(?:post|send)\s+to\s+slack(?:\s+#?([a-z0-9_-]+))?$/i);
  if (barePost) {
    return { cmd: 'post-message', channel: barePost[1] ? barePost[1].toLowerCase() : 'general', message: '' };
  }

  const verbMatch = stripped.match(/^(?:post|send)\s+/i);
  if (verbMatch) {
    const rest = stripped.slice(verbMatch[0].length);
    const marker = rest.toLowerCase().lastIndexOf(' to slack');
    if (marker > 0) {
      const message = rest.slice(0, marker).trim();
      const tail = rest.slice(marker + ' to slack'.length).trim();
      const chMatch = tail.match(/^#?([a-z0-9_-]+)$/i);
      if (message && chMatch) {
        return { cmd: 'post-message', channel: chMatch[1].toLowerCase(), message };
      }
    }
  }

  const searchPrefix = stripped.match(/^(?:search|check)\s+slack\b/i);
  if (searchPrefix) {
    const after = stripped.slice(searchPrefix[0].length).trim();
    const query = after.replace(/^for\b/i, '').trim();
    return query ? { cmd: 'search-slack', query } : null;
  }

  return null;
}
