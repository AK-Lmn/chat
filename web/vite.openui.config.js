import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// The second build (docs/adr/0004): openui.js and openui.css with their own React, loaded by the app only when an answer
// holds an interface. scripts/embed-web.mjs copies them to public/_app/; they are not embedded in the Worker.
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    outDir: 'dist-openui',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 8000,
    rollupOptions: {
      input: fileURLToPath(new URL('./src/openui/entry.jsx', import.meta.url)),
      preserveEntrySignatures: 'strict',
      output: {entryFileNames: 'openui.js', assetFileNames: 'openui[extname]', codeSplitting: false},
    },
  },
});
