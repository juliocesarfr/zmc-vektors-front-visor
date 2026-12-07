import type OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import BaseVectorLayer from "ol/layer/BaseVector";
import LayerGroup from "ol/layer/Group";
import TileLayer from "ol/layer/Tile";
import TileWMS from "ol/source/TileWMS";
import XYZ from "ol/source/XYZ";
import { createXYZ } from "ol/tilegrid";
import type { FeatureLike } from "ol/Feature";
import type Style from "ol/style/Style";
import { getCenter, getHeight, getWidth, intersects, type Extent } from "ol/extent";
import Circle from "ol/geom/Circle";
import Polygon, { fromCircle } from "ol/geom/Polygon";
import { getPointResolution } from "ol/proj";

export interface ImagenAreaMapa {
  /** JPEG en base64 (`data:image/jpeg;base64,...`). */
  datos: string;
  anchoPx: number;
  altoPx: number;
  /** Metros del terreno que caben en un píxel de la imagen, para calcular la escala del plano. */
  metrosPorPixel: number;
  /** Lo que cubre la imagen, en la proyección del mapa: el recuadro del dibujo, agrandado por un lado si la proporción lo pide. */
  extension: Extent;
  /** La misma imagen sin pasar a texto, para usarla en otro lienzo (la vista 3D). */
  lienzo: HTMLCanvasElement;
  /** Etiqueta de la capa base que se usó al capturar (p. ej. "Ortofoto Iquitos" o "Satelital"). */
  capaBaseUsada?: string;
}

export interface OpcionesCaptura {
  /** Tapa el mapa mientras salta de encuadre; `null` si quien llama ya muestra su propio aviso. */
  textoAviso?: string | null;
  /** Píxeles del lado mayor de la imagen. */
  ladoMayorPx?: number;
  /** Activa temporalmente la ortofoto (o satelital si no cubre el área) para la captura impresa. */
  usarOrtofoto?: boolean;
  /** Enciende la capa de calles de la EPS o, si no tiene, una capa transparente de nombres de calles. */
  activarCalles?: boolean;
  /** Capa WMS de calles de la EPS (si existe) para encenderla temporalmente durante la captura. */
  capaCalles?: BaseLayer;
  /** Factor de aumento temporal para puntos y etiquetas vectoriales (útil en PDF de alta resolución). */
  escalaPuntos?: number;
}

const URL_ETIQUETAS_CALLES =
  "https://mt1.google.com/vt/lyrs=h&scale=2&x={x}&y={y}&z={z}";

// Lado mayor de la imagen: el doble de lo que se ve en un monitor común, para que los rótulos se lean impresos.
const LADO_MAYOR_POR_DEFECTO_PX = 2200;
// Si alguna tesela no responde, `rendercomplete` no llegaría nunca: se usa lo que ya se dibujó.
const MS_ESPERA_MAXIMA = 20000;
const INTENTOS_ENCUADRE = 3;
const TOLERANCIA_CENTRO_PX = 2;
const CALIDAD_JPEG = 0.9;

/**
 * Dibuja el área a buena resolución y la devuelve como imagen. Sale lo seleccionado tal cual, sin marcas:
 * los dibujos de las herramientas (el rectángulo, su relleno) se apagan mientras se toma.
 * Cambia un momento el tamaño y el encuadre del mapa (como el ejemplo de impresión de OpenLayers)
 * y los deja como estaban al terminar.
 * Lanza `SecurityError` si alguna capa no permite leer sus píxeles (le falta `crossOrigin`).
 */
