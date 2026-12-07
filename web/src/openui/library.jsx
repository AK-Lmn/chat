// The two official libraries, with every renderer wrapped (docs/adr/0004). Made once, at module scope.
import './zod-jitless.js';
import {createContext, useContext, useMemo} from 'react';
import {openuiChatLibrary, openuiLibrary} from '@openuidev/react-ui/genui-lib';
import {cleanProps} from './rules.js';

// The gate of the block being drawn when its program reads private data, else null.
export const Locked = createContext(null);

function guard(definition) {
  const Component = definition.component;
  const isInput = definition.name === 'Input';
  function Guarded(given) {
    const locked = useContext(Locked);
    const props = useMemo(() => cleanProps(given.props, locked), [given.props, locked]);
    if (isInput && String(props.type).toLowerCase() === 'password') {
      return <p className="openui-host-refusal" role="note">This chat does not take passwords. Do not type one here.</p>;
    }
    return <Component {...given} props={props} />;
  }
  return {...definition, component: Guarded};
}

// A shallow copy is enough: the Renderer reads components[name].component, and the schema stays the original's.
const wrap = (library) => ({
  ...library,
  components: Object.fromEntries(Object.entries(library.components).map(([name, d]) => [name, guard(d)])),
});

export const chatLibrary = wrap(openuiChatLibrary);
export const fullLibrary = wrap(openuiLibrary);

// The full library for a `root = Stack(...)` dashboard, otherwise the chat library.
export const pickLibrary = (code) => (/^[ \t]*root[ \t]*=[ \t]*Stack[ \t]*\(/m.test(code) ? fullLibrary : chatLibrary);
