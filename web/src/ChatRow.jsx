import {useEffect, useRef, useState} from 'react';
import {ContextMenu} from '@astryxdesign/core/ContextMenu';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {SideNavItem} from '@astryxdesign/core/SideNav';
import {HStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Kbd} from '@astryxdesign/core/Kbd';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ChatBubbleLeftIcon, PencilIcon, TrashIcon, DocumentDuplicateIcon, LinkIcon, ArrowTopRightOnSquareIcon, FolderOpenIcon} from '@heroicons/react/24/outline';
import {MapPinIcon} from '@heroicons/react/24/solid';
import {Tip} from './Tip.jsx';
import {chatLabel} from './chat-store.js';
import {KEYS} from './keymap.js';

// A phone or tablet has no keyboard to press keys on: no keycaps there, and one ⋯ button instead of three small icons.
export function useCompact() {
  const q = typeof matchMedia !== 'undefined' ? matchMedia('(pointer: coarse), (max-width: 760px)') : null;
  const [c, setC] = useState(!!(q && q.matches));
  useEffect(() => { if (!q) return undefined; const f = () => setC(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return c;
}
const key = (k, compact) => (k && !compact ? <Kbd keys={k} /> : undefined);
const ago = (t) => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(t).toLocaleDateString(); };

// One past chat in the sidebar. Click opens it. Hover or focus shows pin, rename and delete (each with a tooltip and its key);
// right-click, the context-menu key or a long press shows the full menu, every item with its key. F2 renames, Delete removes
// (with Undo). Rename happens in place: Enter saves, Esc and clicking away cancel.
export function ChatRow({chat, selected, nameMatch, onOpen, onRename, onPin, onDuplicate, onDelete, onCopyLink, onNewTab}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const box = useRef(null);
  const compact = useCompact();
  const label = chatLabel(chat);
  const start = () => { setDraft(label === 'Untitled' ? '' : label); setEditing(true); };
  useEffect(() => { if (editing && box.current) { const el = box.current.querySelector('input'); if (el) { el.focus(); el.select(); } } }, [editing]);
  const save = () => { setEditing(false); if (draft.trim() !== (chat.name || chat.title || '').trim()) onRename(chat, draft); };

  if (editing) {
    return (
      <div ref={box} style={{padding: '2px 8px'}}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false); } }}>
        <TextInput label="Chat name" isLabelHidden size="sm" value={draft} onChange={setDraft} onBlur={() => setEditing(false)} placeholder="Name this chat (Enter saves, Esc cancels)" />
      </div>
    );
  }

  const items = [
    {label: 'Open', icon: FolderOpenIcon, onClick: () => onOpen(chat)},
    {label: 'Open in new tab', icon: ArrowTopRightOnSquareIcon, onClick: () => onNewTab(chat)},
    {type: 'divider'},
    {label: 'Rename', icon: PencilIcon, endContent: key(KEYS.rename, compact), onClick: start},
    {label: chat.pinned ? 'Unpin' : 'Pin to top', icon: MapPinIcon, endContent: key(KEYS.pin, compact), onClick: () => onPin(chat)},
    {label: 'Duplicate', icon: DocumentDuplicateIcon, onClick: () => onDuplicate(chat)},
    {label: 'Copy link', icon: LinkIcon, onClick: () => onCopyLink(chat)},
    {type: 'divider'},
    {label: 'Delete', icon: TrashIcon, variant: 'destructive', endContent: key(KEYS.del, compact), onClick: () => onDelete(chat)},
  ];
  const small = (icon, name, keys, fn) => (
    <Tip text={name} keys={keys} placement="right">
      <Button label={name + ': ' + label} variant="ghost" size="sm" isIconOnly icon={<Icon icon={icon} size="sm" />} onClick={(e) => { e && e.stopPropagation && e.stopPropagation(); fn(); }} />
    </Tip>
  );

  return (
    <ContextMenu label={'Actions for chat: ' + label} items={items}>
      <div className="chat-row" data-selected={selected ? '' : undefined} data-name-match={nameMatch ? '' : undefined} title={ago(chat.at)}>
        <SideNavItem label={label} icon={chat.pinned ? MapPinIcon : ChatBubbleLeftIcon} isSelected={selected} onClick={() => onOpen(chat)}
          onKeyDown={(e) => {
            if (e.key === 'F2') { e.preventDefault(); start(); }
            else if (e.key === 'Delete' || e.key === 'Backspace') { if (e.target === e.currentTarget) { e.preventDefault(); onDelete(chat); } }
          }}
          actions={compact
            ? <MoreMenu label={'Actions for chat: ' + label} size="md" presentation="adaptive" alignment="end" items={items} />
            : <HStack gap={0} className="row-actions">
              {small(MapPinIcon, chat.pinned ? 'Unpin chat' : 'Pin chat', KEYS.pin, () => onPin(chat))}
              {small(PencilIcon, 'Rename chat', KEYS.rename, start)}
              {small(TrashIcon, 'Delete chat', KEYS.del, () => onDelete(chat))}
            </HStack>} />
      </div>
    </ContextMenu>
  );
}
