// The lazy bundle, built to openui.js and openui.css by web/vite.openui.config.js (docs/adr/0004).
import './zod-jitless.js';
import {createRoot} from 'react-dom/client';
import {uiSection} from '../../../src/openui-prompt.js';
import View, {merge} from './View.jsx';
import '@openuidev/react-ui/layered/styles/index.css';
import 'katex/dist/katex.min.css';
import './openui.css';

let mounted = 0;

export function mount(el, props) {
  // Its own id prefix: several blocks are several React roots on one page.
  const root = createRoot(el, {identifierPrefix: `openui${++mounted}-`});
  const update = (next) => root.render(<View {...next} />);
  update(props);
  return {update, unmount: () => root.unmount()};
}

export {merge};

export const loginInstructions = ({task, current}) => uiSection({task, current, free: false, envelope: 'plain'});
