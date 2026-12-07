import { formatDate } from "@angular/common";
import type { ExcelService } from "@host/_servicios/reportes/excel.service";
import { Workbook, type Borders, type CellValue, type ImagePosition, type Worksheet } from "exceljs";
import * as fs from "file-saver";

import { marcaDeTiempoArchivo } from "./fechas.utils";

const guardarArchivo: (contenido: Blob, nombre: string) => void =
  (fs as any).saveAs ?? (fs as any).default?.saveAs ?? (fs as any).default;

export interface ColumnaListado {
  campo: string;
  titulo: string;
  /** Ancho de la columna en el Excel, en caracteres. */
  anchoExcel: number;
}

export type FilaListado = Record<string, unknown>;

export interface ListadoExcel {
  titulo: string;
  subcabecera: string[];
  nombreArchivo: string;
  columnas: ColumnaListado[];
  filas: FilaListado[];
}

export interface ReporteRegistrosExcel {
  titulo: string;
  subcabecera: string[];
  nombreArchivo: string;
  /** Columnas del listado de la pantalla; código de cliente y sucursal van siempre al inicio. */
  columnas: ColumnaListado[];
  registros: Record<string, unknown>[];
  aFila?: (registro: Record<string, unknown>) => FilaListado;
}

// Lo primero que se necesita para ubicar al cliente en el comercial.
const COLUMNAS_IDENTIFICACION: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "codsuc", titulo: "Sucursal", anchoExcel: 12 },
];

const BORDE_TABLA: Partial<Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

const BORDE_CONTEO: Partial<Borders> = {
  top: { style: "thin", color: { argb: "FFF59E0B" } },
  left: { style: "medium", color: { argb: "FFD97706" } },
  bottom: { style: "thin", color: { argb: "FFF59E0B" } },
  right: { style: "thin", color: { argb: "FFF59E0B" } },
};

const CAMPO_INDICE = "__indice__";

