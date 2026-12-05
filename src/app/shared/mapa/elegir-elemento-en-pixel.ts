import type OlMap from "ol/Map";
import Overlay from "ol/Overlay";
import { unByKey } from "ol/Observable";
import type Feature from "ol/Feature";
import type BaseLayer from "ol/layer/Base";
import type { Pixel } from "ol/pixel";
import type { Coordinate } from "ol/coordinate";

import { ElementoEnPixel, elementosEnPixel } from "./elemento-bajo-cursor";

// Columnas con que se reconoce a cada cliente o elemento en la lista, en orden de preferencia.
const CAMPOS_CODIGO = ["codcliente", "suministro", "nrosuministro", "codigo", "nroreclamo", "numero"];
const CAMPOS_NOMBRE = ["propietario", "nombre", "titular", "nombres", "razonsocial", "cliente", "descripcion"];
const CAMPOS_DETALLE = ["direccion", "direccionCompleta", "descripcioncalle", "estado", "desestadoser"];

let listaAbierta: { cerrar: () => void } | null = null;

/**
 * El elemento propio bajo el clic. Si hay varios encimados (por ejemplo, varios clientes de un mismo lote),
 * muestra junto al clic una lista para elegir cuál ver.
 * Devuelve el elegido; `undefined` si no hay ninguno; `null` si había varios y se cerró la lista sin elegir.
 */
export function elegirElementoEnPixel(
  map: OlMap,
  pixel: Pixel,
  esCapaPropia: (capa: BaseLayer) => boolean,
  toleranciaPx?: number,
): Promise<ElementoEnPixel | undefined | null> {
  listaAbierta?.cerrar();
  const encontrados = elementosEnPixel(map, pixel, esCapaPropia, toleranciaPx);
  if (!encontrados) return Promise.resolve(undefined);
  const { elementos, capa } = encontrados;
  if (elementos.length === 1) return Promise.resolve({ elemento: elementos[0], capa });

  const sonClientes = elementos.every((elemento) => valorDe(elemento, ["codcliente", "suministro"]) !== "");
  const opciones = elementos.map((elemento, posicion) => ({
    principal: [valorDe(elemento, CAMPOS_CODIGO), valorDe(elemento, CAMPOS_NOMBRE)].filter(Boolean).join(" · ") || `Elemento ${posicion + 1}`,
    detalle: valorDe(elemento, CAMPOS_DETALLE),
    valor: elemento,
  }));
  const encabezado = `${elementos.length} ${sonClientes ? "clientes" : "elementos"} en este punto`;
  return elegirOpcionEnMapa(map, map.getCoordinateFromPixel(pixel), encabezado, opciones).then((elegido) =>
    elegido ? { elemento: elegido, capa } : null,
  );
}

export interface OpcionEnMapa<T> {
  principal: string;
  detalle?: string;
  valor: T;
}

/**
 * Lista flotante junto a `coordenada` para elegir una opción (por ejemplo, uno de los clientes de un lote).
 * Devuelve el valor elegido, o `null` si se cerró sin elegir (×, Escape o clic en otra parte del mapa).
 */
export function elegirOpcionEnMapa<T>(
  map: OlMap,
  coordenada: Coordinate,
  encabezado: string,
  opciones: OpcionEnMapa<T>[],
): Promise<T | null> {
  return new Promise((resolver) => {
    let elegido: T | null = null;
    const lista = abrirLista(map, coordenada, encabezado, opciones, {
      persistente: false,
      alElegir: (valor) => {
        elegido = valor;
      },
      alCerrar: () => resolver(elegido),
    });
    void lista;
  });
}

/**
 * Lista que se queda abierta al costado del punto: cada clic en una fila llama a `alElegir` y la marca como elegida,
 * sin cerrar la lista ni mover el mapa, para pasar de un cliente a otro del mismo lote.
 * Se cierra con ×, Escape o un clic en otra parte del mapa.
 */
export function mostrarListaEnMapa<T>(
  map: OlMap,
  coordenada: Coordinate,
  encabezado: string,
  opciones: OpcionEnMapa<T>[],
  alElegir: (valor: T) => void,
  alCerrar?: () => void,
  elegidaAlAbrir?: number,
): { cerrar: () => void } {
  return abrirLista(map, coordenada, encabezado, opciones, { persistente: true, alElegir, alCerrar, elegidaAlAbrir });
}

const ANCHO_LISTA_PX = 320;
const COLOR_FILA = "#ffffff";
const COLOR_FILA_ENCIMA = "#e0f2fe";
const COLOR_FILA_ELEGIDA = "#1d4ed8";

// La fila elegida se ve a simple vista: fondo azul, letras blancas y un ✓ delante.
function marcarFila(fila: HTMLButtonElement, elegida: boolean): void {
  const principal = fila.querySelector<HTMLElement>(".principal");
  const detalle = fila.querySelector<HTMLElement>(".detalle");
  fila.style.background = elegida ? COLOR_FILA_ELEGIDA : COLOR_FILA;
  fila.style.borderLeft = elegida ? "4px solid #f59e0b" : "4px solid transparent";
  if (principal) {
    principal.style.color = elegida ? "#ffffff" : "#0f172a";
    principal.textContent = (elegida ? "✓ " : "") + principal.textContent!.replace(/^✓ /, "");
  }
  if (detalle) detalle.style.color = elegida ? "#dbeafe" : "#475569";
}

