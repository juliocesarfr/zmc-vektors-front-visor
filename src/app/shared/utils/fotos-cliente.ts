import { formatDate } from "@angular/common";
import type { ControlImgService } from "@host/_servicios/procesar-img/control-img.service";
import { firstValueFrom, of } from "rxjs";
import { catchError, timeout } from "rxjs/operators";

import type { ConsultaCapasGisService, FotoGis } from "../../core/gis";
import {
  TIPOS_RECEPCION_FOTOS_CORTE,
  TIPOS_RECEPCION_FOTOS_LECTURA,
} from "../constantes/lecturas";
import { rangoFotosRecientes } from "./fechas.utils";

export interface FotosPredioCliente {
  fachada?: string;
  medidor?: string;
}

const MS_ESPERA_FOTOS = 8000;
const CODIGOS_FOTOS_RESPALDO = [
  ...TIPOS_RECEPCION_FOTOS_LECTURA.map((t) => t.tipo),
  ...TIPOS_RECEPCION_FOTOS_CORTE.map((t) => t.tipo),
  "011", "009", "010", "012", "013", "014", "053",
];

let cacheTiposRecepcion: { tipo: string }[] | null = null;

async function obtenerTiposRecepcion(controlImg: ControlImgService): Promise<{ tipo: string }[]> {
  if (cacheTiposRecepcion) return cacheTiposRecepcion;
  const resp: any = await firstValueFrom(
    controlImg.tiporecepcion_img_x_subsistema().pipe(
      timeout(MS_ESPERA_FOTOS),
      catchError(() => of(null)),
    ),
  );
  const items: any[] = Array.isArray(resp?.data) ? resp.data : [];
  const codigos = new Set<string>(CODIGOS_FOTOS_RESPALDO);
  for (const item of items) {
    const cod = String(item?.codtiporecepcion ?? "").trim();
    if (cod) codigos.add(cod);
  }
  const lista = Array.from(codigos, (tipo) => ({ tipo }));
  if (items.length > 0) cacheTiposRecepcion = lista;
  return lista;
}

function normalizarDataUri(img64: unknown): string | undefined {
  const texto = typeof img64 === "string" ? img64.trim() : "";
  if (!texto) return undefined;
  return texto.startsWith("data:") ? texto : `data:image/jpeg;base64,${texto}`;
}

function clasificarFotos(items: any[]): FotosPredioCliente {
  const validas = items
    .filter((item) => {
      if (!item?.img64) return false;
      if (item.tipoarchivo && String(item.tipoarchivo).toUpperCase() !== "IMG") return false;
      const tipoImg = String(item.tiporecepcionimages ?? "").toUpperCase();
      return !tipoImg.includes("FIRMA");
    })
    .sort((a, b) => String(b.fechareg ?? "").localeCompare(String(a.fechareg ?? "")));

  let fachada: string | undefined;
  let medidor: string | undefined;

  for (const item of validas) {
    const etiqueta = `${item.tiporecepcionimages ?? ""} ${item.observacion ?? ""}`.toLowerCase();
    const codigo = String(item.codtiporecpecion ?? item.codtiporecepcion ?? "").trim();
    const src = normalizarDataUri(item.img64);
    if (!src) continue;

    const esFachada = /fachada|predio|inmueble|frente/.test(etiqueta) || codigo === "011" || codigo === "050";
    const esMedidor =
      /medidor|caja\s*de\s*agua|tapa\s*de\s*la\s*caja|lectura/.test(etiqueta) || codigo === "007";

    if (!fachada && esFachada) fachada = src;
    else if (!medidor && esMedidor) medidor = src;
    if (fachada && medidor) break;
  }

  if (!fachada) {
    const otra = validas.find((item) => {
      const etiqueta = `${item.tiporecepcionimages ?? ""} ${item.observacion ?? ""}`.toLowerCase();
      const codigo = String(item.codtiporecpecion ?? item.codtiporecepcion ?? "").trim();
      const esMedidor =
        /medidor|caja\s*de\s*agua|tapa\s*de\s*la\s*caja|lectura/.test(etiqueta) || codigo === "007";
      const src = normalizarDataUri(item.img64);
      return !!src && !esMedidor && src !== medidor;
    });
    if (otra) fachada = normalizarDataUri(otra.img64);
  }

  return { fachada, medidor };
}

