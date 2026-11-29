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
import {ClipboardDocumentIcon, ArrowPathIcon, ArrowDownTrayIcon, ChatBubbleBottomCenterTextIcon} from '@heroicons/react/24/outline';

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
  const plain = () => raw ? text : text.replace(/[*_`#>]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type: 'text/markdown'}));
    a.download = 'answer.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const items = [
    {label: 'Copy', icon: ClipboardDocumentIcon, endContent: <Kbd keys={KEYS.copyLast} />, onClick: () => copy('Copied', plain())},
    ...(raw ? [] : [{label: 'Copy as Markdown', icon: ClipboardDocumentIcon, onClick: () => copy('Copied as Markdown', text)}, {label: 'Download as .md', icon: ArrowDownTrayIcon, onClick: save}]),
    ...(onQuote ? [{label: quoteLabel, icon: QuoteIcon, onClick: () => onQuote(text)}] : []),
    ...(onAgain ? [{type: 'divider'}, {label: againLabel, icon: ArrowPathIcon, onClick: () => onAgain(false)}] : []),
  ];
  const tool = (icon, label, fn, keys) => <Tip text={label} keys={keys}><Button label={label} size="sm" variant="ghost" isIconOnly icon={<Icon icon={icon} size="sm" />} onClick={fn} /></Tip>;
  return (
    <ContextMenu label={raw ? "Actions for this message" : "Actions for this answer"} items={items}>
      <div className={"ans-wrap" + (raw ? " ans-user" : "")}>
        {children}
        <HStack gap={0} className="ans-tools">
          {!compact && tool(ClipboardDocumentIcon, raw ? 'Copy message' : 'Copy answer', () => copy('Copied', plain()), raw ? undefined : KEYS.copyLast)}
          {!compact && onQuote && tool(QuoteIcon, quoteLabel, () => onQuote(text))}
          {!compact && onAgain && tool(ArrowPathIcon, againLabel, () => onAgain(false))}
          <MoreMenu label={raw ? "More actions for this message" : "More actions for this answer"} size={compact ? "md" : "sm"} presentation="adaptive" alignment="start" items={items} />
        </HStack>
      </div>
    </ContextMenu>
  );
}