/** Descarga un listado con cabecera amplia para filtros, logo, fecha y usuario. */
export async function descargarListadoExcel(
  excelService: ExcelService,
  listado: ListadoExcel,
): Promise<void> {
  const { titulo, subcabecera, nombreArchivo, columnas, filas } = listado;
  const columnasConIndice: ColumnaListado[] = [
    { campo: CAMPO_INDICE, titulo: "N°", anchoExcel: 7 },
    ...columnas,
  ];
  const workbook = new Workbook();
  workbook.creator = "Sysco - Georreferencia";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Sysco");
  const totalCols = Math.max(1, columnasConIndice.length);
  const colInicio = 2;
  const colFin = colInicio + totalCols - 1;

  sheet.getColumn(1).width = 3;
  columnasConIndice.forEach((col, i) => {
    sheet.getColumn(colInicio + i).width = Math.max(7, col.anchoExcel || 12);
  });

  agregarLogo(workbook, sheet, excelService.imagePath);
  escribirTituloYMetadatos(sheet, titulo, excelService._codusu, colInicio, colFin);

  const filtros = subcabecera
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && !/^(#|n[°º]?)\s*registros\s*:/i.test(s));
  const filaTrasFiltros = escribirFiltros(sheet, filtros, colInicio, colFin, 6);

  const filaConteo = filtros.length > 0 ? filaTrasFiltros + 1 : 6;
  escribirResumenRegistros(sheet, filas.length, filaConteo, colInicio, colFin);

  const filaHeader = filaConteo + 1;
  const headerRow = sheet.getRow(filaHeader);
  headerRow.height = 24;
  columnasConIndice.forEach((col, i) => {
    const cell = headerRow.getCell(colInicio + i);
    cell.value = col.titulo;
    cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF095279" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = BORDE_TABLA;
  });

  filas.forEach((fila, idx) => {
    const row = sheet.getRow(filaHeader + 1 + idx);
    const fondoAlterno = idx % 2 === 1;
    columnasConIndice.forEach((col, cIdx) => {
      const cell = row.getCell(colInicio + cIdx);
      if (col.campo === CAMPO_INDICE) {
        cell.value = idx + 1;
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.font = { bold: true, size: 10, color: { argb: "FF334155" } };
      } else {
        cell.value = formatearValorCelda(fila[col.campo]);
        cell.alignment = { vertical: "middle", wrapText: true };
      }
      cell.border = BORDE_TABLA;
      if (fondoAlterno) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      }
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  guardarArchivo(blob, `${nombreArchivo}${marcaDeTiempoArchivo()}.xlsx`);
}

/** Descarga en Excel los registros indicados anteponiendo código de cliente y sucursal; devuelve cuántos salieron. */
export async function descargarExcelRegistros(
  excelService: ExcelService,
  reporte: ReporteRegistrosExcel,
): Promise<number> {
  if (reporte.registros.length === 0) return 0;

  const camposIdentificacion = new Set(COLUMNAS_IDENTIFICACION.map((columna) => columna.campo));
  await descargarListadoExcel(excelService, {
    titulo: reporte.titulo,
    subcabecera: reporte.subcabecera,
    nombreArchivo: reporte.nombreArchivo,
    columnas: [
      ...COLUMNAS_IDENTIFICACION,
      ...reporte.columnas.filter((columna) => !camposIdentificacion.has(columna.campo)),
    ],
    filas: reporte.registros.map((registro) => reporte.aFila?.(registro) ?? { ...registro }),
  });
  return reporte.registros.length;
}

/** Dirección legible del cliente a partir de los campos que devuelven los SP del padrón. */
export function direccionDe(registro: Record<string, unknown>): string {
  return [registro["descripcioncorta"], registro["descripcioncalle"], registro["nrocalle"]]
    .filter((parte) => parte !== null && parte !== undefined && String(parte).trim() !== "")
    .join(" ");
}

function agregarLogo(workbook: Workbook, sheet: Worksheet, imagePath: string | undefined): void {
  if (!imagePath || !/^data:image\/(png|jpe?g);base64,(?!undefined$|null$).+/i.test(imagePath)) return;
  try {
    const extension = /image\/jpe?g/i.test(imagePath) ? "jpeg" : "png";
    const logoId = workbook.addImage({ base64: imagePath, extension });
    const pos: ImagePosition = { tl: { col: 1.1, row: 1.1 }, ext: { width: 130, height: 48 } };
    sheet.addImage(logoId, pos);
  } catch {
    // Si el logo no es válido, el reporte se genera igual sin imagen.
  }
}

function escribirTituloYMetadatos(
  sheet: Worksheet,
  titulo: string,
  usuario: string | undefined,
  colInicio: number,
  colFin: number,
): void {
  const ahora = new Date();
  const totalCols = colFin - colInicio + 1;
  const colValorMeta = Math.max(colInicio + 1, colFin - 1);
  const colEtiquetaMeta = Math.max(colInicio, colValorMeta - 1);

  if (totalCols >= 6) {
    const colInicioTitulo = colInicio + 2;
    const colFinTitulo = Math.max(colInicioTitulo, colEtiquetaMeta - 1);
    sheet.mergeCells(2, colInicioTitulo, 4, colFinTitulo);
    const titleCell = sheet.getCell(2, colInicioTitulo);
    titleCell.value = titulo;
    titleCell.font = { bold: true, size: 16, color: { argb: "FF095279" } };
    titleCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  } else {
    sheet.mergeCells(4, colInicio, 4, colFin);
    const titleCell = sheet.getCell(4, colInicio);
    titleCell.value = titulo;
    titleCell.font = { bold: true, size: 14, color: { argb: "FF095279" } };
    titleCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }

  const metaFilas: [string, string][] = [
    ["Fecha:", formatDate(ahora, "dd/MM/yyyy", "en-US")],
    ["Hora:", formatDate(ahora, "HH:mm:ss", "en-US")],
    ["Usuario:", String(usuario ?? "").trim() || "-"],
  ];

  metaFilas.forEach(([etiqueta, valor], idx) => {
    const rowNum = 1 + idx;
    const cellLbl = sheet.getCell(rowNum, colEtiquetaMeta);
    cellLbl.value = etiqueta;
    cellLbl.font = { bold: true, size: 10, color: { argb: "FF334155" } };
    cellLbl.alignment = { horizontal: "right", vertical: "middle" };

    if (colValorMeta < colFin) {
      sheet.mergeCells(rowNum, colValorMeta, rowNum, colFin);
    }
    const cellVal = sheet.getCell(rowNum, colValorMeta);
    cellVal.value = valor;
    cellVal.font = { size: 10, color: { argb: "FF1E293B" } };
    cellVal.alignment = { horizontal: "left", vertical: "middle" };
  });
}

function escribirFiltros(
  sheet: Worksheet,
  filtros: string[],
  colInicio: number,
  colFin: number,
  filaInicial: number,
): number {
  const totalCols = colFin - colInicio + 1;
  const porFila = totalCols >= 9 ? 3 : totalCols >= 4 ? 2 : 1;
  let filaActual = filaInicial;

  for (let i = 0; i < filtros.length; i += porFila) {
    const grupo = filtros.slice(i, i + porFila);
    const row = sheet.getRow(filaActual);
    row.height = 21;

    const anchoBase = Math.floor(totalCols / grupo.length);
    let resto = totalCols % grupo.length;
    let cursorCol = colInicio;

    for (const texto of grupo) {
      const span = anchoBase + (resto > 0 ? 1 : 0);
      if (resto > 0) resto--;
      const hastaCol = cursorCol + span - 1;
      if (hastaCol > cursorCol) {
        sheet.mergeCells(filaActual, cursorCol, filaActual, hastaCol);
      }

      const cell = sheet.getCell(filaActual, cursorCol);
      cell.value = aRichTextFiltro(texto);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
      for (let c = cursorCol; c <= hastaCol; c++) {
        sheet.getCell(filaActual, c).border = BORDE_TABLA;
      }
      cursorCol = hastaCol + 1;
    }

    filaActual++;
  }

  return filaActual;
}

function escribirResumenRegistros(
  sheet: Worksheet,
  total: number,
  fila: number,
  colInicio: number,
  colFin: number,
): void {
  const row = sheet.getRow(fila);
  row.height = 23;
  const colFinBadge = Math.min(colFin, colInicio + 2);
  if (colFinBadge > colInicio) {
    sheet.mergeCells(fila, colInicio, fila, colFinBadge);
  }
  const cell = sheet.getCell(fila, colInicio);
  cell.value = {
    richText: [
      { text: "N° Registros: ", font: { bold: true, size: 10.5, color: { argb: "FF92400E" } } },
      { text: String(total), font: { bold: true, size: 11, color: { argb: "FFB45309" } } },
    ],
  };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
  cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
  for (let c = colInicio; c <= colFinBadge; c++) {
    sheet.getCell(fila, c).border = BORDE_CONTEO;
  }
}

function aRichTextFiltro(texto: string): CellValue {
  const idx = texto.indexOf(":");
  if (idx <= 0) {
    return {
      richText: [{ text: texto, font: { bold: true, size: 9.5, color: { argb: "FF095279" } } }],
    };
  }
  return {
    richText: [
      { text: `${texto.slice(0, idx + 1)} `, font: { bold: true, size: 9.5, color: { argb: "FF095279" } } },
      { text: texto.slice(idx + 1).trim() || "-", font: { bold: false, size: 9.5, color: { argb: "FF1E293B" } } },
    ],
  };
}

function formatearValorCelda(valor: unknown): CellValue {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "number" || typeof valor === "boolean") return valor;
  if (valor instanceof Date) return formatDate(valor, "dd/MM/yyyy", "en-US");

  const texto = String(valor);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(texto)) {
    const parsed = new Date(texto.replace(" ", "T"));
    return isNaN(parsed.getTime()) ? texto : formatDate(parsed, "dd/MM/yyyy HH:mm:ss", "en-US");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    const [anio, mes, dia] = texto.split("-");
    return `${dia}/${mes}/${anio}`;
  }
  return texto;
}
