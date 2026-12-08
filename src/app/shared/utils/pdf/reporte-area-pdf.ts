import type { ImagenAreaMapa } from "../../mapa/exportar-imagen-mapa";
import { fechaHoraActual } from "../fechas.utils";
import type { ColumnaListado, FilaListado } from "../listado-excel";
import { ESTILO_PDF } from "./estilo-pdf";
import { dibujarBarraEscala, dibujarNorte, textoArea, textoEscala, type RecuadroPdf } from "./plano-pdf";
import { ReportePdf } from "./reporte-pdf";

export interface FichaClienteAreaPdf {
  codcliente: string;
  propietario: string;
  direccion: string;
  nromedidor: string;
  fotoFachada?: string;
  fotoMedidor?: string;
  /** `false` si la EPS no tiene fotos de ficha catastral: la hoja lleva los datos del cliente y el plano grande. */
  conFotos: boolean;
}

export interface CapaActivaPdf {
  nombre: string;
  tipo: "base" | "comercial" | "tecnica" | "vector";
  color?: string;
  forma?: "punto" | "rombo" | "linea" | "area";
}

export interface ItemLeyendaPdf {
  etiqueta: string;
  color: string;
  cantidad?: number;
  rayado?: boolean;
}

export interface ReporteAreaPdf {
  titulo: string;
  subcabecera: string[];
  codigoCatastral?: string;
  nombreArchivo: string;
  columnas: ColumnaListado[];
  /** `null` = la pantalla aún no cargó datos: sale solo el plano. */
  filas: FilaListado[] | null;
  imagen: ImagenAreaMapa;
  areaMetrosCuadrados: number;
  /** Capas visibles/activas en el mapa al momento de imprimir. */
  capasSeleccionadas?: CapaActivaPdf[];
  /** Leyenda de estados/símbolos presentes en el área. */
  leyenda?: ItemLeyendaPdf[];
  tituloLeyenda?: string;
  /** Si se indica, usa el formato de ficha individual con foto de fachada, datos y foto de medidor. */
  cliente?: FichaClienteAreaPdf;
  /** Por defecto `true` en plano de área; `false` en ficha individual de cliente. */
  incluirTabla?: boolean;
  logo?: string;
  usuario?: string;
}

interface ImagenNormalizada {
  datos: string;
  ancho: number;
  alto: number;
}

// Bajo el plano va el resumen y la lista de capas seleccionadas.
const ESPACIO_RESUMEN_MM = 10;
const ESPACIO_RESUMEN_CAPAS_MM = 16;
const ANCHO_HOJA_MM = 297;
const ALTO_HOJA_MM = 210;
const SEPARACION_COLUMNAS_MM = 6;
const ANCHO_COLUMNA_IZQ_MM = 140;
const ANCHO_PANEL_LEYENDA_MM = 66;
const SEPARACION_PANEL_MM = 5;
const ALTO_FICHA_CLIENTE_MM = 23;
const ALTO_FICHA_SIN_FOTOS_MM = 18;
const ALTO_TITULO_FOTO_MM = 5;