export async function capturarAreaMapa(
  map: OlMap,
  area: Polygon | Circle,
  proporcionAnchoAlto: number,
  opciones: OpcionesCaptura = {},
): Promise<ImagenAreaMapa> {
  const {
    textoAviso = "Generando PDF…",
    ladoMayorPx = LADO_MAYOR_POR_DEFECTO_PX,
    usarOrtofoto = false,
    activarCalles = false,
    capaCalles,
    escalaPuntos = 1,
  } = opciones;
  const capasDibujo = map.getAllLayers().filter((capa) => capa.get("isDrawLayer") && capa.getVisible());
  const contorno = area instanceof Circle ? fromCircle(area, 96) : area;
  const extension = ajustarProporcion(contorno.getExtent(), proporcionAnchoAlto);
  const fondo = usarOrtofoto
    ? activarCapaOrtofoto(map, extension)
    : { restaurar: () => undefined, capaBaseUsada: undefined };
  const restaurarCalles = activarCalles ? activarCapaCalles(map, capaCalles) : () => undefined;
  const restaurarPuntos = escalaPuntos > 1 ? escalarPuntosVectoriales(map, escalaPuntos) : () => undefined;

  const tamanoImagen: [number, number] =
    proporcionAnchoAlto >= 1
      ? [ladoMayorPx, Math.round(ladoMayorPx / proporcionAnchoAlto)]
      : [Math.round(ladoMayorPx * proporcionAnchoAlto), ladoMayorPx];

  const vista = map.getView();
  const tamanoOriginal = map.getSize();
  const centroOriginal = vista.getCenter();
  const resolucionOriginal = vista.getResolution();
  const rotacionOriginal = vista.getRotation();
  const quitarAviso = textoAviso === null ? () => undefined : mostrarAvisoMapa(map, textoAviso);

  try {
    capasDibujo.forEach((capa) => capa.setVisible(false));
    map.setSize(tamanoImagen);
    vista.setRotation(0);
    vista.setCenter(getCenter(extension));
    // `setResolution` y no `fit`: `fit` respeta los saltos de zoom y la imagen no calzaría con la hoja.
    vista.setResolution(getWidth(extension) / tamanoImagen[0]);

    await esperarEncuadre(map, getCenter(extension), tamanoImagen);

    const lienzo = componerCapas(map, tamanoImagen);

    const resolucion = vista.getResolution()!;
    return {
      // En PNG un plano pesaba unos 11 MB dentro del PDF; en JPEG no llega a 1 MB y se ve igual.
      datos: lienzo.toDataURL("image/jpeg", CALIDAD_JPEG),
      anchoPx: lienzo.width,
      altoPx: lienzo.height,
      metrosPorPixel: getPointResolution(vista.getProjection(), resolucion, getCenter(extension), "m"),
      extension,
      lienzo,
      capaBaseUsada: fondo.capaBaseUsada,
    };
  } finally {
    restaurarPuntos();
    restaurarCalles();
    fondo.restaurar();
    capasDibujo.forEach((capa) => capa.setVisible(true));
    map.setSize(tamanoOriginal);
    vista.setRotation(rotacionOriginal);
    vista.setCenter(centroOriginal);
    vista.setResolution(resolucionOriginal);
    // Sin esto el mapa queda con el encuadre de la imagen hasta el siguiente cuadro: un clic en ese momento
    // (por ejemplo, para dibujar otra área) se ubicaba con ese encuadre y el área salía diez veces más chica.
    map.renderSync();
    quitarAviso();
  }
}

/** Proporción ancho/alto del dibujo, acotada para que un dibujo muy angosto no dé una imagen de una tira. */
export function proporcionDelArea(area: Polygon | Circle): number {
  const extension = area.getExtent();
  return Math.min(2.5, Math.max(0.4, getWidth(extension) / (getHeight(extension) || 1)));
}

/** Agranda la extensión por el lado que haga falta para que tenga la proporción de la hoja. */
function ajustarProporcion(extension: number[], proporcionAnchoAlto: number): number[] {
  const [centroX, centroY] = getCenter(extension);
  let ancho = getWidth(extension);
  let alto = getHeight(extension);
  if (ancho / alto > proporcionAnchoAlto) alto = ancho / proporcionAnchoAlto;
  else ancho = alto * proporcionAnchoAlto;
  return [centroX - ancho / 2, centroY - alto / 2, centroX + ancho / 2, centroY + alto / 2];
}

/**
 * Espera a que el mapa termine de dibujar el encuadre pedido. En una prueba la imagen salió de otra zona:
 * `rendercomplete` puede llegar de un cuadro anterior. Por eso, al terminar, se dibuja una vez más con el
 * encuadre actual y se comprueba que el centro pedido caiga en el centro del lienzo; si no, se espera otro cuadro.
 */