async function consultarRango(
  controlImg: ControlImgService,
  codsuc: string,
  codcliente: number,
  fecha_inicial: string,
  fecha_final: string,
  tiporecepcion: { tipo: string }[],
): Promise<FotosPredioCliente> {
  const resp: any = await firstValueFrom(
    controlImg
      .read_x_tipolistar({
        codsuc,
        codcliente,
        fecha_inicial,
        fecha_final,
        tipoarchivo: "IMG",
        tiporecepcion,
      })
      .pipe(
        timeout(MS_ESPERA_FOTOS),
        catchError(() => of(null)),
      ),
  );
  const data = resp?.mensaje === "EXITO" && Array.isArray(resp?.data) ? resp.data : [];
  return clasificarFotos(data);
}

function clasificarFotosFichaGis(fotos: FotoGis[]): FotosPredioCliente {
  if (!fotos.length) return {};

  const esFachadaExacta = (et: string) => /fachada|predio|inmueble|frente/i.test(et);
  const esPanoramica = (et: string) => /panor[aá]mica/i.test(et);
  const esMedidorExacto = (et: string) => /medidor/i.test(et);
  const esCajaAgua = (et: string) => /tapa.*agua|caja.*agua/i.test(et);

  const fachada =
    fotos.find((f) => esFachadaExacta(f.etiqueta))?.url ??
    fotos.find((f) => esPanoramica(f.etiqueta))?.url;

  const medidor =
    fotos.find((f) => esMedidorExacto(f.etiqueta))?.url ??
    fotos.find((f) => esCajaAgua(f.etiqueta))?.url;

  return {
    fachada:
      fachada ??
      fotos.find((f) => f.url !== medidor && !esMedidorExacto(f.etiqueta) && !esCajaAgua(f.etiqueta))?.url,
    medidor,
  };
}

/**
 * Obtiene las fotos de fachada del predio y del medidor para un cliente.
 * Prioriza las fotos de la ficha catastral (las mismas que muestra el popup);
 * si falta alguna, completa con ControlImgService (reciente y luego histórico).
 */
export async function cargarFotosPredioYMedidor(
  controlImg: ControlImgService,
  codsuc: string,
  codcliente: number | string,
  consulta?: ConsultaCapasGisService,
): Promise<FotosPredioCliente> {
  const textoCliente = String(codcliente ?? "").trim();
  let desdeFicha: FotosPredioCliente = {};

  if (consulta && textoCliente) {
    const fotosGis = await firstValueFrom(
      consulta.fotosDeCliente(textoCliente).pipe(
        timeout(MS_ESPERA_FOTOS),
        catchError(() => of<FotoGis[]>([])),
      ),
    );
    desdeFicha = clasificarFotosFichaGis(fotosGis);
    if (desdeFicha.fachada && desdeFicha.medidor) return desdeFicha;
  }

  const codigoCliente = Number(codcliente);
  const sucursal = String(codsuc ?? "").trim();
  if (!sucursal || !Number.isFinite(codigoCliente) || codigoCliente <= 0) return desdeFicha;

  const tiporecepcion = await obtenerTiposRecepcion(controlImg);
  const reciente = rangoFotosRecientes();
  const fotos = await consultarRango(
    controlImg,
    sucursal,
    codigoCliente,
    reciente.fecha_inicial,
    reciente.fecha_final,
    tiporecepcion,
  );
  const combinadas: FotosPredioCliente = {
    fachada: desdeFicha.fachada ?? fotos.fachada,
    medidor: desdeFicha.medidor ?? fotos.medidor,
  };
  if (combinadas.fachada && combinadas.medidor) return combinadas;

  const hoy = formatDate(new Date(), "yyyy-MM-dd", "en-US");
  const historico = await consultarRango(
    controlImg,
    sucursal,
    codigoCliente,
    "2020-01-01",
    hoy,
    tiporecepcion,
  );
  return {
    fachada: combinadas.fachada ?? historico.fachada,
    medidor: combinadas.medidor ?? historico.medidor,
  };
}