/** Plano del área dibujada (tal como se ve el mapa, con capas activas y leyenda) o ficha individual de un cliente. */
export async function descargarReporteArea(datos: ReporteAreaPdf): Promise<void> {
  if (datos.cliente?.conFotos) {
    const [fachadaImg, medidorImg] = await Promise.all([
      normalizarImagenParaPdf(datos.cliente.fotoFachada),
      normalizarImagenParaPdf(datos.cliente.fotoMedidor),
    ]);
    const falloCorsFoto =
      (Boolean(datos.cliente.fotoFachada) && !fachadaImg) ||
      (Boolean(datos.cliente.fotoMedidor) && !medidorImg);

    if (falloCorsFoto) {
      await imprimirFichaHtml(datos, fachadaImg?.datos, medidorImg?.datos);
      return;
    }

    const reporte = await ReportePdf.crear("landscape");
    reporte.cabecera({
      titulo: datos.titulo,
      subcabecera: datos.subcabecera,
      codigoCatastral: datos.codigoCatastral,
      logo: datos.logo,
      usuario: datos.usuario,
    });
    const yInicio = reporte.posicionY;
    const altoDisponible = ALTO_HOJA_MM - ESTILO_PDF.altoPie - yInicio;
    const textoClientes =
      datos.filas === null
        ? "Clientes en el área: no se cargaron datos"
        : `Clientes de la búsqueda en el área: ${datos.filas.length}`;
    await dibujarHojaConFicha(reporte, datos, yInicio, altoDisponible, textoClientes, fachadaImg, medidorImg);
    reporte.guardar(datos.nombreArchivo);
    return;
  }

  const reporte = await ReportePdf.crear("landscape");
  reporte.cabecera({
    titulo: datos.titulo,
    subcabecera: datos.subcabecera,
    codigoCatastral: datos.codigoCatastral,
    logo: datos.logo,
    usuario: datos.usuario,
  });

  let yInicio = reporte.posicionY;
  if (datos.cliente) {
    const { margen } = ESTILO_PDF;
    dibujarDatosCliente(reporte, datos.cliente, margen, yInicio, ANCHO_HOJA_MM - margen * 2, ALTO_FICHA_SIN_FOTOS_MM);
    yInicio += ALTO_FICHA_SIN_FOTOS_MM + 3;
  }
  const altoDisponible = ALTO_HOJA_MM - ESTILO_PDF.altoPie - yInicio;
  const textoClientes =
    datos.filas === null
      ? "Clientes en el área: no se cargaron datos"
      : `Clientes de la búsqueda en el área: ${datos.filas.length}`;

  dibujarPlanoSolo(reporte, datos, yInicio, altoDisponible, textoClientes);

  const incluirTabla = datos.incluirTabla ?? true;
  const filas = datos.filas ?? [];
  if (incluirTabla && filas.length > 0) {
    reporte.nuevaHoja();
    reporte.tabla(datos.columnas, filas, {
      tituloHoja: datos.titulo,
      detalleHoja: `Clientes en el área seleccionada: ${filas.length}`,
      numerarFilas: true,
    });
  }

  reporte.guardar(datos.nombreArchivo);
}

function dibujarPlanoSolo(
  reporte: ReportePdf,
  datos: ReporteAreaPdf,
  yInicio: number,
  altoDisponible: number,
  textoClientes: string,
): void {
  const { margen } = ESTILO_PDF;
  const anchoUtil = ANCHO_HOJA_MM - margen * 2;
  const anchoMapa = anchoUtil - ANCHO_PANEL_LEYENDA_MM - SEPARACION_PANEL_MM;
  const altoMaxPlano = altoDisponible - ESPACIO_RESUMEN_MM;

  const { anchoPx, altoPx } = datos.imagen;
  const escalaPlano = Math.min(anchoMapa / anchoPx, altoMaxPlano / altoPx);
  const anchoDibujo = anchoPx * escalaPlano;
  const altoDibujo = altoPx * escalaPlano;
  const plano: RecuadroPdf = {
    x: margen + (anchoMapa - anchoDibujo) / 2,
    y: yInicio + (altoMaxPlano - altoDibujo) / 2,
    ancho: anchoDibujo,
    alto: altoDibujo,
  };

  reporte.documento.addImage(datos.imagen.datos, "JPEG", plano.x, plano.y, plano.ancho, plano.alto);
  reporte.documento.setDrawColor(...ESTILO_PDF.colores.principal);
  reporte.documento.setLineWidth(0.3);
  reporte.documento.rect(plano.x, plano.y, plano.ancho, plano.alto);

  const metrosPorMilimetro = (datos.imagen.metrosPorPixel * datos.imagen.anchoPx) / plano.ancho;
  dibujarNorte(reporte, plano);
  dibujarBarraEscala(reporte, plano, metrosPorMilimetro);

  const resumen = [
    `Área seleccionada: ${textoArea(datos.areaMetrosCuadrados)}`,
    textoClientes,
    textoEscala(metrosPorMilimetro),
  ].join("      ·      ");
  reporte.fuente("normal", 8.5, ESTILO_PDF.colores.texto);
  reporte.documento.text(resumen, margen, yInicio + altoMaxPlano + 5.5, { maxWidth: anchoMapa });

  const xPanel = margen + anchoMapa + SEPARACION_PANEL_MM;
  dibujarPanelCapasYLeyenda(
    reporte,
    datos.capasSeleccionadas ?? [],
    datos.leyenda ?? [],
    datos.tituloLeyenda ?? "LEYENDA",
    xPanel,
    yInicio,
    ANCHO_PANEL_LEYENDA_MM,
    altoMaxPlano,
  );
}

