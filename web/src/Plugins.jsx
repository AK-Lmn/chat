import {useState, useMemo, useEffect} from 'react';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {
  ScissorsIcon, ArrowsPointingInIcon, ArrowPathIcon, SunIcon, ArrowsPointingOutIcon, LanguageIcon, PhotoIcon, DocumentDuplicateIcon,
  DocumentArrowDownIcon, DocumentTextIcon, ArrowUturnLeftIcon, ArrowDownTrayIcon, CommandLineIcon, WrenchScrewdriverIcon, GlobeAltIcon,
  ChartBarIcon, MagnifyingGlassIcon, MegaphoneIcon, CpuChipIcon, SparklesIcon, PuzzlePieceIcon, MicrophoneIcon, ChatBubbleLeftRightIcon,
  LinkIcon, ServerStackIcon, PencilSquareIcon, Squares2X2Icon, FilmIcon, FaceSmileIcon, RocketLaunchIcon,
} from '@heroicons/react/24/outline';
import catalog from '../../plugins/catalog.json';
import {countPlugins, pluginStatus} from './plugin-status.js';

// The plugin picker behind the + menu: the whole catalog (plugins/catalog.json), ready ones first, so nothing is offered that is not there.
// A ready Studio plugin opens the Studio panel (studio.heic and studio.sign-pdf open their own in-browser tools, studio.ocr reads an attached photo or PDF); chat.alt-text starts an alt-text request; chat.history-search starts a chat history search; other ready ones put their phrase in the message box. Coming soon ones are listed and not clickable.
export const PLUGINS = catalog.plugins;
export const opensStudio = (p) => p.status === 'ready' && p.id.startsWith('studio.') && p.id !== 'studio.icons' && p.id !== 'studio.ocr';
const isSignPdf = (p) => p.status === 'ready' && p.id === 'studio.sign-pdf';

// One icon per plugin, matched on words in its id; anything unmatched gets the puzzle piece.
const ICONS = [
  ['background', ScissorsIcon], ['crop', ArrowsPointingInIcon], ['rotate', ArrowPathIcon], ['adjust', SunIcon], ['resize', ArrowsPointingOutIcon],
  ['upscale', ArrowsPointingOutIcon], ['text', LanguageIcon], ['batch', Squares2X2Icon], ['merge', DocumentDuplicateIcon], ['shrink', DocumentArrowDownIcon],
  ['pdf', DocumentTextIcon], ['undo', ArrowUturnLeftIcon], ['export', ArrowDownTrayIcon], ['cli', CommandLineIcon], ['build', WrenchScrewdriverIcon],
  ['pages', GlobeAltIcon], ['analytics', ChartBarIcon], ['search', MagnifyingGlassIcon], ['listing', MegaphoneIcon], ['citable', SparklesIcon],
  ['grow', RocketLaunchIcon], ['agents', CpuChipIcon], ['seo', MagnifyingGlassIcon], ['voice', MicrophoneIcon], ['read-aloud', MicrophoneIcon],
  ['chat', ChatBubbleLeftRightIcon], ['pods', ServerStackIcon], ['sign', PencilSquareIcon], ['video', FilmIcon], ['meme', FaceSmileIcon],
  ['emoji', FaceSmileIcon], ['erase', ScissorsIcon], ['photo', PhotoIcon], ['heic', PhotoIcon], ['icons', Squares2X2Icon], ['social', PhotoIcon], ['ocr', DocumentTextIcon],
];
const iconOf = (p) => (ICONS.find(([k]) => p.id.includes(k)) || [0, p.group === 'Connectors' ? LinkIcon : PuzzlePieceIcon])[1];

const TABS = [
  {id: 'all', label: 'All', icon: Squares2X2Icon, has: () => true},
  {id: 'studio', label: 'Photos and PDFs', icon: PhotoIcon, has: (p) => p.id.startsWith('studio.')},
  {id: 'flisk', label: 'Flisk', icon: SparklesIcon, has: (p) => p.group === 'Flisk' || p.group === 'Voice and chat'},
  {id: 'connect', label: 'Connectors', icon: LinkIcon, has: (p) => p.group === 'Connectors'},
];

