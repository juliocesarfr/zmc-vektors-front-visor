import type OlMap from "ol/Map";
import Polygon, { fromCircle, fromExtent } from "ol/geom/Polygon";
import Circle from "ol/geom/Circle";
import { getArea } from "ol/sphere";
import type Geometry from "ol/geom/Geometry";
import type { Coordinate } from "ol/coordinate";
import { buffer, getHeight, getWidth, intersects, type Extent } from "ol/extent";
import { firstValueFrom, of, type Subscription } from "rxjs";
import { getCenter } from "ol/extent";
import { get as obtenerProyeccion, getPointResolution } from "ol/proj";
import { switchMap } from "rxjs/operators";
import type { ExcelService } from "@host/_servicios/reportes/excel.service";
import VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";

import type {
  CapaConsultable,
  ConsultaCapasGisService,
  ElementoGis,
  GisConfigService,
} from "../../core/gis";
import type { ConfigOrigenCoordenada } from "../constantes/coordenadas";
import { agregarHerramientasMapa } from "./herramientas-medicion";
import { InteraccionGis } from "./interaccion-gis";
import { AccionDibujo, MenuDibujos } from "./menu-dibujos";
import { PredioBuscado } from "./predio-buscado";
import { CalleBuscada } from "./calle-buscada";
import { extraerCoordenada, registrosDentroDeArea } from "./geo.utils";
import { PuntosEnArea } from "./puntos-en-area";
import { RotacionMapa } from "./rotacion-mapa";
import { capturarAreaMapa, mostrarAvisoMapa, proporcionDelArea } from "./exportar-imagen-mapa";
import { construirTerreno } from "./vista-3d/terreno";
import { Ventana3d } from "./vista-3d/ventana-3d";
import { descargarExcelSinCoordenadas } from "../utils/sin-coordenadas-excel";
import {
  ColumnaListado,
  FilaListado,
  descargarExcelRegistros,
  descargarListadoExcel,
  direccionDe,
} from "../utils/listado-excel";
import { cargarFotosPredioYMedidor, type FotosPredioCliente } from "../utils/fotos-cliente";
import {
  descargarReporteArea,
  type CapaActivaPdf,
  type FichaClienteAreaPdf,
  type ItemLeyendaPdf,
} from "../utils/pdf/reporte-area-pdf";
import { estadoServicioDe } from "../constantes/estados-servicio";
import { colorPorEstadoLectura } from "../constantes/colores-mapa";

/** Dibujos que encierran un área y por eso tienen listado de clientes; la regla solo mide. */
type AreaDibujada = Polygon | Circle;

function esAreaDibujada(dibujo: Geometry | undefined): dibujo is AreaDibujada {
  return dibujo instanceof Polygon || dibujo instanceof Circle;
}

const TITULO_LISTADO = "Clientes en el área seleccionada";
// Ancho / alto del plano en la ficha impresa del cliente: al lado de las fotos o, sin ellas, casi toda la hoja.
const PROPORCION_PLANO_CON_FOTOS = 140 / 146;
const PROPORCION_PLANO_SIN_FOTOS = 1.55;
// Dos clics casi en el mismo punto dan un área sin tamaño: no hay nada que imprimir.
const LADO_MINIMO_AREA_PX = 5;
// Al caminar el suelo se ve de cerca: la imagen va al doble que la del PDF. 4096 lo aceptan todas las tarjetas de video.
const LADO_MAYOR_IMAGEN_3D_PX = 4096;

// Deben coincidir con el alto de `.tabla-seleccion` (38 %, mínimo 220 px).
const PROPORCION_ALTO_TABLA = 0.38;
const ALTO_MINIMO_TABLA_PX = 220;
// La izquierda deja libre el panel de capas y la derecha el popup del cliente.
const MARGENES_LATERALES_PX = [380, 420];
const ANCHO_MINIMO_MARGEN_LATERAL_PX = 1100;
// Cerca para reconocer la manzana, sin llegar al zoom en que el mapa base se ve borroso.
const ZOOM_MAXIMO_ENCUADRE = 19;
// Umbrales en metros para detectar cuando el área dibujada corresponde a un solo cliente.
const DISTANCIA_MAX_AREA_CLIENTE_M = 120;
const DISTANCIA_PROXIMIDAD_CLIENTE_M = 25;
const RADIO_PLANO_CLIENTE_M = 35;

export interface ListadoMapaGis {
  columnas: ColumnaListado[];
  /** Encabeza el Excel, por ejemplo "CONTROL DE DIGITACIÓN". */
  tituloReporte: string;
  nombreArchivo: string;
  origen: ConfigOrigenCoordenada;
  /** Registros cargados en la pantalla; el listado se arma con los que caen en el área. */
  registros: () => Record<string, unknown>[];
  aFila?: (registro: Record<string, unknown>) => FilaListado;
  subcabecera: () => string[];
  excelService: ExcelService;
}

