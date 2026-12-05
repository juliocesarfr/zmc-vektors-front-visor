import type { ExcelService } from "@host/_servicios/reportes/excel.service";

import { ConfigOrigenCoordenada } from "../constantes/coordenadas";
import { extraerCoordenada } from "../mapa/geo.utils";
import { ColumnaListado, FilaListado, descargarExcelRegistros } from "./listado-excel";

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
    columnas: reporte.columnas,
    registros: sinCoordenadas,
    aFila: reporte.aFila,
  });
}
