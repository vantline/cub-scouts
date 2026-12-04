/**
 * Excel ファイルの生成（CLAUDE.md 方針7）。
 * ExcelJS は大きいので import('exceljs') で必要になったときだけ読み込む（スマホ用のバンドルに含めない）。
 */
import type { Cell, Sheet } from './workbook';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5EAF5' } } as const;
const THIN = { style: 'thin', color: { argb: 'FFBFBFBF' } } as const;

/** 'YYYY-MM-DD' を Excel の日付（タイムゾーンでずれないよう UTC の 0 時）にする */
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);

export async function createXlsx(sheets: Sheet[]): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, {
      views: [{ state: 'frozen', xSplit: s.frozenCols, ySplit: s.headerRows }],
    });
    s.rows.forEach((cells, r) => {
      const row = ws.getRow(r + 1);
      cells.forEach((value: Cell, c) => {
        const cell = row.getCell(c + 1);
        if (value !== null && typeof value === 'object') {
          cell.value = toDate(value.date);
          cell.numFmt = 'yyyy/m/d';
        } else {
          cell.value = value;
        }
        if (r < s.headerRows) {
          cell.font = { bold: true };
          cell.fill = HEADER_FILL;
          cell.alignment = { vertical: 'middle', wrapText: true };
        }
        if (r < s.headerRows || cells.length > 1) cell.border = { top: THIN, bottom: THIN, left: THIN, right: THIN };
      });
    });
    s.widths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** ブラウザでファイルとして保存させる */
export function downloadFile(data: ArrayBuffer, fileName: string) {
  const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
