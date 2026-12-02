// Google Drive phrase parser: now in flisk-connectors (client/google-drive.js, ADR 0112 step 2). Re-exported here so the
// web app's connector commands keep their import. The shared splitter there also drops a leading "tell me".
export { parseGdriveCommand } from 'flisk-connectors/client/google-drive.js';
