import {ContextMenu} from '@astryxdesign/core/ContextMenu';
import {HStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Kbd} from '@astryxdesign/core/Kbd';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {useToast} from '@astryxdesign/core/Toast';
import {Tip} from './Tip.jsx';
import {KEYS} from './keymap.js';
import {useCompact} from './ChatRow.jsx';
import {plainAnswer, splitUi} from '../../src/openui-text.js';
import {ClipboardDocumentIcon, ArrowPathIcon, ArrowDownTrayIcon, ChatBubbleBottomCenterTextIcon, CodeBracketIcon} from '@heroicons/react/24/outline';

// What the menu of one answer (or, with `raw`, of one message of the person) offers. An interface is given as its words;
// its program only through "Copy interface code".
export function answerItems({text, raw, copy, save, onAgain, onQuote, quoteLabel, QuoteIcon, againLabel}) {
  const words = raw ? text : plainAnswer(text);
  const code = raw ? '' : splitUi(text).filter((p) => p.type === 'ui' && p.code.trim()).map((p) => p.code).join('\n\n');
  const plain = raw ? text : words.replace(/[*_`#>]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  const items = [
    {label: 'Copy', icon: ClipboardDocumentIcon, endContent: <Kbd keys={KEYS.copyLast} />, onClick: () => copy('Copied', plain)},
    ...(raw ? [] : [{label: 'Copy as Markdown', icon: ClipboardDocumentIcon, onClick: () => copy('Copied as Markdown', words)}, {label: 'Download as .md', icon: ArrowDownTrayIcon, onClick: () => save(words)}]),
    ...(code ? [{label: 'Copy interface code', icon: CodeBracketIcon, onClick: () => copy('Copied interface code', code)}] : []),
    ...(onQuote ? [{label: quoteLabel, icon: QuoteIcon, onClick: () => onQuote(words)}] : []),
    ...(onAgain ? [{type: 'divider'}, {label: againLabel, icon: ArrowPathIcon, onClick: () => onAgain(false)}] : []),
  ];
  return {items, plain, words};
}

// Around one answer: a small toolbar that shows on hover or keyboard focus (always on a touch screen), and the same actions
// on right-click or long press. Copy gives the answer's text as Markdown, Quote puts it in the message box.
export function AnswerActions({text, onAgain, onQuote, raw, quoteLabel = 'Quote in message', QuoteIcon = ChatBubbleBottomCenterTextIcon, againLabel = 'Try again', children}) {
  const toast = useToast();
  const compact = useCompact();
  const copy = (what, body) => {
    const done = () => toast({body: what, autoHideDuration: 2000, uniqueID: 'copied'});
    const bad = () => toast({body: 'Could not copy. Select the text and press Ctrl or ⌘ + C.', type: 'error'});
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(body).then(done, bad); else bad();
  };
  const save = (body) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], {type: 'text/markdown'}));
    a.download = 'answer.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const {items, plain, words} = answerItems({text, raw, copy, save, onAgain, onQuote, quoteLabel, QuoteIcon, againLabel});
  const tool = (icon, label, fn, keys) => <Tip text={label} keys={keys}><Button label={label} size="sm" variant="ghost" isIconOnly icon={<Icon icon={icon} size="sm" />} onClick={fn} /></Tip>;
  return (
    <ContextMenu label={raw ? "Actions for this message" : "Actions for this answer"} items={items}>
      <div className={"ans-wrap" + (raw ? " ans-user" : "")}>
        {children}
        <HStack gap={0} className="ans-tools">
          {!compact && tool(ClipboardDocumentIcon, raw ? 'Copy message' : 'Copy answer', () => copy('Copied', plain), raw ? undefined : KEYS.copyLast)}
          {!compact && onQuote && tool(QuoteIcon, quoteLabel, () => onQuote(words))}
          {!compact && onAgain && tool(ArrowPathIcon, againLabel, () => onAgain(false))}
          <MoreMenu label={raw ? "More actions for this message" : "More actions for this answer"} size={compact ? "md" : "sm"} presentation="adaptive" alignment="start" items={items} />
        </HStack>
      </div>
    </ContextMenu>
  );
}
