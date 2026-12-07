// Imported before anything that makes a schema: zod must not try `new Function`, which the page policy refuses.
import {config} from 'zod/v4';

config({jitless: true});