export interface OpcionesControladorMapaGis {
  consulta: ConsultaCapasGisService;
  gis: GisConfigService;
  /** Capas comerciales WMS de la pantalla (lotes, calles…) que se consultan al hacer clic. */
  capasComerciales: () => CapaConsultable[];
  /** Capas técnicas del panel de capas: además de consultarse, cambian el cursor al pasar encima. */
  capasTecnicas: () => CapaConsultable[];
  avisar: (detalle: string) => void;
  /** Notificación opcional cuando una consulta GIS responde con elementos en un punto */
  alConsultarElemento?: (elementos: ElementoGis[], coordenada?: Coordinate) => void;
  /** Sin listado la pantalla no tiene herramientas de dibujo. */
  listado?: ListadoMapaGis;
  /** Acciones adicionales en el menú contextual del dibujo (clic derecho sobre polígono o círculo). */
  accionesExtraDibujo?: (dibujo: Geometry) => AccionDibujo[];
}

/**
 * Todo lo que el mapa de una pantalla hace con el GIS: consultar lo que hay bajo el clic,
 * marcar el predio del cliente buscado y listar en tabla o Excel los clientes de un área
 * dibujada. Las pantallas solo conectan su clic, su buscador y sus registros.
 */
export class ControladorMapaGis {
  /** Respuesta de la consulta GIS; el popup se muestra mientras tenga elementos. */
  elementosGis: ElementoGis[] = [];
  /** `null` = no hay área listada y la tabla está cerrada. */
  filasListado: FilaListado[] | null = null;
  subcabeceraListado: string[] = [];
  estaGenerandoPdf = false;
  estaPreparando3d = false;
  readonly tituloListado = TITULO_LISTADO;

  private readonly interaccion: InteraccionGis;
  private readonly predio: PredioBuscado;
  private readonly puntosEnArea: PuntosEnArea;
  private readonly calle: CalleBuscada;
  private readonly rotacion: RotacionMapa;
  private busquedaCalle?: Subscription;
  private readonly menuDibujos?: MenuDibujos;
  private busquedaPredio?: Subscription;
  /** Dibujo cuyo listado está en la tabla, para descartarlo si se borra ese dibujo. */
  private dibujoListado?: Geometry;
  private ventana3d?: Ventana3d;

  constructor(
    private readonly map: OlMap,
    private readonly opciones: OpcionesControladorMapaGis,
  ) {
    const { consulta, gis, listado } = opciones;

    if (listado) {
      agregarHerramientasMapa(
        map,
        (dibujo) => {
          if (esAreaDibujada(dibujo)) this.mostrarListadoDe(dibujo);
        },
        undefined,
        () => this.descartarListado(),
        (area) => {
          if (esAreaDibujada(area)) this.descargarPdfDe(area);
        },
        this.puedeVer3d
          ? (area) => {
              if (esAreaDibujada(area)) this.verEn3d(area);
            }
          : undefined,
      );
      this.menuDibujos = new MenuDibujos(
        map,
        (dibujo) => this.accionesDeDibujo(dibujo.getGeometry()),
        (dibujo) => {
          if (dibujo.getGeometry() === this.dibujoListado) this.descartarListado();
        },
      );
    }

    this.interaccion = new InteraccionGis(map, consulta, {
      capasConsultables: () => [...opciones.capasTecnicas(), ...opciones.capasComerciales()],
      capasConCursor: opciones.capasTecnicas,
      etiquetaCapa: (rol) => gis.etiquetaCapa(rol),
      alResponder: (elementos) => {
        this.elementosGis = elementos;
        opciones.alConsultarElemento?.(elementos);
      },
      hayDibujoConListadoEn: (pixel) =>
        esAreaDibujada(this.menuDibujos?.dibujoEn(pixel)?.getGeometry()),
    });
    this.predio = new PredioBuscado(map);
    this.puntosEnArea = new PuntosEnArea(map);
    this.calle = new CalleBuscada(map);
    this.rotacion = new RotacionMapa(map, !!listado);
  }

  get capaPredio(): VectorLayer<VectorSource> {
    return this.predio.capaVector;
  }

  get columnasListado(): ColumnaListado[] {
    return this.opciones.listado?.columnas ?? [];
  }

  get tituloExcelListado(): string {
    return `${this.opciones.listado?.tituloReporte ?? ""} - ${TITULO_LISTADO.toUpperCase()}`;
  }

  get nombreArchivoListado(): string {
    return this.opciones.listado?.nombreArchivo ?? "clientes_area_";
  }

  // ---------- Consulta GIS ----------

  /** Clic en el mapa donde no hay un punto de la pantalla: se pregunta a GeoServer. */
  consultarPunto(coordenada: Coordinate): void {
    this.elementosGis = [];
    this.interaccion.consultar(coordenada);
  }

  cerrarPopupGis(): void {
    this.elementosGis = [];
    this.interaccion.cancelar();
    this.puntosEnArea.quitar();
  }

  // ---------- Usuarios dentro de un área consultada (sector, manzana…) ----------