async function esperarEncuadre(map: OlMap, centro: number[], [ancho, alto]: [number, number]): Promise<void> {
  for (let intento = 0; intento < INTENTOS_ENCUADRE; intento++) {
    await esperarDibujoCompleto(map);
    map.renderSync();
    const pixel = map.getPixelFromCoordinate(centro);
    if (pixel && Math.abs(pixel[0] - ancho / 2) <= TOLERANCIA_CENTRO_PX && Math.abs(pixel[1] - alto / 2) <= TOLERANCIA_CENTRO_PX) {
      return;
    }
  }
  throw new Error("El mapa no llegó a encuadrar el área para la imagen.");
}

function esperarDibujoCompleto(map: OlMap): Promise<void> {
  return new Promise((resolver) => {
    const temporizador = window.setTimeout(() => {
      map.un("rendercomplete", alTerminar);
      resolver();
    }, MS_ESPERA_MAXIMA);
    const alTerminar = () => {
      window.clearTimeout(temporizador);
      resolver();
    };
    map.once("rendercomplete", alTerminar);
    map.render();
  });
}

/**
 * Prende temporalmente la ortofoto publicada (priorizando "Ortofoto Iquitos" u otra ortofoto
 * que cubra `extension`; si la EPS no tiene ortofoto, usa la capa satelital) y devuelve la
 * función de restauración junto con el nombre de la capa base usada.
 */
function activarCapaOrtofoto(
  map: OlMap,
  extension: Extent,
): { restaurar: () => void; capaBaseUsada?: string } {
  const esCapaOrtofoto = (capa: BaseLayer): boolean => {
    if (capa.get("esOrtofoto")) return true;
    const texto = [capa.get("etiquetaOrtofoto"), capa.get("idOrtofoto"), capa.get("title"), capa.get("name")]
      .filter(Boolean)
      .join(" ");
    return /ortofoto/i.test(texto);
  };

  const capasBase: BaseLayer[] = [];
  const recogerBases = (capa: BaseLayer): void => {
    if (esCapaOrtofoto(capa) || capa.get("tipoFondo")) {
      capasBase.push(capa);
      return;
    }
    if (capa instanceof LayerGroup) {
      capa.getLayers().forEach((hija) => recogerBases(hija));
    }
  };
  map.getLayers().forEach((capa) => recogerBases(capa));
  if (capasBase.length === 0) return { restaurar: () => undefined };

  const estadoPrevio = capasBase.map((capa) => ({ capa, visible: capa.getVisible() }));
  const ortofotos = capasBase.filter(esCapaOrtofoto);
  const etiquetaDe = (capa: BaseLayer): string =>
    String(capa.get("etiquetaOrtofoto") ?? capa.get("title") ?? capa.get("idOrtofoto") ?? "").trim();
  const esIquitos = (capa: BaseLayer): boolean => /iquitos/i.test(etiquetaDe(capa));
  const cubreArea = (capa: BaseLayer): boolean => {
    const extOrto = capa.get("extensionOrtofoto") as Extent | undefined;
    return !extOrto || intersects(extOrto, extension);
  };

  const elegida =
    ortofotos.find((c) => esIquitos(c) && cubreArea(c)) ??
    ortofotos.find(cubreArea) ??
    ortofotos.find(esIquitos) ??
    ortofotos[0] ??
    capasBase.find((c) => c.get("tipoFondo") === "satelital");

  for (const capa of capasBase) {
    capa.setVisible(capa === elegida);
  }

  const capaBaseUsada = elegida
    ? esCapaOrtofoto(elegida)
      ? etiquetaDe(elegida) || "Ortofoto"
      : "Satelital"
    : undefined;

  return {
    capaBaseUsada,
    restaurar: () => {
      for (const { capa, visible } of estadoPrevio) capa.setVisible(visible);
    },
  };
}

/**
 * Enciende la capa WMS de calles de la EPS durante la captura; si la EPS no publica calles
 * (como Iquitos), superpone temporalmente la capa transparente de vías y nombres de calles
 * de Google Hybrid (`lyrs=h`) justo encima del fondo/ortofoto sin lavar la imagen aérea.
 */