function dibujarPanelCapasYLeyenda(
  reporte: ReportePdf,
  capas: CapaActivaPdf[],
  leyenda: ItemLeyendaPdf[],
  tituloLeyenda: string,
  x: number,
  y: number,
  ancho: number,
  alto: number,
): void {
  const { documento } = reporte;
  const { principal, texto, textoSuave, borde, blanco } = ESTILO_PDF.colores;

  documento.setFillColor(...blanco);
  documento.setDrawColor(...borde);
  documento.setLineWidth(0.3);
  documento.rect(x, y, ancho, alto, "FD");

  const padX = 3;
  const altoCabecera = 6.2;
  const yLimite = y + alto - 3;
  let cursorY = y;

  // Sección 1: Capas seleccionadas
  documento.setFillColor(...principal);
  documento.rect(x, cursorY, ancho, altoCabecera, "F");
  reporte.fuente("bold", 8, blanco);
  documento.text("CAPAS SELECCIONADAS", x + padX, cursorY + 4.3);
  cursorY += altoCabecera + 3.5;

  if (capas.length === 0) {
    reporte.fuente("normal", 7.5, textoSuave);
    documento.text("Sin capas activas", x + padX, cursorY);
    cursorY += 5;
  } else {
    for (const capa of capas) {
      if (cursorY > yLimite - 14 && leyenda.length > 0) break;
      if (cursorY > yLimite) break;
      dibujarSimboloCapa(documento, x + padX + 2.2, cursorY - 1, capa.forma ?? "area", capa.color ?? "#095279");
      reporte.fuente("normal", 7.6, texto);
      const lineas = documento.splitTextToSize(capa.nombre, ancho - padX * 2 - 7).slice(0, 2);
      documento.text(lineas, x + padX + 6.5, cursorY);
      cursorY += lineas.length * 3.4 + 1.4;
    }
  }

  // Sección 2: Leyenda
  if (cursorY < yLimite - 10) {
    cursorY += 2;
    documento.setFillColor(...principal);
    documento.rect(x, cursorY, ancho, altoCabecera, "F");
    reporte.fuente("bold", 8, blanco);
    documento.text(tituloLeyenda.toUpperCase(), x + padX, cursorY + 4.3);
    cursorY += altoCabecera + 3.5;

    if (leyenda.length === 0) {
      reporte.fuente("normal", 7.5, textoSuave);
      documento.text("Sin registros en el área", x + padX, cursorY);
    } else {
      for (const item of leyenda) {
        if (cursorY > yLimite) break;
        dibujarMuestraLeyenda(documento, x + padX + 2.2, cursorY - 1, item.color, item.rayado);
        const textoCantidad = item.cantidad !== undefined ? String(item.cantidad) : "";
        const anchoCantidad = textoCantidad ? 9 : 0;
        reporte.fuente("normal", 7.5, texto);
        const lineas = documento
          .splitTextToSize(item.etiqueta, ancho - padX * 2 - 7 - anchoCantidad)
          .slice(0, 2);
        documento.text(lineas, x + padX + 6.5, cursorY);
        if (textoCantidad) {
          reporte.fuente("bold", 7.5, principal);
          documento.text(textoCantidad, x + ancho - padX, cursorY, { align: "right" });
        }
        cursorY += lineas.length * 3.4 + 1.6;
      }
    }
  }
}