  /** La pantalla carga sus clientes con «Filtrar datos» (Catastro, Micromedición…): el área usa esos. */
  get cargaClientesConFiltro(): boolean {
    return !!this.opciones.listado;
  }

  /**
   * Clientes cargados en la pantalla (con «Filtrar datos») que caen dentro de `area`, con su ubicación.
   * `null` si la pantalla no tiene clientes cargados: entonces se usan los usuarios de GeoServer.
   */
  clientesCargadosEn(area: Geometry): { filas: FilaListado[]; coordenadas: Coordinate[] } | null {
    const listado = this.opciones.listado;
    if (!listado || !this.hayRegistros()) return null;
    const filas: FilaListado[] = [];
    const coordenadas: Coordinate[] = [];
    for (const registro of listado.registros()) {
      const coordenada = extraerCoordenada(registro, listado.origen);
      if (!coordenada || !area.intersectsCoordinate(coordenada)) continue;
      filas.push(listado.aFila ? listado.aFila(registro) : registro);
      coordenadas.push(coordenada);
    }
    return { filas, coordenadas };
  }

  /** Excel de los clientes cargados dentro del área, con las mismas columnas que el listado de la pantalla. */
  descargarClientesCargados(filas: FilaListado[], titulo: string, detalle: string): Promise<void> {
    const listado = this.opciones.listado!;
    return descargarListadoExcel(listado.excelService, {
      titulo: `${listado.tituloReporte} - ${titulo}`,
      subcabecera: [...listado.subcabecera(), detalle],
      nombreArchivo: listado.nombreArchivo,
      columnas: listado.columnas,
      filas,
    });
  }

  mostrarPuntosEnArea(coordenadas: Coordinate[]): void {
    this.puntosEnArea.mostrar(coordenadas);
  }

  quitarPuntosEnArea(): void {
    this.puntosEnArea.quitar();
  }

  resaltarElementoGis(elemento: ElementoGis): void {
    this.interaccion.resaltar(elemento);
  }

  // ---------- Predio del cliente buscado ----------

  /**
   * Pinta el lote del cliente buscado y lo encuadra de cerca, en la parte del mapa que queda libre.
   * Si la EPS no guarda el código de cliente en sus lotes, se usa el lote donde cae `puntoCliente`.
   */
  marcarPredio(codcliente: string, puntoCliente?: Coordinate, sinMedidor = false): void {
    this.quitarPredio();
    const { consulta, gis } = this.opciones;
    this.busquedaPredio = consulta
      .buscarPredioDeCliente(codcliente, gis.proyeccionMapa)
      .pipe(
        switchMap((geometria) =>
          geometria || !puntoCliente
            ? of(geometria)
            : consulta.buscarPredioEnPunto(puntoCliente, gis.proyeccionMapa),
        ),
      )
      .subscribe((geometria) => {
        if (!geometria) return;
        this.predio.mostrar(geometria, codcliente, sinMedidor);
        this.predio.encuadrar();
      });
  }

  /** Marca un lote ya conocido (el que el usuario clicó) para un cliente, sin buscarlo ni mover el mapa. */
  marcarLoteSinMover(geometria: Geometry, codcliente: string, sinMedidor = false): void {
    this.quitarPredio();
    this.predio.mostrar(geometria, codcliente, sinMedidor);
  }

  actualizarPredioSinMedidor(sinMedidor: boolean): void {
    this.predio.actualizarSinMedidor(sinMedidor);
  }

  /**
   * Pinta la calle buscada y la encuadra de cerca, en la parte del mapa que queda libre.
   * `alNoEncontrar` corre si la EPS no la publica o GeoServer no la tiene, para que la pantalla encuadre otra cosa.
   * Si se indica `zonaReferencia` (extensión de los clientes de la sucursal), solo pinta los tramos de esa zona
   * para no resaltar calles homónimas de otras sucursales.
   */
  marcarCalle(
    nombre: string,
    alNoEncontrar?: () => void,
    encuadrar = true,
    zonaReferencia?: Extent,
  ): void {
    this.quitarCalle();
    this.busquedaCalle = this.opciones.consulta
      .buscarCalle(nombre, this.opciones.gis.proyeccionMapa)
      .subscribe((tramos) => {
        const tramosFiltrados = zonaReferencia
          ? this.filtrarTramosEnZona(tramos, zonaReferencia)
          : tramos;
        this.calle.mostrar(tramosFiltrados);
        const extension = this.calle.extension();
        if (extension) {
          if (encuadrar) this.encuadrarEnZonaLibre(extension);
        } else {
          alNoEncontrar?.();
        }
      });
  }

  private filtrarTramosEnZona(tramos: Geometry[], zona: Extent): Geometry[] {
    const enGrados = obtenerProyeccion(this.opciones.gis.proyeccionMapa)?.getUnits() === "degrees";
    const margen = enGrados ? 0.004 : 400;
    const zonaAmpliada = buffer(zona, margen);
    return tramos.filter((tramo) => intersects(tramo.getExtent(), zonaAmpliada));
  }

