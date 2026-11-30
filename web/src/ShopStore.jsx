import {useReducer, useEffect, useRef} from 'react';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {BOOT} from './api.js';
import {initial, reduce, connect, disconnect, create, load, MSG} from './shop-store.js';

const LABELS = [
  ['slug', 'Project slug', 'hearth-demo'],
  ['storeId', 'Store id', 'st_123'],
  ['priceChannelId', 'Price channel id', 'pc_123'],
  ['country', 'Country (2 letters)', 'DE'],
  ['currency', 'Currency (3 letters)', 'EUR'],
];

// What the owner sees, from the state alone (no hooks), so it can be rendered and clicked in a test.
export function ShopStoreBody({s, signedIn, creating = false, inputs = {}, onField, onConnect, onDisconnect, onClose}) {
  const st = s.status;
  const attached = !!st && st.kind === 'public';
  return (
    <div style={{display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'min(82dvh, 680px)', overflowY: 'auto'}}>
      <Heading level={3}>Connect a public Thor store</Heading>
      <Text type="supporting" color="secondary">Only public Thor stores (no token needed) work. Protected stores are not supported: they show the preview instead. Never paste a token here. When a public store is connected, prices come from Thor and checkout goes to Thor's own page. Until then, or if the store is protected, the shop shows sample products and cannot check out. This only works on your own shops.</Text>
      <Text type="supporting" color="secondary">A Thor store has to exist first: npx create-thor-store sets one up, with a few steps in your browser. Nobody should paste a token anywhere, here or in chat. Only the public store ids below are needed.</Text>
      {!signedIn ? (
        <VStack gap={2}>
          <Text>Connecting a store needs GitHub sign-in, so only you can change your shop.</Text>
          <HStack gap={2}><Button label="Sign in with GitHub" variant="primary" href="/auth/start" /></HStack>
        </VStack>
      ) : (
        <VStack gap={3}>
          <Text role="status" type="supporting">
            {creating ? MSG.pending : !st ? MSG.checking : attached ? <>Store ids saved: <b>{st.store.slug}</b> ({st.store.country}-{st.store.currency}). {MSG.unchecked}</> : st.kind === 'grant' ? MSG.grant : MSG.preview}
          </Text>
          {LABELS.map(([k, label, ph]) => (
            <TextInput key={k} ref={(el) => { inputs[k] = el; }} label={label} value={s.f[k]} onChange={(v) => onField(k, v)} placeholder={ph} autoComplete="off" autoCapitalize="off" hasAutoCorrect={false} isDisabled={s.busy} status={s.errors[k] ? {type: 'error', message: s.errors[k]} : undefined} />
          ))}
          {s.err && <Text color="error" role="alert">{s.err}</Text>}
          {s.done && <Text color="success" role="status">{s.done}</Text>}
          <HStack gap={2} wrap="wrap">
            {creating
              ? <Button label="Make my shop with this store" variant="primary" isDisabled={s.busy} onClick={onConnect} />
              : <Button label="Connect store" variant="primary" isDisabled={s.busy} onClick={onConnect} />}
            {!creating && <Button label="Disconnect store" variant="secondary" isDisabled={s.busy || !attached} onClick={onDisconnect} />}
            <Button label="Close" variant="ghost" onClick={onClose} />
          </HStack>
        </VStack>
      )}
    </div>
  );
}

// Attach or detach a PUBLIC Thor store on one of your shops. No token is asked for; protected stores are not supported.
// App keys the dialog by shop, so it starts empty for every shop; it also resets when it closes or the shop changes.
export function ShopStoreDialog({open, shop, spec = null, onCreated, onClose, fetchImpl}) {
  const signedIn = !!BOOT.login && !BOOT.anon;
  const [s, dispatch] = useReducer(reduce, undefined, initial);
  const now = useRef(shop);
  const inputs = useRef({});
  now.current = open ? shop : '';
  useEffect(() => {
    dispatch({type: 'reset'});
    if (open && shop && !spec && signedIn) void load({shop, dispatch, current: () => now.current, fetchImpl});
  }, [open, shop, spec, signedIn]);
  const onConnect = async () => {
    if (spec) {
      const made = await create({spec, state: s, dispatch, onCreated, fetchImpl});
      if (made.invalid && inputs.current[made.invalid]) inputs.current[made.invalid].focus();
      return;
    }
    const r = await connect({shop, state: s, dispatch, current: () => now.current, fetchImpl});
    if (r.invalid && inputs.current[r.invalid]) inputs.current[r.invalid].focus();
  };
  const onDisconnect = () => disconnect({shop, dispatch, current: () => now.current, fetchImpl});
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={520} purpose="form">
      <ShopStoreBody s={s} signedIn={signedIn} creating={!!spec} inputs={inputs.current} onField={(key, value) => dispatch({type: 'field', key, value})} onConnect={onConnect} onDisconnect={onDisconnect} onClose={onClose} />
    </Dialog>
  );
}