function dibujarSimboloCapa(
  documento: ReportePdf["documento"],
  cx: number,
  cy: number,
  forma: "punto" | "rombo" | "linea" | "area",
  colorHex: string,
): void {
  const [r, g, b] = hexARgb(colorHex);
  documento.setFillColor(r, g, b);
  documento.setDrawColor(r, g, b);
  if (forma === "punto") {
    documento.circle(cx, cy, 1.35, "F");
  } else if (forma === "linea") {
    documento.setLineWidth(0.9);
    documento.line(cx - 2, cy, cx + 2, cy);
  } else if (forma === "rombo") {
    documento.setLineWidth(0.25);
    documento.triangle(cx, cy - 1.5, cx + 1.5, cy, cx - 1.5, cy, "F");
    documento.triangle(cx, cy + 1.5, cx + 1.5, cy, cx - 1.5, cy, "F");
  } else {
    documento.setLineWidth(0.35);
    documento.rect(cx - 1.6, cy - 1.3, 3.2, 2.6, "FD");
  }
}

function dibujarMuestraLeyenda(
  documento: ReportePdf["documento"],
  cx: number,
  cy: number,
  colorHex: string,
  rayado?: boolean,
): void {
  const [r, g, b] = hexARgb(colorHex);
  documento.setFillColor(r, g, b);
  documento.setDrawColor(71, 85, 105);
  documento.setLineWidth(0.25);
  if (rayado) {
    documento.rect(cx - 1.6, cy - 1.4, 3.2, 2.8, "FD");
    documento.setDrawColor(31, 41, 55);
    documento.line(cx - 1.4, cy + 1.2, cx + 1.4, cy - 1.2);
  } else {
    documento.circle(cx, cy, 1.45, "FD");
  }
}

function hexARgb(hex: string): [number, number, number] {
  const limpio = hex.replace("#", "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(limpio)) {
    return [
      parseInt(limpio.slice(0, 2), 16),
      parseInt(limpio.slice(2, 4), 16),
      parseInt(limpio.slice(4, 6), 16),
    ];
  }
  return [9, 82, 121];
}

function dibujarLineaCapas(
  reporte: ReportePdf,
  capas: CapaActivaPdf[],
  x: number,
  y: number,
  anchoMax: number,
): void {
  const etiqueta = "Capas seleccionadas: ";
  reporte.fuente("bold", 8, ESTILO_PDF.colores.principal);
  reporte.documento.text(etiqueta, x, y);
  const anchoEtiqueta = reporte.documento.getTextWidth(etiqueta);
  reporte.fuente("normal", 8, ESTILO_PDF.colores.texto);
  const textoCapas = capas.map((c) => c.nombre).join(" · ");
  const lineas = reporte.documento.splitTextToSize(textoCapas, Math.max(40, anchoMax - anchoEtiqueta)).slice(0, 2);
  reporte.documento.text(lineas, x + anchoEtiqueta, y);
}