function activarCapaCalles(map: OlMap, capaCalles?: BaseLayer): () => void {
  if (capaCalles) {
    const previa = capaCalles.getVisible();
    let formatPrevio: unknown;
    let fuenteWms: TileWMS | null = null;
    if (capaCalles instanceof TileLayer) {
      const fuente = capaCalles.getSource();
      if (fuente instanceof TileWMS) {
        fuenteWms = fuente;
        formatPrevio = fuente.getParams()?.["FORMAT_OPTIONS"];
        fuente.updateParams({ FORMAT_OPTIONS: "dpi:135" });
      }
    }
    capaCalles.setVisible(true);
    return () => {
      if (fuenteWms) fuenteWms.updateParams({ FORMAT_OPTIONS: formatPrevio });
      capaCalles.setVisible(previa);
    };
  }

  // Teselas estándar de 256 px con `scale=2` y `zDirection: -1` (un nivel menos -> rótulos ~1.5-2× nítidos).
  const capaEtiquetasCalles = new TileLayer({
    source: new XYZ({
      url: URL_ETIQUETAS_CALLES,
      crossOrigin: "anonymous",
      tilePixelRatio: 2,
      zDirection: -1,
      tileGrid: createXYZ({ tileSize: 256, maxZoom: 20 }),
    }),
    opacity: 0.9,
  });
  const capas = map.getLayers();
  let indice = 0;
  while (indice < capas.getLength()) {
    const actual = capas.item(indice);
    const esBase = Boolean(
      actual.get("tipoFondo") || actual.get("esOrtofoto") || actual instanceof LayerGroup,
    );
    if (!esBase) break;
    indice++;
  }
  capas.insertAt(indice, capaEtiquetasCalles);
  return () => {
    capas.remove(capaEtiquetasCalles);
  };
}

/**
 * Escala temporalmente los puntos y etiquetas de capas vectoriales (`VectorLayer` / `VectorImageLayer`)
 * y de capas WMS con `SLD_BODY` para que, al renderizar a 2200 px y reducirlo a A4, salgan grandes y legibles.
 */
function escalarPuntosVectoriales(map: OlMap, factor: number): () => void {
  const restauraciones: (() => void)[] = [];
  const envolver = (resultado: Style | Style[] | void): Style | Style[] | void => {
    if (!resultado) return resultado;
    return Array.isArray(resultado)
      ? resultado.map((s) => escalarEstilo(s, factor))
      : escalarEstilo(resultado, factor);
  };

  for (const capa of map.getAllLayers()) {
    if (!capa.getVisible() || capa.get("isDrawLayer")) continue;

    if (capa instanceof BaseVectorLayer) {
      const estiloOriginal = capa.getStyle();
      const funcionEstilo = capa.getStyleFunction();
      if (!funcionEstilo) continue;

      capa.setStyle((feature: FeatureLike, resolution: number) =>
        envolver(funcionEstilo(feature, resolution)),
      );
      restauraciones.push(() => capa.setStyle(estiloOriginal));
      continue;
    }

    if (capa instanceof TileLayer) {
      const fuente = capa.getSource();
      if (fuente instanceof TileWMS) {
        const sldOriginal = fuente.getParams()?.["SLD_BODY"];
        if (typeof sldOriginal === "string" && sldOriginal.trim() !== "") {
          const factorWms = Math.min(2.6, Math.max(1.8, factor * 0.72));
          fuente.updateParams({ SLD_BODY: escalarSld(sldOriginal, factorWms) });
          restauraciones.push(() => fuente.updateParams({ SLD_BODY: sldOriginal }));
        }
      }
    }
  }

  return () => {
    for (const restaurar of restauraciones) restaurar();
  };
}