  quitarCalle(): void {
    this.busquedaCalle?.unsubscribe();
    this.calle.limpiar();
  }

  quitarPredio(): void {
    this.busquedaPredio?.unsubscribe();
    this.predio.limpiar();
  }

  /** Desmarca el lote consultado con un clic y el predio buscado: al descargar las capas no queda nada resaltado. */
  quitarSeleccion(): void {
    this.cerrarPopupGis();
    this.quitarPredio();
  }

  // ---------- Listado del área dibujada ----------

  descartarListado(): void {
    this.filasListado = null;
    this.dibujoListado = undefined;
  }

  /** Vuelve a proyectar el listado abierto tras completar datos en segundo plano. */
  refrescarListado(): void {
    if (this.dibujoListado && esAreaDibujada(this.dibujoListado)) {
      this.filasListado = this.clientesEnArea(this.dibujoListado);
    }
  }

  /**
   * Encuadra en la parte del mapa que no tapan el panel de capas, el popup del cliente
   * ni la tabla, para que el área dibujada o el cliente elegido queden a la vista.
   */
  encuadrarEnZonaLibre(extension: Extent): void {
    const [anchoMapa, altoMapa] = this.map.getSize() ?? [0, 0];
    const altoTabla = this.filasListado
      ? Math.max(ALTO_MINIMO_TABLA_PX, altoMapa * PROPORCION_ALTO_TABLA) + 80
      : 80;
    // En pantallas angostas la tabla y el popup ocupan todo el ancho: solo se reserva el alto.
    const [izquierda, derecha] =
      anchoMapa >= ANCHO_MINIMO_MARGEN_LATERAL_PX ? MARGENES_LATERALES_PX : [20, 20];
    this.map.getView().fit(extension, {
      duration: 600,
      maxZoom: ZOOM_MAXIMO_ENCUADRE,
      padding: [80, derecha, altoTabla, izquierda],
    });
  }

  /** La vista 3D arma el relieve con las curvas de nivel: solo la tienen las EPS que las publican. */
  get puedeVer3d(): boolean {
    return this.opciones.gis.tieneCapa("curvasNivel");
  }

  /** Vista 3D del área cuyo listado está en la tabla. */
  verListadoEn3d(): Promise<void> {
    if (!this.dibujoListado || !esAreaDibujada(this.dibujoListado)) return Promise.resolve();
    return this.verEn3d(this.dibujoListado);
  }

  destruir(): void {
    this.ventana3d?.cerrar();
    this.quitarPredio();
    this.quitarCalle();
    this.calle.destruir();
    this.rotacion.destruir();
    this.interaccion.destruir();
    this.menuDibujos?.destruir();
    this.predio.destruir();
  }

  private hayRegistros(): boolean {
    return (this.opciones.listado?.registros().length ?? 0) > 0;
  }

  private clientesEnArea(area: AreaDibujada): FilaListado[] {
    const listado = this.opciones.listado;
    if (!listado) return [];
    const dentro = registrosDentroDeArea(listado.registros(), area, listado.origen);
    return listado.aFila ? dentro.map(listado.aFila) : dentro;
  }

  private avisarSinRegistros(): void {
    this.opciones.avisar(
      "Primero cargue los datos con «Filtrar datos» para listar los clientes del dibujo.",
    );
  }

  private mostrarListadoDe(area: AreaDibujada): void {
    if (!this.hayRegistros()) {
      this.avisarSinRegistros();
      return;
    }
    this.dibujoListado = area;
    this.subcabeceraListado = this.opciones.listado!.subcabecera();
    this.filasListado = this.clientesEnArea(area);
    this.encuadrarEnZonaLibre(area.getExtent());
  }

  /** Excel de los registros cargados que no se pintan por no tener coordenadas; devuelve cuántos salieron. */
  descargarSinCoordenadas(): Promise<number> {
    const listado = this.opciones.listado;
    if (!listado) return Promise.resolve(0);
    return descargarExcelSinCoordenadas(listado.excelService, {
      titulo: `${listado.tituloReporte} - SIN COORDENADAS`,
      subcabecera: listado.subcabecera(),
      nombreArchivo: `${listado.nombreArchivo.replace(/area_$/, "")}sin_coordenadas_`,
      columnas: listado.columnas,
      registros: listado.registros(),
      origen: listado.origen,
      aFila: listado.aFila,
    });
  }

  /** Excel de todos los registros cargados en la pantalla; devuelve cuántos salieron. */
  descargarTodos(): Promise<number> {
    const listado = this.opciones.listado;
    if (!listado) return Promise.resolve(0);
    return descargarExcelRegistros(listado.excelService, {
      titulo: listado.tituloReporte,
      subcabecera: listado.subcabecera(),
      nombreArchivo: listado.nombreArchivo.replace(/area_$/, ""),
      columnas: listado.columnas,
      registros: listado.registros(),
      aFila: listado.aFila,
    });
  }