async function dibujarHojaConFicha(
  reporte: ReportePdf,
  datos: ReporteAreaPdf,
  yInicio: number,
  altoDisponible: number,
  textoClientes: string,
  fachadaPrevia?: ImagenNormalizada | null,
  medidorPrevio?: ImagenNormalizada | null,
): Promise<void> {
  const { margen } = ESTILO_PDF;
  const cliente = datos.cliente!;
  const anchoTotal = ANCHO_HOJA_MM - margen * 2;
  const xColDer = margen + ANCHO_COLUMNA_IZQ_MM + SEPARACION_COLUMNAS_MM;
  const anchoColDer = anchoTotal - ANCHO_COLUMNA_IZQ_MM - SEPARACION_COLUMNAS_MM;

  // Columna izquierda: plano del área
  const capas = (datos.capasSeleccionadas ?? []).filter(Boolean);
  const altoMaxPlano = altoDisponible - (capas.length > 0 ? ESPACIO_RESUMEN_CAPAS_MM : ESPACIO_RESUMEN_MM);
  const { anchoPx, altoPx } = datos.imagen;
  const escalaPlano = Math.min(ANCHO_COLUMNA_IZQ_MM / anchoPx, altoMaxPlano / altoPx);
  const plano: RecuadroPdf = {
    x: margen + (ANCHO_COLUMNA_IZQ_MM - anchoPx * escalaPlano) / 2,
    y: yInicio,
    ancho: anchoPx * escalaPlano,
    alto: altoPx * escalaPlano,
  };
  reporte.documento.addImage(datos.imagen.datos, "JPEG", plano.x, plano.y, plano.ancho, plano.alto);
  reporte.documento.setDrawColor(...ESTILO_PDF.colores.principal);
  reporte.documento.setLineWidth(0.3);
  reporte.documento.rect(plano.x, plano.y, plano.ancho, plano.alto);

  const metrosPorMilimetro = (datos.imagen.metrosPorPixel * datos.imagen.anchoPx) / plano.ancho;
  dibujarNorte(reporte, plano);
  dibujarBarraEscala(reporte, plano, metrosPorMilimetro);

  const resumenLinea = [
    `Área: ${textoArea(datos.areaMetrosCuadrados)}`,
    textoClientes,
    textoEscala(metrosPorMilimetro),
  ].join("  ·  ");
  reporte.fuente("normal", 7.8, ESTILO_PDF.colores.texto);
  const lineasResumen = reporte.documento.splitTextToSize(resumenLinea, ANCHO_COLUMNA_IZQ_MM).slice(0, 1);
  reporte.documento.text(lineasResumen, margen, yInicio + altoMaxPlano + 4.5);
  if (capas.length > 0) {
    dibujarLineaCapas(reporte, capas, margen, yInicio + altoMaxPlano + 9, ANCHO_COLUMNA_IZQ_MM);
  }

  // Columna derecha: foto de fachada, datos del cliente y foto de medidor
  const [fachadaImg, medidorImg] = await Promise.all([
    fachadaPrevia !== undefined ? Promise.resolve(fachadaPrevia) : normalizarImagenParaPdf(cliente.fotoFachada),
    medidorPrevio !== undefined ? Promise.resolve(medidorPrevio) : normalizarImagenParaPdf(cliente.fotoMedidor),
  ]);

  const altoRestanteFotos = altoDisponible - ALTO_FICHA_CLIENTE_MM - 5;
  const altoPanelFachada = Math.round(altoRestanteFotos * 0.54);
  const altoPanelMedidor = altoRestanteFotos - altoPanelFachada - 3;

  const yFachada = yInicio;
  dibujarPanelFoto(
    reporte,
    "FOTO FACHADA PREDIO",
    fachadaImg,
    "Sin foto de fachada disponible",
    xColDer,
    yFachada,
    anchoColDer,
    altoPanelFachada,
  );

  const yFicha = yFachada + altoPanelFachada + 2.5;
  dibujarDatosCliente(reporte, cliente, xColDer, yFicha, anchoColDer, ALTO_FICHA_CLIENTE_MM);

  const yMedidor = yFicha + ALTO_FICHA_CLIENTE_MM + 2.5;
  dibujarPanelFoto(
    reporte,
    "FOTO MEDIDOR AGUA",
    medidorImg,
    "Sin foto de medidor disponible",
    xColDer,
    yMedidor,
    anchoColDer,
    altoPanelMedidor,
  );
}

function dibujarPanelFoto(
  reporte: ReportePdf,
  titulo: string,
  imagen: ImagenNormalizada | null,
  textoVacio: string,
  x: number,
  y: number,
  ancho: number,
  alto: number,
): void {
  const { documento } = reporte;
  const { principal, textoSuave, borde, blanco } = ESTILO_PDF.colores;

  reporte.fuente("bold", 8.5, principal);
  documento.text(titulo, x + ancho / 2, y + 3.5, { align: "center" });

  const yMarco = y + ALTO_TITULO_FOTO_MM;
  const altoMarco = Math.max(10, alto - ALTO_TITULO_FOTO_MM);
  documento.setFillColor(...blanco);
  documento.setDrawColor(...borde);
  documento.setLineWidth(0.3);
  documento.rect(x, yMarco, ancho, altoMarco, "FD");

  if (!imagen) {
    reporte.fuente("normal", 8, textoSuave);
    documento.text(textoVacio, x + ancho / 2, yMarco + altoMarco / 2 + 1, { align: "center" });
    return;
  }

  const relleno = 1.5;
  const anchoLibre = ancho - relleno * 2;
  const altoLibre = altoMarco - relleno * 2;
  const escala = Math.min(anchoLibre / imagen.ancho, altoLibre / imagen.alto);
  const w = imagen.ancho * escala;
  const h = imagen.alto * escala;
  documento.addImage(imagen.datos, "JPEG", x + (ancho - w) / 2, yMarco + (altoMarco - h) / 2, w, h);
}

