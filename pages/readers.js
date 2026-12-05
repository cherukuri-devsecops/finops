// Statement reading inside the browser.
import * as XLSX from 'xlsx';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createReader } from '../shared/reader.js';

GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;

export const { readStatement } = createReader({ XLSX, getDocument });