  private async descargarExcelDe(area: AreaDibujada): Promise<void> {
    const listado = this.opciones.listado!;
    const filas = this.clientesEnArea(area);
    if (filas.length === 0) return;
    await descargarListadoExcel(listado.excelService, {
      titulo: this.tituloExcelListado,
      subcabecera: listado.subcabecera(),
      nombreArchivo: listado.nombreArchivo,
      columnas: listado.columnas,
      filas,
    });
  }

  /** PDF del área cuyo listado está en la tabla, con las filas que deja ver el filtro de la tabla. */
  descargarPdfListado(filas: FilaListado[]): Promise<void> {
    if (!this.dibujoListado || !esAreaDibujada(this.dibujoListado)) return Promise.resolve();
    return this.descargarPdfDe(this.dibujoListado, filas);
  }

  /** Imprime el formato ficha individual de un cliente (plano centrado en el predio, tal como se ve el mapa, + fotos y datos). */
  async descargarPdfCliente(
    registro: Record<string, unknown>,
    coordenada?: Coordinate,
  ): Promise<void> {
    const listado = this.opciones.listado;
    if (!listado || this.estaGenerandoPdf || !registro) return;

    const coord = coordenada ?? extraerCoordenada(registro, listado.origen);
    if (!coord) {
      this.opciones.avisar("El cliente no tiene coordenadas para generar el plano.");
      return;
    }

    const proyeccion = this.map.getView().getProjection();
    const metrosPorUnidad = getPointResolution(proyeccion, 1, coord, "m") || 1;
    const delta = RADIO_PLANO_CLIENTE_M / metrosPorUnidad;
    const area = fromExtent([coord[0] - delta, coord[1] - delta, coord[0] + delta, coord[1] + delta]);
    const fila = listado.aFila ? listado.aFila(registro) : { ...registro };

    await this.generarPdf(area, [fila], fila);
  }

  /**
   * Plano del área con el fondo y las capas que están encendidas en el mapa.
   * Si por distancia y contenido corresponde a un solo cliente, usa el formato de ficha individual.
   */
  private async descargarPdfDe(area: AreaDibujada, filas?: FilaListado[]): Promise<void> {
    const listado = this.opciones.listado;
    if (!listado || this.estaGenerandoPdf) return;
    if (!this.tieneTamano(area)) return;

    const filasListado = filas ?? (this.hayRegistros() ? this.clientesEnArea(area) : null);
    const clienteUnico = this.detectarClienteUnicoEnArea(area, filasListado);
    await this.generarPdf(area, clienteUnico ? [clienteUnico] : filasListado, clienteUnico);
  }

  private async generarPdf(
    area: AreaDibujada,
    filasListado: FilaListado[] | null,
    clienteUnico?: FilaListado,
  ): Promise<void> {
    const listado = this.opciones.listado;
    if (!listado || this.estaGenerandoPdf) return;

    this.estaGenerandoPdf = true;
    try {
      const codsuc = clienteUnico
        ? textoCampo(clienteUnico, ["codsuc"], "") || String(sessionStorage.getItem("codsuc") ?? "").trim()
        : "";
      const codcliente = clienteUnico
        ? textoCampo(clienteUnico, ["codcliente", "nroSuministro", "suministro"], "")
        : "";

      const conFotos = this.opciones.gis.tieneFotosDeFicha;
      const proporcionFicha = conFotos ? PROPORCION_PLANO_CON_FOTOS : PROPORCION_PLANO_SIN_FOTOS;
      const proporcionCaptura = clienteUnico ? proporcionFicha : proporcionDelArea(area);

      const [imagen, fotos] = await Promise.all([
        capturarAreaMapa(this.map, area, proporcionCaptura, {
          escalaPuntos: 3.2,
        }),
        clienteUnico && codcliente && conFotos
          ? cargarFotosPredioYMedidor(
              this.opciones.gis.controlImg,
              codsuc,
              codcliente,
              this.opciones.consulta,
            )
          : Promise.resolve<FotosPredioCliente>({}),
      ]);

      const cliente: FichaClienteAreaPdf | undefined = clienteUnico
        ? {
            codcliente: codcliente || "-",
            propietario: textoCampo(clienteUnico, ["propietario", "cliente", "nombre"]),
            direccion:
              textoCampo(clienteUnico, ["direccion", "direccionCompleta"], "") ||
              direccionDe(clienteUnico) ||
              "-",
            nromedidor: textoCampo(clienteUnico, ["nromed", "nromedidor"]),
            fotoFachada: fotos.fachada,
            fotoMedidor: fotos.medidor,
            conFotos,
          }
        : undefined;

      const proyeccion = this.map.getView().getProjection();
      const contorno = area instanceof Circle ? fromCircle(area, 96) : area;
      const capasSeleccionadas = this.obtenerCapasSeleccionadas(imagen.capaBaseUsada);
      const { titulo: tituloLeyenda, items: leyenda } = this.construirLeyendaArea(filasListado);

      await descargarReporteArea({
        titulo: this.tituloExcelListado,
        subcabecera: listado.subcabecera(),
        codigoCatastral: clienteUnico ? construirCodigoCatastral([clienteUnico]) : undefined,
        nombreArchivo: clienteUnico && codcliente ? `${listado.nombreArchivo}_${codcliente}` : listado.nombreArchivo,
        columnas: listado.columnas,
        filas: filasListado,
        imagen,
        areaMetrosCuadrados: getArea(contorno, { projection: proyeccion }),
        capasSeleccionadas,
        leyenda,
        tituloLeyenda,
        cliente,
        incluirTabla: !clienteUnico,
        logo: logoValido(listado.excelService.imagePath),
        usuario: sessionStorage.getItem("codusu") ?? undefined,
      });
    } catch (error) {
      console.error("[GIS] No se pudo generar el PDF del área.", error);
      this.opciones.avisar(
        error instanceof DOMException && error.name === "SecurityError"
          ? "Una de las capas visibles no permite exportar su imagen. Apáguela o cambie el mapa base e intente de nuevo."
          : "No se pudo generar el PDF del área. Intente de nuevo.",
      );
    } finally {
      this.estaGenerandoPdf = false;
    }
  }