function dibujarDatosCliente(
  reporte: ReportePdf,
  cliente: FichaClienteAreaPdf,
  x: number,
  y: number,
  ancho: number,
  alto: number,
): void {
  const { documento } = reporte;
  const { principal, texto, filaAlterna, borde } = ESTILO_PDF.colores;

  documento.setFillColor(...filaAlterna);
  documento.setDrawColor(...borde);
  documento.setLineWidth(0.3);
  documento.rect(x, y, ancho, alto, "FD");

  const padX = 2.5;
  const mitad = x + ancho * 0.52;
  let cursorY = y + 4.8;

  // Fila 1: Código de cliente y Nro. medidor
  reporte.fuente("bold", 7.8, principal);
  documento.text("Cód. cliente:", x + padX, cursorY);
  reporte.fuente("normal", 7.8, texto);
  documento.text(cliente.codcliente || "-", x + padX + 20, cursorY, { maxWidth: ancho * 0.5 - 22 });

  reporte.fuente("bold", 7.8, principal);
  documento.text("N° Medidor:", mitad, cursorY);
  reporte.fuente("normal", 7.8, texto);
  documento.text(cliente.nromedidor || "-", mitad + 19, cursorY, { maxWidth: ancho * 0.48 - 21 });

  // Fila 2: Propietario
  cursorY += 5.2;
  reporte.fuente("bold", 7.8, principal);
  documento.text("Propietario:", x + padX, cursorY);
  reporte.fuente("normal", 7.8, texto);
  const lineaProp = documento.splitTextToSize(cliente.propietario || "-", ancho - padX * 2 - 19)[0] ?? "-";
  documento.text(lineaProp, x + padX + 19, cursorY);

  // Fila 3: Dirección (permite 2 líneas si es larga)
  cursorY += 5.2;
  reporte.fuente("bold", 7.8, principal);
  documento.text("Dirección:", x + padX, cursorY);
  reporte.fuente("normal", 7.8, texto);
  const lineasDir = documento.splitTextToSize(cliente.direccion || "-", ancho - padX * 2 - 17).slice(0, 2);
  documento.text(lineasDir, x + padX + 17, cursorY);
}

/** Convierte cualquier data URI o URL remota de imagen en JPEG validado para evitar errores en jsPDF. */
async function normalizarImagenParaPdf(src: string | undefined): Promise<ImagenNormalizada | null> {
  if (!src) return null;
  const directo = await cargarImagenEnCanvas(src, /^https?:\/\//i.test(src));
  if (directo) return directo;
  if (!/^https?:\/\//i.test(src)) return null;

  try {
    const resp = await fetch(src, { mode: "cors" });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUri = await new Promise<string | null>((resolver) => {
      const lector = new FileReader();
      lector.onload = () => resolver(typeof lector.result === "string" ? lector.result : null);
      lector.onerror = () => resolver(null);
      lector.readAsDataURL(blob);
    });
    return dataUri ? cargarImagenEnCanvas(dataUri, false) : null;
  } catch {
    return null;
  }
}

function cargarImagenEnCanvas(src: string, conCors: boolean): Promise<ImagenNormalizada | null> {
  return new Promise((resolver) => {
    const img = new Image();
    if (conCors) img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        resolver(null);
        return;
      }
      try {
        const lienzo = document.createElement("canvas");
        lienzo.width = img.naturalWidth;
        lienzo.height = img.naturalHeight;
        const ctx = lienzo.getContext("2d");
        if (!ctx) {
          resolver(null);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, lienzo.width, lienzo.height);
        ctx.drawImage(img, 0, 0);
        resolver({
          datos: lienzo.toDataURL("image/jpeg", 0.85),
          ancho: lienzo.width,
          alto: lienzo.height,
        });
      } catch {
        resolver(null);
      }
    };
    img.onerror = () => resolver(null);
    img.src = src;
  });
}

/**
 * Cuando el servidor de fotos catastrales no envía cabeceras CORS (el canvas de jsPDF no puede
 * leer los píxeles, aunque `<img>` sí las muestra), abre la misma ficha A4 apaisada en un iframe
 * de impresión nativa del navegador para que las fotos salgan completas al imprimir o guardar PDF.
 */
