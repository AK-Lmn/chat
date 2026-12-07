import {splitUi, uiToText} from '../../src/openui-text.js';

// Turns Markdown, code and links into plain spoken words. An interface is read as its words; one still being written is
// not read at all.
export function spokenText(text) {
  return splitUi(text || '')
    .map((p) => (p.type === 'md' ? p.text : p.closed ? uiToText(p.code) : ''))
    .filter(Boolean)
    .join('\n\n')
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