  /**
   * Detecta si el área dibujada corresponde por tamaño/distancia a un solo cliente:
   * - exactamente 1 cliente dentro de un área compacta (<= DISTANCIA_MAX_AREA_CLIENTE_M), o
   * - área pequeña (<= 60 m) sin puntos dentro pero con un único cliente a <= DISTANCIA_PROXIMIDAD_CLIENTE_M del centro.
   */
  private detectarClienteUnicoEnArea(
    area: AreaDibujada,
    filasListado: FilaListado[] | null,
  ): FilaListado | undefined {
    const listado = this.opciones.listado;
    if (!listado) return undefined;

    const proyeccion = this.map.getView().getProjection();
    const contorno = area instanceof Circle ? fromCircle(area, 96) : area;
    const ext = contorno.getExtent();
    const centro = getCenter(ext);
    const metrosPorUnidad = getPointResolution(proyeccion, 1, centro, "m") || 1;
    const ladoMayorM = Math.max(getWidth(ext), getHeight(ext)) * metrosPorUnidad;

    if (filasListado?.length === 1 && ladoMayorM <= DISTANCIA_MAX_AREA_CLIENTE_M) {
      return filasListado[0];
    }

    if ((!filasListado || filasListado.length === 0) && ladoMayorM <= 60 && this.hayRegistros()) {
      const cercanos: Record<string, unknown>[] = [];
      for (const registro of listado.registros()) {
        const coord = extraerCoordenada(registro, listado.origen);
        if (!coord) continue;
        const distM = Math.hypot(coord[0] - centro[0], coord[1] - centro[1]) * metrosPorUnidad;
        if (distM <= DISTANCIA_PROXIMIDAD_CLIENTE_M) {
          cercanos.push(registro);
          if (cercanos.length > 1) return undefined;
        }
      }
      if (cercanos.length === 1) {
        return listado.aFila ? listado.aFila(cercanos[0]) : { ...cercanos[0] };
      }
    }

    return undefined;
  }

