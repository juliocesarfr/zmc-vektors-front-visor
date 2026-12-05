import type { ExcelService } from "@host/_servicios/reportes/excel.service";

import { ConfigOrigenCoordenada } from "../constantes/coordenadas";
import { extraerCoordenada } from "../mapa/geo.utils";

import { ColumnaListado, FilaListado, descargarExcelRegistros } from "./listado-excel";

const COLUMNA_MOTIVO: ColumnaListado = {
  campo: "motivoSinUbicacion",
  titulo: "Motivo",
  anchoExcel: 48,
};

// La coordenada de un cliente sale de su ficha catastral en el GIS (por su suministro): sin ella no hay punto.
const MOTIVO_SIN_UBICACION =
  "Sin ficha catastral en el GIS con este suministro: revisar el número en la ficha de catastro o levantarla";

export interface ReporteSinCoordenadas {
  titulo: string;
  subcabecera: string[];
  nombreArchivo: string;
  /** Columnas del listado de la pantalla; código de cliente y sucursal van siempre al inicio. */
  columnas: ColumnaListado[];
  registros: Record<string, unknown>[];
  origen: ConfigOrigenCoordenada;
  aFila?: (registro: Record<string, unknown>) => FilaListado;
}

/** Registros que no se pueden pintar en el mapa con ese origen de coordenadas. */
export function registrosSinCoordenadas(
  registros: Record<string, unknown>[],
  origen: ConfigOrigenCoordenada,
): Record<string, unknown>[] {
  return registros.filter((registro) => extraerCoordenada(registro, origen) === null);
}

/** Descarga el Excel de los registros sin coordenadas; devuelve cuántos salieron. */
export function descargarExcelSinCoordenadas(
  excelService: ExcelService,
  reporte: ReporteSinCoordenadas,
): Promise<number> {
  const sinCoordenadas = registrosSinCoordenadas(reporte.registros, reporte.origen);
  return descargarExcelRegistros(excelService, {
    titulo: reporte.titulo,
    subcabecera: reporte.subcabecera,
    nombreArchivo: reporte.nombreArchivo,
    columnas: [COLUMNA_MOTIVO, ...reporte.columnas],
    registros: sinCoordenadas,
    aFila: (registro) => ({
      ...(reporte.aFila?.(registro) ?? { ...registro }),
      motivoSinUbicacion: MOTIVO_SIN_UBICACION,
    }),
  });
}