function Tile({p}) {
  const ready = p.status === 'ready';
  return (
    <span style={{width: 36, height: 36, borderRadius: 'var(--radius)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      background: ready ? 'var(--color-background-accent-subtle, #6aa1ff22)' : 'var(--color-background-secondary, #8882)'}}>
      <Icon icon={iconOf(p)} size="sm" color={ready ? 'accent' : 'secondary'} />
    </span>
  );
}

// Studio's own views and editor tools (its address ends #<view>). Every other Studio row opens the one-photo editor.
const STUDIO_VIEWS = {'studio.merge-pdf': 'merge', 'studio.shrink-pdf': 'shrink', 'studio.watermark-pdf': 'mark', 'studio.photo-batch': 'photo',
  'studio.crop': 'editor/crop', 'studio.rotate-flip': 'editor/turn', 'studio.adjust': 'editor/adjust', 'studio.resize': 'editor/size', 'studio.text': 'editor/text'};
export const studioView = (id) => STUDIO_VIEWS[id] || 'editor';

// What a tap on a row does. A ready row without a tool of its own puts its phrase in the message box.
export function pickPlugin(p, {onClose, onSay, onStudio, onIcons, onReadAloud, onAltText, onVoiceCommands, onHistorySearch, onSignPdf, onHeic, onOcr}) {
  if (isSignPdf(p) && onSignPdf) { onClose(); onSignPdf(); }
  else if (p.status === 'ready' && p.id === 'studio.heic' && onHeic) { onClose(); onHeic(); }
  else if (p.status === 'ready' && p.id === 'studio.icons' && onIcons) { onClose(); onIcons(); }
  else if (p.status === 'ready' && p.id === 'studio.ocr' && onOcr) { onClose(); onOcr(p); }
  else if (opensStudio(p)) { onClose(); onStudio(studioView(p.id)); }
  else if (p.status === 'ready' && p.id === 'voice.read-aloud' && onReadAloud) { onClose(); onReadAloud(); }
  else if (p.status === 'ready' && p.id === 'chat.alt-text' && onAltText) { onClose(); onAltText(p); }
  else if (p.status === 'ready' && p.id === 'voice.commands' && onVoiceCommands) { onClose(); onVoiceCommands(); }
  else if (p.status === 'ready' && p.id === 'chat.history-search' && onHistorySearch) { onClose(); onHistorySearch(p); }
  else if (p.status === 'ready') { onClose(); onSay(p.voice[0]); }
}

export function PluginsDialog({open, startTab = 'all', onClose, ...on}) {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('all');
  useEffect(() => { if (open) { setQ(''); setTab(startTab); } }, [open, startTab]);
  // GitHub and Linear are the connectors that hold a sign-in, so their rows show Connect or Disconnect.
  const [acct, setAcct] = useState(null);
  const [busy, setBusy] = useState('');
  const loadAcct = () => fetch('/settings/data', {headers: {accept: 'application/json'}}).then((r) => r.json()).then(setAcct).catch(() => setAcct(null));
  useEffect(() => { if (open) loadAcct().catch(() => {}); }, [open]);
  const disconnect = async (id) => {
    setBusy(id);
    await fetch('/api/connector-key', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({id, delete: true})}).catch(() => {});
    await loadAcct();
    setBusy('');
  };
  const account = (p) => {
    if (pluginStatus(p) !== 'account' || !acct) return null;
    const on = p.id === 'github' ? acct.github : acct.linear;
    if (on) return {on, label: 'Disconnect ' + p.title};
    const href = !acct.named ? '/auth/start' : p.id === 'github' ? '/auth/start?again=1' : acct.linearOauth ? '/connect/linear/start' : '';
    return {on, label: 'Connect ' + p.title, href};
  };
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const has = TABS.find((t) => t.id === tab).has;
    return PLUGINS.filter((p) => has(p) && (!s || (p.title + ' ' + p.group + ' ' + p.voice.join(' ')).toLowerCase().includes(s)))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'ready' ? -1 : 1));
  }, [q, tab]);
  const counts = countPlugins(rows);
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={600} purpose="form">
      <div style={{display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0, maxHeight: 'min(82dvh, 680px)'}}>
        <VStack gap={1}>
          <Heading level={3}>Plugins</Heading>
          <Text type="supporting" color="secondary">Say what you want in the chat, or tap a ready one.</Text>
        </VStack>
        <TextInput label="Search plugins" isLabelHidden value={q} onChange={setQ} startIcon={MagnifyingGlassIcon} placeholder="Search by name or what you would say" autoComplete="off" autoCapitalize="off" hasAutoCorrect={false} enterKeyHint="search" />
        <SegmentedControl size="sm" className="plug-tabs" value={tab} onChange={setTab} aria-label="Show plugins">
          {TABS.map((t) => <SegmentedControlItem key={t.id} value={t.id} label={t.label} icon={<Icon icon={t.icon} size="sm" />} />)}
        </SegmentedControl>
        <Text type="caption" color="secondary">{counts.ready} ready{counts.account > 0 && ` · ${counts.account} account connectors`} · {counts.soon} coming soon</Text>
        <div role="list" aria-label="Plugins" style={{overflowY: 'auto', minHeight: 0, flex: 1}}>
          {rows.map((p) => (
            <div role="listitem" key={p.id} style={{opacity: p.status === 'ready' ? 1 : 0.55}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
                <button type="button" className="plug-row" disabled={p.status !== 'ready'} onClick={() => pickPlugin(p, {...on, onClose})} style={{cursor: p.status === 'ready' ? 'pointer' : 'default', flex: 1, minWidth: 0}}>
                  <Tile p={p} />
                  <span style={{flex: 1, minWidth: 0}}>
                    <Text weight="semibold" style={{display: 'block'}}>{p.title}</Text>
                    <Text type="supporting" color="secondary" style={{display: 'block'}}>{account(p)?.on ? 'Connected. Say "' + p.voice[0] + '"' : 'Say "' + p.voice[0] + '"'}</Text>
                  </span>
                  {pluginStatus(p) === 'ready' ? <Badge label={opensStudio(p) || p.id === 'studio.heic' ? 'Open' : 'Ready'} variant="success" /> : pluginStatus(p) === 'soon' ? <Badge label="Soon" /> : null}
                </button>
                {account(p) && (account(p).on
                  ? <Button label={account(p).label} variant="secondary" size="sm" isDisabled={busy === p.id} onClick={() => disconnect(p.id)} />
                  : account(p).href
                    ? <Button label={account(p).label} variant="primary" size="sm" href={account(p).href} />
                    : <Button label={account(p).label} variant="secondary" size="sm" href="/settings" />)}
              </div>
            </div>
          ))}
          {!rows.length && <VStack gap={1} hAlign="center" style={{padding: 24}}><Icon icon={PuzzlePieceIcon} size="lg" color="secondary" /><Text weight="semibold">No plugin matches</Text><Text type="supporting" color="secondary">Try other words, or pick All.</Text></VStack>}
        </div>
      </div>
    </Dialog>
  );
}
