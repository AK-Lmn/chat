// The parts of the + menu that are not rows: what is left today (header), three things to ask (header), and the fixed icon row
// (footer: Dictate, Computers, AI model). The Astryx DropdownMenu keeps header and footer outside the scrolling rows, so the
// footer stays put on a phone, where the menu is a bottom sheet.
import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Badge} from '@astryxdesign/core/Badge';
import {useCompact} from './ChatRow.jsx';
import {
  PhotoIcon, SpeakerWaveIcon, FilmIcon, ComputerDesktopIcon, MicrophoneIcon, KeyIcon, GlobeAltIcon, MagnifyingGlassIcon, MapPinIcon,
} from '@heroicons/react/24/outline';

// What the header lists, in the order a person cares about. The numbers are the counters /settings/data returns (the same ones the
// gates enforce). A video is made as a free task, so it shows the free tasks left; there is no separate video or music counter.
export const USAGE_TILES = [
  {key: 'pictures', id: 'image', title: 'Create image', unit: 'pictures', icon: PhotoIcon, ask: 'Draw a picture of '},
  {key: 'tasks', id: 'video', title: 'Create video', unit: 'free tasks', icon: FilmIcon, ask: 'Make a short video about '},
  {key: 'talk', id: 'talk', title: 'Voice talk', unit: 'chats', icon: SpeakerWaveIcon},
  {key: 'computer', id: 'computer', title: 'Computer tasks', unit: 'tasks', icon: ComputerDesktopIcon},
];

export const leftOf = (u) => Math.max(0, (u?.limit || 0) - (u?.used || 0));
// success while there is plenty, warning at a quarter or less, error when it is used up.
export const levelOf = (u) => { const l = leftOf(u); return l === 0 ? 'error' : l / (u.limit || 1) <= 0.25 ? 'warning' : 'success'; };

// Reads /settings/data each time the menu opens, so the numbers are today's. null until it answers, [] when it cannot.
export function useUsage(open) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    fetch('/settings/data', {cache: 'no-store', headers: {accept: 'application/json'}})
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('usage ' + r.status))))
      .then((d) => { if (live) setUsage(Array.isArray(d.usage) ? d.usage : []); })
      .catch(() => { if (live) setUsage([]); });
    return () => { live = false; };
  }, [open]);
  return usage;
}

// One counter. Wide: a full row (icon, name, "N of M left", then "N left" and a bar on the right). Phone: a tile, two to a line.
function Tile({tile, u, compact, onPick}) {
  const left = leftOf(u), level = levelOf(u), out = left === 0;
  const sub = out ? 'Used up today, resets at midnight UTC' : left + ' of ' + u.limit + ' ' + tile.unit + ' left';
  const bar = <ProgressBar label={tile.title} isLabelHidden value={left} max={u.limit} variant={level} />;
  const head = <HStack gap={2} align="center" style={{minWidth: 0, flex: 1}}>
    <Icon icon={tile.icon} size="md" />
    <VStack gap={0} style={{minWidth: 0}}><Text weight="semibold">{tile.title}</Text><Text type="supporting" color="secondary">{sub}</Text></VStack>
  </HStack>;
  return (
    <button type="button" onClick={() => onPick(tile)} aria-label={tile.title + ': ' + left + ' of ' + u.limit + ' left today'}
      style={{all: 'unset', boxSizing: 'border-box', cursor: 'pointer', opacity: out ? 0.8 : 1, width: compact ? 'calc(50% - 4px)' : '100%', padding: '10px 12px', borderRadius: 'var(--radius, 12px)', background: compact ? 'var(--color-surface-secondary, rgba(127,127,127,.10))' : 'transparent'}}>
      {compact
        ? <VStack gap={1}>{head}<HStack gap={2} align="center"><Text weight="semibold" color={level}>{out ? '0 left' : left + ' left'}</Text><div style={{flex: 1}}>{bar}</div></HStack></VStack>
        : <HStack gap={3} align="center">{head}<VStack gap={1} align="end" style={{width: 96}}><Text weight="semibold" color={level}>{out ? '0 left' : left + ' left'}</Text><div style={{width: '100%'}}>{bar}</div></VStack></HStack>}
    </button>
  );
}