async function imprimirFichaHtml(
  datos: ReporteAreaPdf,
  fachadaDataUri?: string,
  medidorDataUri?: string,
): Promise<void> {
  const cliente = datos.cliente!;
  const srcFachada = fachadaDataUri ?? cliente.fotoFachada ?? "";
  const srcMedidor = medidorDataUri ?? cliente.fotoMedidor ?? "";
  const subcabecera = datos.subcabecera.filter(Boolean).join(" · ");
  const capasTexto = (datos.capasSeleccionadas ?? []).map((c) => c.nombre).filter(Boolean).join(" · ");
  const metrosPorMm = (datos.imagen.metrosPorPixel * datos.imagen.anchoPx) / ANCHO_COLUMNA_IZQ_MM;
  const metrosBarra = elegirEscalaRedonda(metrosPorMm * 32);
  const anchoBarraMm = Math.max(16, Math.min(46, metrosBarra / (metrosPorMm || 1)));
  const etiquetaBarra = metrosBarra >= 1000 ? `${metrosBarra / 1000} km` : `${metrosBarra} m`;
  const resumen = [
    `Área: ${textoArea(datos.areaMetrosCuadrados)}`,
    `Clientes en el área: ${datos.filas?.length ?? 1}`,
    textoEscala(metrosPorMm),
  ].join(" · ");

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escaparHtml(datos.titulo)}</title>
  <style>
    @page { size: A4 landscape; margin: 9mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1e293b; background: #fff; }
    .hoja { width: 100%; height: 190mm; display: flex; flex-direction: column; }
    .cabecera { display: flex; align-items: center; justify-content: space-between; gap: 3mm; border-bottom: 1.5px solid #095279; padding-bottom: 2.5mm; margin-bottom: 3mm; }
    .logo { flex: 0 0 38mm; display: flex; align-items: center; }
    .logo img { max-width: 36mm; max-height: 15mm; object-fit: contain; }
    .centro { flex: 1; text-align: center; padding: 0 2mm; }
    .titulo { font-size: 13pt; font-weight: 700; color: #095279; }
    .sub { font-size: 7.5pt; color: #64748b; margin-top: 1mm; }
    .catastral { font-size: 9pt; font-weight: 700; color: #095279; margin-top: 1.5mm; }
    .meta { flex: 0 0 auto; min-width: 44mm; padding-right: 1mm; text-align: right; font-size: 7.5pt; color: #475569; line-height: 1.45; white-space: nowrap; }
    .cuerpo { flex: 1; min-height: 0; display: grid; grid-template-columns: 140mm 1fr; gap: 5mm; }
    .col-izq { display: flex; flex-direction: column; min-height: 0; }
    .plano-marco { position: relative; flex: 1; min-height: 0; border: 1px solid #095279; overflow: hidden; background: #f8fafc; }
    .plano-marco img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .norte { position: absolute; top: 3mm; right: 3mm; width: 10mm; height: 10mm; border-radius: 50%; background: rgba(255,255,255,0.92); border: 1px solid #095279; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 7pt; font-weight: 700; color: #095279; line-height: 1; }
    .escala { position: absolute; right: 3mm; bottom: 3mm; background: rgba(255,255,255,0.92); border: 0.75px solid #cbd5e1; padding: 1.2mm 2mm; border-radius: 1mm; }
    .escala-labels { display: flex; justify-content: space-between; font-size: 6.5pt; font-weight: 700; color: #0f172a; margin-bottom: 0.8mm; }
    .escala-barra { height: 2mm; display: flex; border: 0.6px solid #095279; }
    .escala-barra span:first-child { flex: 1; background: #095279; }
    .escala-barra span:last-child { flex: 1; background: #fff; }
    .resumen { font-size: 7.5pt; color: #334155; margin-top: 2mm; }
    .capas { font-size: 7.5pt; color: #334155; margin-top: 0.8mm; }
    .capas b { color: #095279; }
    .col-der { display: flex; flex-direction: column; gap: 2.5mm; min-height: 0; }
    .panel-foto { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .panel-foto.fachada { flex: 1.25; }
    .titulo-foto { text-align: center; font-size: 8.5pt; font-weight: 700; color: #095279; letter-spacing: 0.3px; margin-bottom: 1mm; }
    .marco-foto { flex: 1; min-height: 0; border: 1px solid #cbd5e1; border-radius: 1mm; background: #f8fafc; display: flex; align-items: center; justify-content: center; padding: 1.5mm; overflow: hidden; }
    .marco-foto img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .vacio { font-size: 8pt; color: #94a3b8; }
    .ficha { background: #f1f5f9; border: 1px solid #cbd5e1; border-left: 3px solid #095279; border-radius: 1mm; padding: 2.2mm 3mm; font-size: 7.8pt; line-height: 1.5; }
    .ficha-fila { display: flex; gap: 4mm; }
    .ficha-fila > div { flex: 1; }
    .ficha b { color: #095279; }
  </style>
</head>
<body>
  <div class="hoja">
    <div class="cabecera">
      <div class="logo">${datos.logo ? `<img src="${escaparHtml(datos.logo)}" alt="Logo" />` : ""}</div>
      <div class="centro">
        <div class="titulo">${escaparHtml(datos.titulo)}</div>
        ${subcabecera ? `<div class="sub">${escaparHtml(subcabecera)}</div>` : ""}
        ${datos.codigoCatastral ? `<div class="catastral">${escaparHtml(datos.codigoCatastral)}</div>` : ""}
      </div>
      <div class="meta">
        <div>Fecha: ${escaparHtml(fechaHoraActual())}</div>
        ${datos.usuario ? `<div>Usuario: ${escaparHtml(datos.usuario)}</div>` : ""}
      </div>
    </div>
    <div class="cuerpo">
      <div class="col-izq">
        <div class="plano-marco">
          <img src="${datos.imagen.datos}" alt="Plano" />
          <div class="norte">▲<span>N</span></div>
          <div class="escala" style="width:${anchoBarraMm.toFixed(1)}mm">
            <div class="escala-labels"><span>0</span><span>${escaparHtml(etiquetaBarra)}</span></div>
            <div class="escala-barra"><span></span><span></span></div>
          </div>
        </div>
        <div class="resumen">${escaparHtml(resumen)}</div>
        ${capasTexto ? `<div class="capas"><b>Capas seleccionadas:</b> ${escaparHtml(capasTexto)}</div>` : ""}
      </div>
      <div class="col-der">
        <div class="panel-foto fachada">
          <div class="titulo-foto">FOTO FACHADA PREDIO</div>
          <div class="marco-foto">
            ${srcFachada ? `<img src="${escaparHtml(srcFachada)}" alt="Fachada del predio" />` : `<span class="vacio">Sin foto de fachada disponible</span>`}
          </div>
        </div>
        <div class="ficha">
          <div class="ficha-fila">
            <div><b>Cód. cliente:</b> ${escaparHtml(cliente.codcliente || "-")}</div>
            <div><b>N° Medidor:</b> ${escaparHtml(cliente.nromedidor || "-")}</div>
          </div>
          <div><b>Propietario:</b> ${escaparHtml(cliente.propietario || "-")}</div>
          <div><b>Dirección:</b> ${escaparHtml(cliente.direccion || "-")}</div>
        </div>
        <div class="panel-foto">
          <div class="titulo-foto">FOTO MEDIDOR AGUA</div>
          <div class="marco-foto">
            ${srcMedidor ? `<img src="${escaparHtml(srcMedidor)}" alt="Medidor de agua" />` : `<span class="vacio">Sin foto de medidor disponible</span>`}
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const imagenes = Array.from(doc.querySelectorAll("img"));
  await Promise.race([
    Promise.all(
      imagenes.map(
        (img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              }),
      ),
    ),
    new Promise<void>((res) => window.setTimeout(res, 6000)),
  ]);

  const limpiar = () => window.setTimeout(() => iframe.remove(), 1000);
  iframe.contentWindow.onafterprint = limpiar;
  iframe.contentWindow.focus();
  iframe.contentWindow.print();
  window.setTimeout(() => iframe.remove(), 60000);
}

function elegirEscalaRedonda(objetivoMetros: number): number {
  const opciones = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  return opciones.find((v) => v >= objetivoMetros) ?? 2000;
}

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