function abrirLista<T>(
  map: OlMap,
  coordenada: Coordinate,
  encabezado: string,
  opciones: OpcionEnMapa<T>[],
  comportamiento: { persistente: boolean; alElegir: (valor: T) => void; alCerrar?: () => void; elegidaAlAbrir?: number },
): { cerrar: () => void } {
  listaAbierta?.cerrar();
  const contenedor = document.createElement("div");
  contenedor.className = "lista-elementos-en-punto";
  Object.assign(contenedor.style, {
    background: "#ffffff",
    border: "1px solid #cbd5e1",
    borderRadius: "10px",
    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.25)",
    width: `${ANCHO_LISTA_PX}px`,
    font: "12px Arial, sans-serif",
    color: "#0f172a",
    overflow: "hidden",
  } as Partial<CSSStyleDeclaration>);

  const cabecera = document.createElement("div");
  Object.assign(cabecera.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "8px 10px",
    background: "#0f3d73",
    color: "#ffffff",
    fontWeight: "700",
  } as Partial<CSSStyleDeclaration>);
  const titulo = document.createElement("span");
  titulo.textContent = encabezado;
  const botonCerrar = document.createElement("button");
  botonCerrar.type = "button";
  botonCerrar.textContent = "×";
  botonCerrar.title = "Cerrar";
  Object.assign(botonCerrar.style, {
    background: "transparent",
    border: "0",
    color: "#ffffff",
    fontSize: "18px",
    lineHeight: "1",
    cursor: "pointer",
  } as Partial<CSSStyleDeclaration>);
  cabecera.append(titulo, botonCerrar);

  const lista = document.createElement("div");
  Object.assign(lista.style, { maxHeight: "260px", overflowY: "auto" } as Partial<CSSStyleDeclaration>);
  let filaElegida: HTMLButtonElement | null = null;
  opciones.forEach((opcion, posicion) => {
    const fila = document.createElement("button");
    fila.type = "button";
    Object.assign(fila.style, {
      display: "block",
      width: "100%",
      textAlign: "left",
      padding: "7px 10px",
      border: "0",
      borderLeft: "4px solid transparent",
      borderTop: posicion === 0 ? "0" : "1px solid #e2e8f0",
      background: COLOR_FILA,
      cursor: "pointer",
    } as Partial<CSSStyleDeclaration>);
    fila.onmouseenter = () => {
      if (fila !== filaElegida) fila.style.background = COLOR_FILA_ENCIMA;
    };
    fila.onmouseleave = () => {
      if (fila !== filaElegida) fila.style.background = COLOR_FILA;
    };
    const principal = document.createElement("div");
    principal.className = "principal";
    principal.style.fontWeight = "700";
    principal.textContent = opcion.principal;
    fila.append(principal);
    if (opcion.detalle) {
      const secundario = document.createElement("div");
      secundario.className = "detalle";
      Object.assign(secundario.style, { color: "#475569", marginTop: "2px" } as Partial<CSSStyleDeclaration>);
      secundario.textContent = opcion.detalle;
      fila.append(secundario);
    }
    fila.onclick = (evento) => {
      evento.stopPropagation();
      comportamiento.alElegir(opcion.valor);
      if (!comportamiento.persistente) {
        terminar();
        return;
      }
      if (filaElegida) marcarFila(filaElegida, false);
      filaElegida = fila;
      marcarFila(fila, true);
    };
    lista.append(fila);
  });
  contenedor.append(cabecera, lista);
  // Que el clic dentro de la lista no llegue al mapa (no debe consultar lo que hay debajo).
  contenedor.addEventListener("pointerdown", (evento) => evento.stopPropagation());

  // Al costado izquierdo del punto, para no tapar el lote ni el recuadro de la derecha; si no entra, a la derecha.
  // Sin desplazamiento automático: el mapa no debe moverse.
  const pixel = map.getPixelFromCoordinate(coordenada);
  const cabeIzquierda = !pixel || pixel[0] > ANCHO_LISTA_PX + 24;
  const ventana = new Overlay({
    element: contenedor,
    position: coordenada,
    positioning: cabeIzquierda ? "top-right" : "top-left",
    offset: cabeIzquierda ? [-16, -12] : [16, -12],
    stopEvent: true,
  });
  map.addOverlay(ventana);

  const alPresionarTecla = (evento: KeyboardEvent) => {
    if (evento.key === "Escape") terminar();
  };
  document.addEventListener("keydown", alPresionarTecla);
  const claves = [map.once("click", () => terminar())];
  botonCerrar.onclick = (evento) => {
    evento.stopPropagation();
    terminar();
  };

  let terminado = false;
  function terminar(): void {
    if (terminado) return;
    terminado = true;
    document.removeEventListener("keydown", alPresionarTecla);
    unByKey(claves);
    map.removeOverlay(ventana);
    if (listaAbierta === abierta) listaAbierta = null;
    comportamiento.alCerrar?.();
  }
  const abierta = { cerrar: () => terminar() };
  listaAbierta = abierta;
  // Al abrir ya queda elegida una (la más cercana al clic): se ve su información sin un clic más.
  const indiceInicial = comportamiento.elegidaAlAbrir;
  if (comportamiento.persistente && indiceInicial !== undefined && opciones[indiceInicial]) {
    (lista.children[indiceInicial] as HTMLButtonElement).click();
  }
  return abierta;
}

function valorDe(elemento: Feature, campos: string[]): string {
  for (const campo of campos) {
    const valor = elemento.get(campo);
    if (valor !== undefined && valor !== null && String(valor).trim() !== "") return String(valor).trim();
  }
  return "";
}