export function PlusHeader({usage, named, onPick, onAsk}) {
  const compact = useCompact();
  const rows = usage && usage.length ? USAGE_TILES.map((t) => [t, usage.find((u) => u.key === t.key)]).filter(([, u]) => u && u.limit > 0) : [];
  return (
    <VStack gap={2} style={{padding: 'var(--space-2, 8px)'}}>
      <HStack justify="space-between" align="baseline" wrap="wrap" gap={1} style={{padding: '0 4px'}}>
        <Text type="supporting" weight="semibold" color="secondary">LEFT TODAY</Text>
        <Text type="supporting" color="secondary">{named ? 'Free plan · resets at midnight UTC' : 'Guest · sign in for more'}</Text>
      </HStack>
      {rows.length
        ? <div style={compact ? {display: 'flex', flexWrap: 'wrap', gap: 8} : {display: 'flex', flexDirection: 'column'}}>{rows.map(([t, u]) => <Tile key={t.id} tile={t} u={u} compact={compact} onPick={onPick} />)}</div>
        : <Text type="supporting" color="secondary" style={{padding: '0 4px'}}>{usage === null ? 'Checking what is left…' : 'Usage is not available right now.'}</Text>}
      <Text type="supporting" weight="semibold" color="secondary" style={{padding: '0 4px'}}>ASK IT TO</Text>
      <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
        <Button label="Website" variant="secondary" size="sm" icon={<Icon icon={GlobeAltIcon} size="sm" />} onClick={() => onAsk('Make me a website about ')} />
        <Button label="Search" variant="secondary" size="sm" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={() => onAsk('Search the web for ')} />
        <Button label="Maps" variant="secondary" size="sm" icon={<Icon icon={MapPinIcon} size="sm" />} onClick={() => onAsk('Directions from here to ')} />
      </div>
    </VStack>
  );
}

// Three equal icon buttons with a short label under each (as on a phone dock), so they fit a 320px bottom sheet. The title holds the
// keyboard shortcut for a desktop hover; the badge says the free AI answers. The label and the space around the icon press it too,
// not only the icon (the icon is the one real button, so a keyboard still reaches it).
function Tool({label, icon, onClick, hint, badge}) {
  // A plain div takes the press: the Astryx stack does not pass onClick to the page. The icon Button handles its own press.
  return (
    <div title={hint} onClick={(e) => { if (!e.target.closest('button')) onClick(); }}
      style={{flex: '1 1 0', minWidth: 0, position: 'relative', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '2px 0'}}>
      <Button label={label} isIconOnly variant="ghost" size="md" icon={<Icon icon={icon} size="md" />} onClick={onClick} />
      <Text type="supporting" color="secondary">{label}</Text>
      {badge && <span style={{position: 'absolute', top: -6, right: 'calc(50% - 58px)'}}><Badge label={badge} /></span>}
    </div>
  );
}

export function PlusFooter({free, onDictate, onComputers, onModel}) {
  return (
    <HStack gap={1} role="group" aria-label="Quick tools" style={{padding: 'var(--space-1, 4px) var(--space-2, 8px)'}}>
      <Tool label="Dictate" icon={MicrophoneIcon} onClick={onDictate} hint="Dictate (Cmd+Shift+D)" />
      <Tool label="Computers" icon={ComputerDesktopIcon} onClick={onComputers} hint="Choose computers (Cmd+Shift+K)" />
      <Tool label="AI model" icon={KeyIcon} onClick={onModel} hint="Choose AI model: free, or your own key (Cmd+Shift+M)" badge={free ? 'Free' : undefined} />
    </HStack>
  );
}
