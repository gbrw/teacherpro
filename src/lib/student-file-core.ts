export const IMPORT_BYTES = 1048576;
export const IMPORT_ROWS = 200;
export function parseCsv(text: string): string[][] {
  if (new TextEncoder().encode(text).length > IMPORT_BYTES) throw new Error('FILE_LIMIT');
  text = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    ended = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          ended = true;
        }
      } else value += c;
    } else if (c === ',' || c === '\n' || c === '\r') {
      row.push(value);
      value = '';
      ended = false;
      if (c !== ',') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        if (row.some(v => v !== '')) rows.push(row);
        row = [];
        if (rows.length > IMPORT_ROWS + 1) throw new Error('ROW_LIMIT');
      }
    } else if (c === '"') {
      if (value || ended) throw new Error('INVALID_FILE');
      quoted = true;
    } else {
      if (ended) throw new Error('INVALID_FILE');
      value += c;
    }
  }
  if (quoted) throw new Error('INVALID_FILE');
  row.push(value);
  if (row.some(v => v !== '')) rows.push(row);
  if (rows.length > IMPORT_ROWS + 1) throw new Error('ROW_LIMIT');
  return rows;
}
// Bound declared expanded ZIP size before ExcelJS decompresses any worksheet.
export function validateXlsxZip(bytes: Uint8Array) {
  if (bytes.length > IMPORT_BYTES) throw new Error('FILE_LIMIT');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('INVALID_FILE');
  const entries = v.getUint16(end + 10, true),
    start = v.getUint32(end + 16, true);
  if (entries > 100 || entries === 0 || v.getUint16(end + 4, true) !== 0 || v.getUint16(end + 6, true) !== 0)
    throw new Error('FILE_LIMIT');
  let offset = start,
    total = 0;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > end || v.getUint32(offset, true) !== 0x02014b50) throw new Error('INVALID_FILE');
    const size = v.getUint32(offset + 24, true);
    total += size;
    if (total > 8388608 || size === 0xffffffff) throw new Error('FILE_LIMIT');
    const n = v.getUint16(offset + 28, true),
      extra = v.getUint16(offset + 30, true),
      comment = v.getUint16(offset + 32, true);
    if (offset + 46 + n + extra + comment > end) throw new Error('INVALID_FILE');
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + n));
    if (/vbaProject|externalLinks|\.\.\/|^\//i.test(name)) throw new Error('INVALID_FILE');
    offset += 46 + n + extra + comment;
  }
}
export async function readStudentFileDirect(file: File): Promise<string[][]> {
  if (file.size > IMPORT_BYTES) throw new Error('FILE_LIMIT');
  if (file.name.toLowerCase().endsWith('.csv')) return parseCsv(await file.text());
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('INVALID_FILE');
  const bytes = new Uint8Array(await file.arrayBuffer());
  validateXlsxZip(bytes);
  const Excel = await import('exceljs');
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(bytes as unknown as import('exceljs').Buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > IMPORT_ROWS + 1 || sheet.columnCount > 20) throw new Error('ROW_LIMIT');
  const rows: string[][] = [];
  sheet.eachRow({includeEmpty: true}, row => {
    const values: string[] = [];
    for (let i = 1; i <= sheet.columnCount; i++) {
      const v = row.getCell(i).value;
      // Rich text and formula results are read as their text; anything else in a cell is ignored.
      const text =
        v === null || v === undefined
          ? ''
          : typeof v === 'string' || typeof v === 'number'
            ? String(v)
            : typeof v === 'object' && 'richText' in v
              ? v.richText.map(p => p.text).join('')
              : typeof v === 'object' && 'result' in v && v.result !== undefined && v.result !== null
                ? String(v.result)
                : typeof v === 'object' && 'text' in v
                  ? String(v.text)
                  : '';
      values.push(text);
    }
    rows.push(values);
  });
  return rows;
}
