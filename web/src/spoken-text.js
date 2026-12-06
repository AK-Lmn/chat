// Turns Markdown, code and links into plain spoken words.
export function spokenText(text) {
  return String(text || '')
    .replace(/\r?\n*```[\s\S]*?```\r?\n*/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/[*_#>|`~]/g, ' ')
    .replace(/\r?\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .replace(/([.!?…]) *\. +/g, '$1 ')
    .trim()
    .slice(0, 3000);
}