  private obtenerCapasSeleccionadas(capaBaseUsada?: string): CapaActivaPdf[] {
    const simbolosPorRol: Record<string, { color: string; forma: CapaActivaPdf["forma"] }> = {
      lotes: { color: "#94a3b8", forma: "area" },
      manzanas: { color: "#f59e0b", forma: "area" },
      sectoresComerciales: { color: "#14b8a6", forma: "area" },
      calles: { color: "#64748b", forma: "linea" },
      rutaLectura: { color: "#8b5cf6", forma: "linea" },
      fichaAgua: { color: "#0284c7", forma: "punto" },
      fichaAlcantarillado: { color: "#92400e", forma: "punto" },
      centroideFicha: { color: "#16a34a", forma: "punto" },
      fuentes: { color: "#06b6d4", forma: "punto" },
      tuberiasAgua: { color: "#3b82f6", forma: "linea" },
      tuberiasAlcantarillado: { color: "#b7791f", forma: "linea" },
      valvulas: { color: "#f43f5e", forma: "rombo" },
      curvasNivel: { color: "#a3a3a3", forma: "linea" },
      nodosAgua: { color: "#1976d2", forma: "punto" },
      nodosAlcantarillado: { color: "#d97706", forma: "punto" },
      sectoresOperacionales: { color: "#0d9488", forma: "area" },
      presiones: { color: "#9333ea", forma: "punto" },
    };

    const capas: CapaActivaPdf[] = [];
    const vistos = new Set<string>();
    const agregar = (item: CapaActivaPdf) => {
      const clave = item.nombre.trim().toLowerCase();
      if (!clave || vistos.has(clave)) return;
      vistos.add(clave);
      capas.push({ ...item, nombre: item.nombre.trim() });
    };

    if (capaBaseUsada) {
      agregar({
        nombre: capaBaseUsada,
        tipo: "base",
        forma: "area",
        color: /ortofoto/i.test(capaBaseUsada) ? "#0ea5e9" : "#334155",
      });
    }

    for (const { rol, capa, etiqueta } of this.opciones.capasComerciales()) {
      if (!capa.getVisible()) continue;
      const simb = this.opciones.gis.simboloCapa(rol) ?? simbolosPorRol[rol];
      agregar({
        nombre: etiqueta ?? this.opciones.gis.etiquetaCapa(rol),
        tipo: "comercial",
        forma: simb?.forma ?? "area",
        color: simb?.color ?? "#095279",
      });
    }

    for (const { rol, capa } of this.opciones.capasTecnicas()) {
      if (!capa.getVisible()) continue;
      const simb = this.opciones.gis.simboloCapa(rol) ?? simbolosPorRol[rol];
      agregar({
        nombre: this.opciones.gis.etiquetaCapa(rol),
        tipo: "tecnica",
        forma: simb?.forma ?? "linea",
        color: simb?.color ?? "#0284c7",
      });
    }

    const hayVectorDatos = this.map.getAllLayers().some((capa) => {
      if (!capa.getVisible() || capa.get("isDrawLayer")) return false;
      if (!(capa instanceof VectorLayer)) return false;
      const src = capa.getSource();
      return Boolean(src && src.getFeatures().length > 0);
    });
    if (hayVectorDatos && !capas.some((c) => /usuario|cliente/i.test(c.nombre))) {
      agregar({
        nombre: "Usuarios / Clientes",
        tipo: "vector",
        forma: "punto",
        color: "#1f77d0",
      });
    }

    return capas;
  }

  private construirLeyendaArea(
    filas: FilaListado[] | null,
  ): { titulo: string; items: ItemLeyendaPdf[] } {
    if (!filas || filas.length === 0) return { titulo: "Leyenda", items: [] };

    // 1. Estado del servicio (padrón de clientes, consultas, facturación, cobranza, etc.)
    const tieneEstadoServicio = filas.some(
      (f) => f["estadoservicio"] !== undefined || f["estservicio"] !== undefined,
    );
    if (tieneEstadoServicio) {
      const conteo = new Map<string, ItemLeyendaPdf>();
      for (const fila of filas) {
        const estado = estadoServicioDe(fila["estadoservicio"] ?? fila["estservicio"]);
        const clave = estado.codigo || estado.etiqueta;
        const actual = conteo.get(clave) ?? {
          etiqueta: estado.etiqueta,
          color: estado.color,
          rayado: estado.rayado,
          cantidad: 0,
        };
        actual.cantidad = (actual.cantidad ?? 0) + 1;
        conteo.set(clave, actual);
      }
      return {
        titulo: "Leyenda · Estado del servicio",
        items: Array.from(conteo.values()).sort((a, b) => (b.cantidad ?? 0) - (a.cantidad ?? 0)),
      };
    }

    // 2. Estado de lectura (micromedición)
    const tieneLectura = filas.some(
      (f) => f["estadolectura"] !== undefined || f["tipoestlectura"] !== undefined,
    );
    if (tieneLectura) {
      const conteo = new Map<string, ItemLeyendaPdf>();
      for (const fila of filas) {
        const cod = String(fila["estadolectura"] ?? "").trim();
        const etiqueta = String(fila["tipoestlectura"] ?? (cod || "Sin estado")).trim();
        const clave = `${cod}|${etiqueta}`;
        const actual = conteo.get(clave) ?? {
          etiqueta,
          color: colorPorEstadoLectura(cod || undefined),
          cantidad: 0,
        };
        actual.cantidad = (actual.cantidad ?? 0) + 1;
        conteo.set(clave, actual);
      }
      return {
        titulo: "Leyenda · Lecturas",
        items: Array.from(conteo.values()).sort((a, b) => (b.cantidad ?? 0) - (a.cantidad ?? 0)),
      };
    }

    return {
      titulo: "Leyenda",
      items: [{ etiqueta: "Clientes en el área", color: "#1f77d0", cantidad: filas.length }],
    };
  }

