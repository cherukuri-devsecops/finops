// Turns an uploaded file into a table of rows. The Node server and the browser-only build
// each pass in their own copies of the spreadsheet and PDF libraries.
import { parseDelimited, linesToRows, shareStatementRows, bankName } from './statement.js';

export class ReadError extends Error {
  constructor(message, code = 'UNREADABLE') {
    super(message);
    this.code = code;
  }
}

export function createReader({ XLSX, getDocument, pdfOptions = {} }) {
  function readSpreadsheet(buffer) {
    const book = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true, raw: true });
    const sheets = book.SheetNames.map((name) =>
      XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: '', UTC: true }));
    const rows = sheets.sort((a, b) => b.length - a.length)[0] || [];
    return rows.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c)));
  }

  // Groups the text on each PDF page into visual lines, each a left-to-right list of words.
  async function pdfLines(buffer, password) {
    // PDF.js takes ownership of the bytes it is given, so hand it a copy.
    const task = getDocument({ data: new Uint8Array(buffer).slice(), password, isEvalSupported: false, verbosity: 0, ...pdfOptions });
    const lines = [];
    try {
      const doc = await task.promise;
      for (let p = 1; p <= doc.numPages; p++) {
        const content = await (await doc.getPage(p)).getTextContent();
        const items = content.items.filter((i) => i.str.trim())
          .map((i) => ({ text: i.str.trim(), x: i.transform[4], right: i.transform[4] + i.width, y: i.transform[5] }))
          .sort((a, b) => b.y - a.y || a.x - b.x);
        let line = null;
        for (const item of items) {
          if (!line || Math.abs(line.y - item.y) > 3) lines.push((line = { page: p, y: item.y, items: [] }));
          line.items.push(item);
        }
      }
    } catch (error) {
      if (error.name === 'PasswordException') {
        throw new ReadError(password ? 'Wrong password.' : 'This PDF needs a password.', 'PASSWORD');
      }
      throw error;
    } finally {
      await task.destroy();
    }
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      l.text = l.items.map((i) => i.text).join(' ');
    }
    return lines;
  }

  // Returns the table of rows, plus the bank's name when the statement shows it.
  async function readStatement(name, buffer, password) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) {
      const lines = await pdfLines(buffer, password);
      const bank = bankName(lines);
      const shares = shareStatementRows(lines);
      if (shares?.length) return { bank, rows: [['Date', 'Description', 'Amount', 'Balance', 'Statement section'], ...shares] };
      const rows = linesToRows(lines);
      if (!rows.length) throw new ReadError('No transactions found. Scanned or image-only PDFs are not supported; download a CSV or Excel statement from your bank.');
      return { bank, rows: [['Date', 'Description', 'Amount', 'Balance'], ...rows] };
    }
    if (/\.xlsx?$/.test(lower)) return { bank: '', rows: readSpreadsheet(buffer) };
    if (/\.(csv|tsv|txt)$/.test(lower)) return { bank: '', rows: parseDelimited(new TextDecoder().decode(buffer)) };
    throw new ReadError('Unsupported file type. Use CSV, Excel or PDF.');
  }

  return { readSpreadsheet, readStatement };
}
