// Used in place of public/js/api.js in the GitHub Pages build.
import { createBackend } from './backend.js';
import { readStatement } from './readers.js';

export const api = createBackend({ storage: localStorage, readStatement });
