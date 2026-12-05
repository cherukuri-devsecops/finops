import XLSX from 'xlsx';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fileURLToPath } from 'node:url';
import { createReader } from '../shared/reader.js';

export { ReadError } from '../shared/reader.js';

const FONTS = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));

export const { readSpreadsheet, readStatement } = createReader({ XLSX, getDocument, pdfOptions: { standardFontDataUrl: FONTS } });