function escalarSld(sld: string, factor: number): string {
  const escalarNumero = (valor: string, mult = factor) => String(Math.round(Number(valor) * mult * 10) / 10);
  return sld
    .replace(/<Size>(\d+(?:\.\d+)?)<\/Size>/g, (_, n) => `<Size>${escalarNumero(n)}</Size>`)
    .replace(
      /(<CssParameter name="font-size">)(\d+(?:\.\d+)?)(<\/CssParameter>)/g,
      (_, a, n, b) => `${a}${escalarNumero(n)}${b}`,
    )
    .replace(
      /(<CssParameter name="stroke-width">)(\d+(?:\.\d+)?)(<\/CssParameter>)/g,
      (_, a, n, b) => `${a}${escalarNumero(n, Math.min(factor, 2))}${b}`,
    )
    .replace(
      /<DisplacementY>(-?\d+(?:\.\d+)?)<\/DisplacementY>/g,
      (_, n) => `<DisplacementY>${escalarNumero(n)}</DisplacementY>`,
    )
    .replace(
      /<Radius>(\d+(?:\.\d+)?)<\/Radius>/g,
      (_, n) => `<Radius>${escalarNumero(n, Math.min(factor, 1.8))}</Radius>`,
    );
}

function escalarEstilo(estilo: Style, factor: number): Style {
  const copia = estilo.clone();
  const imagen = copia.getImage();
  if (imagen) {
    const escalaActual = imagen.getScale();
    const base = typeof escalaActual === "number" ? escalaActual : 1;
    imagen.setScale(base * factor);
  }
  const texto = copia.getText();
  if (texto) {
    const escalaActual = texto.getScale();
    const base = typeof escalaActual === "number" ? escalaActual : 1;
    texto.setScale(base * factor);
    const offsetY = texto.getOffsetY();
    if (offsetY) texto.setOffsetY(offsetY * factor);
  }
  return copia;
}

/** Junta en un lienzo los lienzos de cada capa, con su opacidad y su posición (ejemplo "export-map" de OpenLayers). */
function componerCapas(map: OlMap, [ancho, alto]: [number, number]): HTMLCanvasElement {
  const lienzo = document.createElement("canvas");
  lienzo.width = ancho;
  lienzo.height = alto;
  const contexto = lienzo.getContext("2d")!;
  contexto.fillStyle = "#ffffff";
  contexto.fillRect(0, 0, ancho, alto);

  const lienzosCapas = map
    .getViewport()!
    .querySelectorAll<HTMLCanvasElement>(".ol-layer canvas, canvas.ol-layer");
  lienzosCapas.forEach((lienzoCapa) => {
    if (lienzoCapa.width === 0) return;
    const contenedor = lienzoCapa.parentNode as HTMLElement;
    const opacidad = contenedor.style.opacity || lienzoCapa.style.opacity;
    contexto.globalAlpha = opacidad === "" ? 1 : Number(opacidad);

    const transformacion = lienzoCapa.style.transform.match(/^matrix\(([^(]*)\)$/);
    const matriz = transformacion
      ? transformacion[1].split(",").map(Number)
      : [
          parseFloat(lienzoCapa.style.width) / lienzoCapa.width,
          0,
          0,
          parseFloat(lienzoCapa.style.height) / lienzoCapa.height,
          0,
          0,
        ];
    contexto.setTransform(matriz[0], matriz[1], matriz[2], matriz[3], matriz[4], matriz[5]);

    const colorFondo = contenedor.style.backgroundColor;
    if (colorFondo) {
      contexto.fillStyle = colorFondo;
      contexto.fillRect(0, 0, lienzoCapa.width, lienzoCapa.height);
    }
    contexto.drawImage(lienzoCapa, 0, 0);
  });
  contexto.globalAlpha = 1;
  contexto.setTransform(1, 0, 0, 1, 0, 0);
  return lienzo;
}

/**
 * Tapa el mapa con un aviso de espera; devuelve con qué quitarlo.
 * Al armar la imagen el mapa salta a otro encuadre: el aviso evita que parezca una falla.
 */
export function mostrarAvisoMapa(map: OlMap, texto: string): () => void {
  const aviso = document.createElement("div");
  aviso.className = "geo-aviso-mapa";
  const icono = document.createElement("i");
  icono.className = "pi pi-spin pi-spinner";
  const mensaje = document.createElement("span");
  mensaje.textContent = texto;
  aviso.append(icono, mensaje);
  map.getViewport()!.appendChild(aviso);
  return () => aviso.remove();
}