  /**
   * Relieve del área con la imagen del mapa encima. La imagen se toma primero porque de ella sale
   * la extensión exacta del terreno; las curvas se piden para esa misma extensión.
   */
  private async verEn3d(area: AreaDibujada): Promise<void> {
    if (this.estaPreparando3d || !this.puedeVer3d) return;
    if (!this.tieneTamano(area)) return;

    this.estaPreparando3d = true;
    const quitarAviso = mostrarAvisoMapa(this.map, "Preparando la vista 3D…");
    try {
      const proyeccion = this.opciones.gis.proyeccionMapa;
      const imagen = await capturarAreaMapa(this.map, area, proporcionDelArea(area), {
        textoAviso: null,
        ladoMayorPx: LADO_MAYOR_IMAGEN_3D_PX,
      });
      const curvas = await firstValueFrom(this.opciones.consulta.buscarCurvasDeNivel(imagen.extension, proyeccion));
      const metrosPorUnidad = getPointResolution(proyeccion, 1, getCenter(imagen.extension), "m");
      const terreno = construirTerreno(curvas, imagen.extension, metrosPorUnidad);
      if (!terreno) {
        this.opciones.avisar("En esta área no hay curvas de nivel suficientes para armar el relieve.");
        return;
      }
      this.ventana3d?.cerrar();
      this.ventana3d = new Ventana3d(this.map, terreno, imagen.lienzo, () => (this.ventana3d = undefined));
    } catch (error) {
      console.error("[GIS] No se pudo preparar la vista 3D.", error);
      this.opciones.avisar("No se pudo preparar la vista 3D del área. Intente de nuevo.");
    } finally {
      quitarAviso();
      this.estaPreparando3d = false;
    }
  }

  /** El área se ve de al menos unos píxeles por lado; si no, avisa y devuelve `false`. */
  private tieneTamano(area: AreaDibujada): boolean {
    const extension = area.getExtent();
    const resolucion = this.map.getView().getResolution() ?? 1;
    if (Math.min(getWidth(extension), getHeight(extension)) / resolucion >= LADO_MINIMO_AREA_PX) return true;
    this.opciones.avisar("El área es muy pequeña: dibuje un rectángulo más grande.");
    return false;
  }

  // La regla solo mide: su menú queda con "Borrar este dibujo", que agrega el propio menú.
  private accionesDeDibujo(dibujo: Geometry | undefined): AccionDibujo[] {
    if (!esAreaDibujada(dibujo)) return [];

    const extras = this.opciones.accionesExtraDibujo ? this.opciones.accionesExtraDibujo(dibujo) : [];
    const accionPdf = (total?: number): AccionDibujo => ({
      etiqueta: this.estaGenerandoPdf
        ? "Generando PDF..."
        : total === undefined
          ? "Descargar PDF (solo plano)"
          : `Descargar PDF (${total})`,
      icono: "pi pi-file-pdf",
      ejecutar: () => this.descargarPdfDe(dibujo),
      deshabilitada: this.estaGenerandoPdf,
    });
    const acciones3d: AccionDibujo[] = this.puedeVer3d
      ? [
          {
            etiqueta: this.estaPreparando3d ? "Preparando 3D..." : "Ver en 3D",
            icono: "fa-solid fa-mountain-sun",
            ejecutar: () => this.verEn3d(dibujo),
            deshabilitada: this.estaPreparando3d,
          },
        ]
      : [];

    if (!this.hayRegistros()) {
      return [
        ...extras,
        {
          etiqueta: "Cargue los datos para ver los clientes",
          icono: "pi pi-info-circle",
          ejecutar: () => this.avisarSinRegistros(),
        },
        accionPdf(),
        ...acciones3d,
      ];
    }
    const total = this.clientesEnArea(dibujo).length;
    return [
      ...extras,
      {
        etiqueta: `Ver clientes (${total})`,
        icono: "pi pi-table",
        ejecutar: () => this.mostrarListadoDe(dibujo),
      },
      {
        etiqueta: `Descargar Excel (${total})`,
        icono: "pi pi-file-excel",
        ejecutar: () => this.descargarExcelDe(dibujo),
        deshabilitada: total === 0,
      },
      accionPdf(total),
      ...acciones3d,
    ];
  }
}

function textoCampo(registro: FilaListado, claves: string[], respaldo = "-"): string {
  for (const clave of claves) {
    const valor = registro[clave];
    if (valor !== null && valor !== undefined && String(valor).trim() !== "") {
      return String(valor).trim();
    }
  }
  return respaldo;
}

function construirCodigoCatastral(filas: FilaListado[] | null): string | undefined {
  if (!filas || filas.length === 0) return undefined;

  const recoger = (claves: string[]): string => {
    const unicos: string[] = [];
    for (const fila of filas) {
      const val = textoCampo(fila, claves, "");
      if (val && !unicos.includes(val)) unicos.push(val);
    }
    if (unicos.length === 0) return "-";
    return unicos.length <= 3 ? unicos.join(", ") : `${unicos.slice(0, 3).join(", ")}…`;
  };

  return [
    `Sector: ${recoger(["codsector", "sector", "cod_sector"])}`,
    `Manzana: ${recoger(["codmza", "manzana", "cod_mzna"])}`,
    `Lote: ${recoger(["nrolote", "lote", "cod_lote"])}`,
    `Nro. Sublote: ${recoger(["nrosublote", "sublote"])}`,
  ].join("   ·   ");
}

// Si la empresa no tiene logo de reportes el servicio deja "data:image/png;base64,undefined".
function logoValido(logo: string | undefined): string | undefined {
  return logo && /^data:image\/\w+;base64,(?!undefined$|null$).+/.test(logo) ? logo : undefined;
}
