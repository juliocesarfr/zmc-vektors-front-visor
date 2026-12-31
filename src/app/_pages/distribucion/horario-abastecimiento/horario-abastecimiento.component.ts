import {
  AfterViewInit,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from "@angular/core";
import { CommonModule, DatePipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ButtonModule } from "primeng/button";
import { ToastModule } from "primeng/toast";
import { SelectModule } from "primeng/select";
import { InputTextModule } from "primeng/inputtext";
import { InputNumberModule } from "primeng/inputnumber";
import { DatePickerModule } from "primeng/datepicker";
import { DialogModule } from "primeng/dialog";
import { MessageService } from "primeng/api";
import { DialogService, DynamicDialogRef } from "primeng/dynamicdialog";
import { Subscription } from "rxjs";

import OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import BaseLayer from "ol/layer/Base";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import TileWMS from "ol/source/TileWMS";
import View from "ol/View";
import VectorImageLayer from "ol/layer/VectorImage";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import { toLonLat } from "ol/proj";
import Point from "ol/geom/Point";
import { createEmpty, extend, isEmpty } from "ol/extent";
import Zoom from "ol/control/Zoom";
import LineString from "ol/geom/LineString";
import { Circle as CircleStyle, Fill, Icon, Stroke, Style } from "ol/style";

import { BusquedaAvanzadaClientesService } from "@host/_servicios/vektors/busqueda-avanzada-clientes.service";
import { DistribucionService } from "@host/_servicios/vektors/distribucion.service";
import { ExcelService } from "@host/_servicios/reportes/excel.service";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { Sucursales } from "@host/_models/administracion/sucursales";
import {
  ClienteAbastecimiento,
  ClientePuntoAbastecimiento,
  DiaHistorialAbastecimiento,
  EstadoPuntoAbastecimiento,
  FilaReporteConexion,
  FilaReporteDatalogger,
  ResumenCalidadServicio,
  FiltroPuntosAbastecimientoRequest,
  HorarioMensualAbastecimiento,
  LecturaPresionAbastecimiento,
  OpcionFiltroAbastecimiento,
  PuntoAbastecimiento,
} from "@host/_models/vektors/Distribucion/HorarioAbastecimiento";

import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { CapaConsultable, ConsultaCapasGisService, GisConfigService } from "../../../core/gis";
import { WGS84 } from "../../../core/gis/gis-proyeccion";
import { ConfigOrigenCoordenada } from "../../../shared/constantes/coordenadas";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import { AltoDeLeyenda } from "../../../shared/mapa/alto-de-leyenda";
import { MapEstilosFactory, RADIOS_LECTURA } from "../../../shared/mapa/mapa-estilos";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { elegirElementoEnPixel } from "../../../shared/mapa/elegir-elemento-en-pixel";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import { Workbook } from "exceljs";
import * as fs from "file-saver";
import { ColumnaListado, descargarListadoExcel } from "../../../shared/utils/listado-excel";
import { crearFeaturePunto } from "../../../shared/mapa/geo.utils";
import { MapaPopupClienteComponent } from "../../../shared/components/mapa-popup-cliente/mapa-popup-cliente.component";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";
import { abrirGoogleStreetView, coordenadaLonLat } from "../../../shared/mapa/street-view";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { CAPAS_BASE_UI, crearCapaOsm, crearCapaSatelital, crearCapaWms } from "../../../shared/mapa/capas";

const guardarArchivo: (contenido: Blob, nombre: string) => void =
  (fs as any).saveAs ?? (fs as any).default?.saveAs ?? (fs as any).default;

const TOLERANCIA_CLIC_PX = 5;
const TODAS = "TODAS";
const MINUTOS_POR_DIA = 1440;
const INTERVALO_ACTUALIZACION_MS = 15 * 60 * 1000;
const INTERVALO_REPRODUCCION_MS = 2500;
const DIAS_HISTORIAL = 30;
const MESES_HORARIO = 3;
const METROS_MINIMOS_INICIAL = 5;
const METROS_MINIMOS_TOPE = 100;
const ORIGEN_COORDENADA: ConfigOrigenCoordenada = { lonField: "longitud", latField: "latitud", proyeccion: WGS84 };
const ETIQUETA_SIN_PUNTO = "Sin punto cercano";
const NOMBRES_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

type ModoVer = "MOMENTO" | "DIA" | "SEMANA" | "MES";
type CalcularCon = "7" | "15" | "PERIODO";
type VistaResumen = "ninguna" | "localidades";

interface EstadoAbastecimiento {
  clave: string;
  etiqueta: string;
  descripcion: string;
  color: string;
  esCuadrado: boolean;
  esPunteado: boolean;
}

const ESTADOS: EstadoAbastecimiento[] = [
  { clave: "CON_AGUA", etiqueta: "Con agua", descripcion: "Presión por encima del mínimo", color: "#34c06a", esCuadrado: false, esPunteado: false },
  { clave: "SIN_AGUA", etiqueta: "Sin agua", descripcion: "Presión por debajo del mínimo", color: "#f0913a", esCuadrado: false, esPunteado: false },
  { clave: "SIN_SENAL", etiqueta: "Sin señal", descripcion: "El equipo no envía lecturas dentro del tiempo configurado (parámetro minutos_sin_senal)", color: "#94a3b8", esCuadrado: false, esPunteado: false },
  { clave: "SENSOR_EN_CERO", etiqueta: "Sensor en cero", descripcion: "El sensor marca cero todo el día: puede estar malogrado", color: "#b91c1c", esCuadrado: true, esPunteado: false },
  { clave: "SIN_EQUIPO", etiqueta: "Sin equipo", descripcion: "Punto del GIS sin equipo de medición", color: "#cbd5e1", esCuadrado: false, esPunteado: true },
];

/** En día, semana y mes los puntos se agrupan por las horas de servicio al día del horario del periodo. */
const GRUPOS_PERIODO: EstadoAbastecimiento[] = [
  { clave: "H24", etiqueta: "24 h", descripcion: "Horario de 24 horas al día en el periodo", color: "#15803d", esCuadrado: false, esPunteado: false },
  { clave: "H12", etiqueta: "12 a 24 h", descripcion: "De 12 a menos de 24 horas al día", color: "#34c06a", esCuadrado: false, esPunteado: false },
  { clave: "H6", etiqueta: "6 a 12 h", descripcion: "De 6 a menos de 12 horas al día", color: "#f0c040", esCuadrado: false, esPunteado: false },
  { clave: "H0", etiqueta: "Menos de 6 h", descripcion: "Menos de 6 horas al día", color: "#f0913a", esCuadrado: false, esPunteado: false },
  { clave: "SIN_HORARIO", etiqueta: "Sin horario", descripcion: "Sin horario o sin datos en el periodo", color: "#94a3b8", esCuadrado: false, esPunteado: false },
  { clave: "SIN_EQUIPO", etiqueta: "Sin equipo", descripcion: "Punto del GIS sin equipo de medición", color: "#cbd5e1", esCuadrado: false, esPunteado: true },
];

const ETIQUETAS_ESTADO_DIA: Record<string, string> = { CON_DATOS: "Con datos", SIN_AGUA: "Sin agua", SIN_DATOS: "Sin datos" };

const COLOR_CLIENTE = "#0ea5e9";
const COLOR_PIN_DATALOGGER = "#e11d48";
const COLOR_PIN_CLIENTE = "#2563eb";

/** Gota tipo Google Maps con un punto blanco; la punta queda en la coordenada. */
function crearIconoPin(color: string): Icon {
  const dibujo =
    `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="46" viewBox="0 0 34 46">` +
    `<path d="M17 45C17 45 2 27 2 16a15 15 0 0 1 30 0c0 11-15 29-15 29z" fill="${color}" stroke="#ffffff" stroke-width="2"/>` +
    `<circle cx="17" cy="16" r="6" fill="#ffffff"/></svg>`;
  return new Icon({ src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(dibujo)}`, anchor: [0.5, 1], width: 34, height: 46 });
}

/** Primer día 18 que no pasa de la fecha: de ahí empieza el periodo 18 al 17. */
function inicioDelPeriodo(fecha: Date): Date {
  return fecha.getDate() >= 18 ? new Date(fecha.getFullYear(), fecha.getMonth(), 18) : new Date(fecha.getFullYear(), fecha.getMonth() - 1, 18);
}

function diasEntre(inicio: Date, fin: Date): number {
  const milisegundosPorDia = 24 * 60 * 60 * 1000;
  const primero = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate()).getTime();
  const ultimo = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate()).getTime();
  return Math.max(1, Math.round((ultimo - primero) / milisegundosPorDia) + 1);
}

interface ClienteEnMapa {
  codcliente: number;
  direccion?: string | null;
  codsector?: string | null;
  distanciaMetros?: number | null;
  codigoPunto: string;
}

const OPCIONES_VER: { clave: ModoVer; etiqueta: string }[] = [
  { clave: "MOMENTO", etiqueta: "Un momento (fecha y hora)" },
  { clave: "DIA", etiqueta: "Un día completo" },
  { clave: "SEMANA", etiqueta: "Semana" },
  { clave: "MES", etiqueta: "Mes (18 al 17)" },
];

const OPCIONES_CALCULAR_CON: { clave: CalcularCon; etiqueta: string }[] = [
  { clave: "7", etiqueta: "Últimos 7 días" },
  { clave: "15", etiqueta: "Últimos 15 días" },
  { clave: "PERIODO", etiqueta: "Periodo 18 al 17" },
];

const COLUMNAS_EXCEL_PUNTOS: ColumnaListado[] = [
  { campo: "codigoPunto", titulo: "Código del punto", anchoExcel: 16 },
  { campo: "nombre", titulo: "Nombre", anchoExcel: 30 },
  { campo: "localidad", titulo: "Localidad", anchoExcel: 20 },
  { campo: "sector", titulo: "Sector", anchoExcel: 16 },
  { campo: "estadoTexto", titulo: "Situación", anchoExcel: 18 },
  { campo: "presionMetros", titulo: "Presión (m)", anchoExcel: 12 },
  { campo: "ultimaLectura", titulo: "Última lectura", anchoExcel: 18 },
  { campo: "horario", titulo: "Horario", anchoExcel: 30 },
  { campo: "horasAlDia", titulo: "Horas al día", anchoExcel: 12 },
  { campo: "origenTexto", titulo: "Origen del horario", anchoExcel: 24 },
  { campo: "lecturasTexto", titulo: "Lecturas recibidas", anchoExcel: 18 },
];

const COLUMNAS_EXCEL_CLIENTES: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 14 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 44 },
  { campo: "codsector", titulo: "Sector", anchoExcel: 12 },
  { campo: "distanciaMetros", titulo: "Distancia al punto (m)", anchoExcel: 20 },
];

/** La consulta que se aplicó al pulsar BUSCAR: el refresco y el ▶ la repiten sin leer los combos del panel. */
interface ConsultaAplicada {
  modoVer: ModoVer;
  fechaBase: Date;
  horaBase: string;
  fechaHora: string | null;
  desde: string | null;
  dias: number;
  metrosMinimos: number;
  localidad: string | null;
  sector: string | null;
  esAhora: boolean;
  descripcionRango: string;
  descripcionHorario: string;
}

interface TramoHorario {
  izquierda: number;
  ancho: number;
}

interface ResumenLocalidad {
  localidad: string;
  puntos: number;
  porGrupo: Record<string, number>;
  conDatos: number;
  sinSenal: number;
  horarioFrecuente: string;
}

interface GraficoPresion {
  ruta: string;
  yMinimo: number;
  maximoMetros: number;
  inicio: string;
  mitad: string;
  fin: string;
}

interface DiaDeFranja extends DiaHistorialAbastecimiento {
  titulo: string;
  esElegido: boolean;
  esHoy: boolean;
}

interface FilaHistorialDia extends DiaHistorialAbastecimiento {
  fechaTexto: string;
  horasTexto: string;
  estadoTexto: string;
}

interface FilaMensual extends HorarioMensualAbastecimiento {
  etiqueta: string;
}

function texto(valor: unknown): string {
  return String(valor ?? "").trim();
}

/** «dd/mm/yyyy HH:mm» a partir de 'yyyy-MM-dd HH:mm[:ss]' o ISO, sin pasar por zonas horarias. */
function fechaHoraTexto(valor: unknown): string {
  const coincidencia = /(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(texto(valor));
  return coincidencia ? `${coincidencia[3]}/${coincidencia[2]}/${coincidencia[1]} ${coincidencia[4]}:${coincidencia[5]}` : texto(valor);
}

function dosCifras(numero: number): string {
  return String(numero).padStart(2, "0");
}

function fechaComoTexto(fecha: Date): string {
  return `${fecha.getFullYear()}-${dosCifras(fecha.getMonth() + 1)}-${dosCifras(fecha.getDate())}`;
}

function esMismoDia(primera: Date, segunda: Date): boolean {
  return fechaComoTexto(primera) === fechaComoTexto(segunda);
}

function horaDeRedondeoActual(): string {
  const ahora = new Date();
  return `${dosCifras(ahora.getHours())}:${dosCifras(Math.floor(ahora.getMinutes() / 15) * 15)}`;
}

function crearHorasDelDia(): { valor: string; etiqueta: string }[] {
  const horas: { valor: string; etiqueta: string }[] = [];
  for (let hora = 0; hora < 24; hora++) {
    for (const minuto of [0, 15, 30, 45]) {
      const valor = `${dosCifras(hora)}:${dosCifras(minuto)}`;
      horas.push({ valor, etiqueta: valor });
    }
  }
  return horas;
}

/** Tramos «H:MM A H:MM» del texto del horario, como porcentaje del día; uno que cruza la medianoche se parte en dos. */
function tramosDelTexto(horario: string): TramoHorario[] {
  const tramos: TramoHorario[] = [];
  for (const coincidencia of horario.matchAll(/(\d{1,2}):(\d{2})\s*A\s*(\d{1,2}):(\d{2})/g)) {
    const inicio = Number(coincidencia[1]) * 60 + Number(coincidencia[2]);
    const fin = Number(coincidencia[3]) * 60 + Number(coincidencia[4]);
    const agregar = (desde: number, hasta: number) =>
      tramos.push({ izquierda: (desde * 100) / MINUTOS_POR_DIA, ancho: ((hasta - desde) * 100) / MINUTOS_POR_DIA });
    if (fin > inicio) {
      agregar(inicio, fin);
    } else {
      agregar(inicio, MINUTOS_POR_DIA);
      if (fin > 0) agregar(0, fin);
    }
  }
  return tramos;
}

/** Último periodo cerrado, del 18 de un mes al 17 del siguiente: la misma regla que aplica el backend. */
function textoDelUltimoPeriodo(hoy: Date): string {
  const mesDeCierre = hoy.getDate() >= 18 ? hoy.getMonth() : hoy.getMonth() - 1;
  const desde = new Date(hoy.getFullYear(), mesDeCierre - 1, 18);
  const hasta = new Date(hoy.getFullYear(), mesDeCierre, 17);
  return `del ${desde.toLocaleDateString("es-PE")} al ${hasta.toLocaleDateString("es-PE")}`;
}

@Component({
  selector: "app-horario-abastecimiento",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    ToastModule,
    SelectModule,
    InputTextModule,
    InputNumberModule,
    DatePickerModule,
    DialogModule,
    CapasSidebarComponent,
    PanelesMapaGisComponent,
    MapaPopupClienteComponent,
  ],
  templateUrl: "./horario-abastecimiento.component.html",
  styleUrl: "./horario-abastecimiento.component.scss",
  providers: [MessageService, DialogService, DatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class HorarioAbastecimientoComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly gis = inject(GisConfigService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  private readonly excelService = inject(ExcelService);
  private readonly distribucionService = inject(DistribucionService);
  private readonly sucursalesService = inject(SucursalesService);
  private readonly messageService = inject(MessageService);
  private readonly datePipe = inject(DatePipe);
  private readonly dialogService = inject(DialogService);
  private readonly busquedaClientesService = inject(BusquedaAvanzadaClientesService);
  private referenciaConsulta: DynamicDialogRef | null | undefined;
  private peticionFichaCliente?: Subscription;
  private readonly estilos = new MapEstilosFactory();
  private readonly estilosSinEquipo = new Map<boolean, Style>();
  private detenerObservadorMapa?: () => void;
  private temporizadorActualizacion?: ReturnType<typeof setInterval>;
  private temporizadorReproduccion?: ReturnType<typeof setTimeout>;

  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;
  private readonly altoDeLeyenda = new AltoDeLeyenda();
  @ViewChild("panelSituacion") private set panelSituacion(panel: ElementRef<HTMLElement> | undefined) {
    this.altoDeLeyenda.seguir(panel?.nativeElement);
  }
  @ViewChild("mapContainer", { static: false }) private mapContainer!: ElementRef<HTMLDivElement>;

  controladorGis?: ControladorMapaGis;
  map!: OlMap;
  private puntosLayer!: VectorImageLayer<VectorSource>;
  private lineasClientesLayer!: VectorImageLayer<VectorSource>;
  private clientesLayer!: VectorImageLayer<VectorSource>;
  private pinesLayer!: VectorImageLayer<VectorSource>;
  private lotesLayer!: TileLayer<TileWMS>;
  private callesLayer!: TileLayer<TileWMS>;
  private manzanasLayer!: TileLayer<TileWMS>;
  private sectoresComercialesLayer!: TileLayer<TileWMS>;
  private osmLayer!: TileLayer<OSM>;
  private satelitalLayer!: TileLayer<XYZ>;
  private registroCapas: Record<string, BaseLayer> = {};
  private puntoPorCodigo = new Map<string, Feature>();

  readonly baseLayers = CAPAS_BASE_UI;
  readonly opcionesVer = OPCIONES_VER;
  readonly opcionesCalcularCon = OPCIONES_CALCULAR_CON;
  readonly opcionesHora = crearHorasDelDia();
  readonly metrosMinimosTope = METROS_MINIMOS_TOPE;
  baseActive: string | null = "osm";
  commercialLayers = [
    { id: "puntos", label: "Puntos de presión", active: true },
    { id: "lotes", label: "Lotes", active: false },
    { id: "manzanas", label: "Manzanas", active: false },
    { id: "sectores", label: "Sectores Comerciales", active: false },
    { id: "calles", label: "Calles", active: false },
  ];

  // Al entrar desde el menú los filtros ya están a la vista; se cierran solos al buscar.
  filtrosVisible = true;
  cargando = false;
  modoVer: ModoVer = "MOMENTO";
  fechaElegida: Date = new Date();
  horaElegida = horaDeRedondeoActual();
  calcularCon: CalcularCon = "7";
  localidadElegida = TODAS;
  sectorElegido = TODAS;
  metrosMinimos: number | null = METROS_MINIMOS_INICIAL;
  estaReproduciendo = false;
  hoy = new Date();
  
  opcionesLocalidad: { codigo: string; descripcion: string }[] = [{ codigo: TODAS, descripcion: "TODAS" }];
  private catalogoSectores: OpcionFiltroAbastecimiento[] = [];
  opcionesSector: { codigo: string; descripcion: string }[] = [{ codigo: TODAS, descripcion: "TODOS" }];

  /** Lo que se consultó, para las etiquetas, la ficha, el refresco y el Excel aunque luego se cambie el panel. */
  private consultaAplicada: ConsultaAplicada | null = null;
  private numeroConsulta = 0;
  /** Verdadero cuando el usuario cambió la fecha o la hora: si no, la vista es «ahora». */
  private estaFechaHoraTocada = false;
  rangoProcesado = "";
  horarioProcesado = "";

  registros: PuntoAbastecimiento[] = [];
  visibles: PuntoAbastecimiento[] = [];
  estadoFiltrado: string | null = null;
  conteoPorEstado: Record<string, number> = {};
  sinCoordenadas = 0;

  mostrarPanel = true;
  vistaResumen: VistaResumen = "ninguna";
  resumenPorLocalidad: ResumenLocalidad[] = [];
  textoBusqueda = "";
  avisoCliente = "";

  seleccionado: PuntoAbastecimiento | null = null;
  private featureSeleccionado: Feature | null = null;
  tramosMedidos: TramoHorario[] = [];
  graficoPresion: GraficoPresion | null = null;
  estaCargandoSerie = false;
  franjaDias: DiaDeFranja[] = [];
  avisoDiaSinAgua = "";
  horariosMensuales: FilaMensual[] = [];

  hayCapaClientes = false;
  estaBuscandoCliente = false;
  private codigoPuntoClientes: string | null = null;
  clientesDibujados = 0;
  clientesSinUbicacion = 0;
  estaCargandoClientesMapa = false;
  clienteSeleccionado: ClienteEnMapa | null = null;
  /** Registro del cliente en el comercial: es lo que muestra la ficha estándar del cliente. */
  fichaCliente: Record<string, unknown> | null = null;
  estaCargandoFichaCliente = false;
  historialDatalogger: FilaHistorialDia[] = [];
  mensualDatalogger: FilaMensual[] = [];
  estaCargandoHistorialDatalogger = false;
  private featureClienteSeleccionado: Feature | null = null;
  reporteEnCurso: "dataloggers" | "conexiones" | null = null;
  opcionesSucursal: Sucursales[] = [];
  sucursalPorActualizar: Sucursales | null = null;
  mostrarActualizacion = false;
  estaActualizando = false;
  periodoPorActualizar = "";
  resumenActualizacion: ResumenCalidadServicio | null = null;
  errorActualizacion = "";
  mostrarClientes = false;
  estaCargandoClientes = false;
  clientesDelPunto: ClientePuntoAbastecimiento[] = [];

  get hayFechaValida(): boolean {
    return !!this.fechaElegida && fechaComoTexto(this.fechaElegida) <= fechaComoTexto(new Date());
  }

  get hayHoraFutura(): boolean {
    return (
      this.modoVer === "MOMENTO" && this.estaFechaHoraTocada && this.hayFechaValida && esMismoDia(this.fechaElegida, new Date()) && this.horaElegida > horaDeRedondeoActual()
    );
  }

  get hayMetrosValidos(): boolean {
    return this.metrosMinimos !== null && this.metrosMinimos !== undefined && this.metrosMinimos > 0 && this.metrosMinimos <= METROS_MINIMOS_TOPE;
  }

  get puedeBuscar(): boolean {
    return this.hayFechaValida && !this.hayHoraFutura && this.hayMetrosValidos;
  }

  get esMomentoActual(): boolean {
    if (this.modoVer !== "MOMENTO" || !this.hayFechaValida || !esMismoDia(this.fechaElegida, new Date())) return false;
    return !this.estaFechaHoraTocada || this.horaElegida >= horaDeRedondeoActual();
  }

  get estaViendoUnMomento(): boolean {
    return this.modoVer === "MOMENTO";
  }

  get puedeAvanzarDia(): boolean {
    return !!this.fechaElegida && !esMismoDia(this.fechaElegida, new Date());
  }

  get consultaLocalidad(): string {
    return this.consultaAplicada?.localidad ?? "Todas las localidades";
  }

  get consultaSector(): string {
    return this.consultaAplicada?.sector ?? "";
  }

  get consultaMetros(): number {
    return this.consultaAplicada?.metrosMinimos ?? METROS_MINIMOS_INICIAL;
  }

  get totalPuntos(): number {
    return this.registros.length;
  }

  get textoDondeSale(): string {
    const metros = this.consultaMetros;
    return `De la presión del SCADA de ${this.horarioProcesado.toLowerCase() || 'los días elegidos'}: hay agua cuando la presión pasa de ${metros} m (alcanza para subir el agua unos ${metros} metros). Si el punto no transmite, se toma el del punto vecino de la misma localidad y se marca como copiado.`;
  }

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    this.crearMapa();
    this.cargarFiltros();
    this.cargarSucursales();
  }

  ngAfterViewInit(): void {
    this.capasSidebar?.conectarMapa(this.map);
    requestAnimationFrame(() => {
      const elemento = this.mapContainer?.nativeElement;
      if (!elemento) return;
      this.map.setTarget(elemento);
      this.map.updateSize();
      this.detenerObservadorMapa = observarTamanoMapa(this.map, elemento);
    });
  }

  ngOnDestroy(): void {
    this.detenerActualizacionAutomatica();
    this.detenerReproduccion();
    this.peticionFichaCliente?.unsubscribe();
    this.referenciaConsulta?.close();
    this.altoDeLeyenda.detener();
    this.detenerObservadorMapa?.();
    this.controladorGis?.destruir();
    this.map?.setTarget(undefined);
  }

  volverAlMain(): void {
    volverAlMainGeoreferencia(this.router);
  }

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  // ---------- Filtros ----------

  private cargarFiltros(): void {
    this.distribucionService
      .listarFiltros()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          const opciones = this.normalizarFiltros(respuesta.data);
          this.opcionesLocalidad = [
            { codigo: TODAS, descripcion: "TODAS" },
            ...opciones.filter((opcion) => opcion.tipo === "LOCALIDAD").map((opcion) => ({ codigo: opcion.codigo, descripcion: opcion.descripcion })),
          ];
          this.catalogoSectores = opciones.filter((opcion) => opcion.tipo === "SECTOR");
          this.actualizarOpcionesSector();
        },
        error: () => this.avisar("warn", "Aviso", "No se pudieron cargar las localidades y los sectores"),
      });
  }

  /** El contrato no fija la forma de los combos: se aceptan una lista de opciones o las listas «localidades» y «sectores». */
  private normalizarFiltros(datos: unknown): OpcionFiltroAbastecimiento[] {
    if (Array.isArray(datos)) {
      return datos.map((opcion) => this.opcionDeFiltro(opcion, opcion?.tipo === "SECTOR" ? "SECTOR" : "LOCALIDAD"));
    }
    const objeto = (datos ?? {}) as Record<string, unknown>;
    const deLista = (lista: unknown, tipo: "LOCALIDAD" | "SECTOR") =>
      (Array.isArray(lista) ? lista : []).map((opcion) => this.opcionDeFiltro(opcion, tipo));
    return [...deLista(objeto["localidades"], "LOCALIDAD"), ...deLista(objeto["sectores"], "SECTOR")];
  }

  private opcionDeFiltro(opcion: unknown, tipo: "LOCALIDAD" | "SECTOR"): OpcionFiltroAbastecimiento {
    if (typeof opcion === "string") return { tipo, codigo: opcion, descripcion: opcion };
    const registro = opcion as Record<string, unknown>;
    const nombre = texto(registro["descripcion"] ?? registro["nombre"] ?? registro["localidad"] ?? registro["sector"] ?? registro["codigo"]);
    return { tipo, codigo: texto(registro["codigo"] ?? nombre), descripcion: nombre, localidad: registro["localidad"] ? texto(registro["localidad"]) : null };
  }

  private actualizarOpcionesSector(): void {
    const nombreLocalidad = this.localidadElegida === TODAS ? null : this.descripcionDeLocalidad(this.localidadElegida);
    const delCatalogo = this.catalogoSectores.filter((sector) => !nombreLocalidad || !sector.localidad || sector.localidad === nombreLocalidad);
    this.opcionesSector = [{ codigo: TODAS, descripcion: "TODOS" }, ...delCatalogo.map((sector) => ({ codigo: sector.codigo, descripcion: sector.descripcion }))];
    if (!this.opcionesSector.some((opcion) => opcion.codigo === this.sectorElegido)) this.sectorElegido = TODAS;
  }

  cambiarLocalidad(): void {
    this.actualizarOpcionesSector();
  }

  private descripcionDeLocalidad(codigo: string): string {
    return this.opcionesLocalidad.find((opcion) => opcion.codigo === codigo)?.descripcion ?? "";
  }

  cambiarModoVer(): void {
    if (this.modoVer !== "MOMENTO") this.detenerReproduccion();
  }

  moverFecha(dias: number): void {
    const nueva = new Date(this.fechaElegida);
    nueva.setDate(nueva.getDate() + dias);
    if (fechaComoTexto(nueva) > fechaComoTexto(new Date())) return;
    this.fechaElegida = nueva;
    this.estaFechaHoraTocada = true;
  }

  alCambiarFechaOHora(): void {
    this.estaFechaHoraTocada = true;
  }

  /** Avanza de a una hora: el siguiente paso se programa recién cuando la respuesta anterior ya se pintó. */
  alternarReproduccion(): void {
    if (this.estaReproduciendo) {
      this.detenerReproduccion();
      return;
    }
    if (!this.puedeBuscar) return;
    this.estaReproduciendo = true;
    if (this.consultaAplicada) {
      this.programarPasoDeReproduccion();
    } else {
      this.consultar(this.armarConsulta(), { esSilenciosa: false, alTerminar: () => this.programarPasoDeReproduccion() });
    }
  }

  private programarPasoDeReproduccion(): void {
    if (!this.estaReproduciendo) return;
    this.temporizadorReproduccion = setTimeout(() => this.avanzarUnaHora(), INTERVALO_REPRODUCCION_MS);
  }

  private avanzarUnaHora(): void {
    const base = this.consultaAplicada;
    if (!this.estaReproduciendo || !base || base.modoVer !== "MOMENTO") {
      this.detenerReproduccion();
      return;
    }
    const [hora, minuto] = base.horaBase.split(":").map(Number);
    const siguiente = `${dosCifras(hora + 1)}:${dosCifras(minuto)}`;
    const esFuturo = esMismoDia(base.fechaBase, new Date()) && siguiente > horaDeRedondeoActual();
    if (hora + 1 > 23 || esFuturo) {
      this.detenerReproduccion();
      return;
    }
    this.horaElegida = siguiente;
    this.estaFechaHoraTocada = true;
    const fechaTexto = this.datePipe.transform(base.fechaBase, "dd/MM/yyyy")!;
    this.consultar(
      {
        ...base,
        horaBase: siguiente,
        fechaHora: `${fechaComoTexto(base.fechaBase)} ${siguiente}`,
        esAhora: false,
        descripcionRango: `${fechaTexto} · ${siguiente}`,
      },
      { esSilenciosa: true, alTerminar: () => this.programarPasoDeReproduccion() },
    );
  }

  private detenerReproduccion(): void {
    this.estaReproduciendo = false;
    if (this.temporizadorReproduccion) clearTimeout(this.temporizadorReproduccion);
    this.temporizadorReproduccion = undefined;
  }

  limpiar(): void {
    this.detenerReproduccion();
    this.modoVer = "MOMENTO";
    this.fechaElegida = new Date();
    this.hoy = new Date();
    this.horaElegida = horaDeRedondeoActual();
    this.calcularCon = "7";
    this.localidadElegida = TODAS;
    this.sectorElegido = TODAS;
    this.metrosMinimos = METROS_MINIMOS_INICIAL;
    this.estaFechaHoraTocada = false;
    this.consultaAplicada = null;
    this.actualizarOpcionesSector();
    this.detenerActualizacionAutomatica();
    this.limpiarResultado();
  }

  // ---------- Consulta ----------

  /** Arma la consulta con lo que hay en el panel; solo se llama al pulsar BUSCAR. */
  private armarConsulta(): ConsultaAplicada {
    const ahora = new Date();
    const esAhoraEnMomento = this.esMomentoActual;
    if (esAhoraEnMomento) {
      this.fechaElegida = new Date();
      this.horaElegida = horaDeRedondeoActual();
      this.estaFechaHoraTocada = false;
    }
    const fecha = new Date(this.fechaElegida);
    const fechaTexto = this.datePipe.transform(fecha, "dd/MM/yyyy")!;
    const metrosMinimos = this.metrosMinimos as number;
    const localidad = this.localidadElegida === TODAS ? null : this.descripcionDeLocalidad(this.localidadElegida);
    const sector = this.sectorElegido === TODAS ? null : (this.opcionesSector.find((opcion) => opcion.codigo === this.sectorElegido)?.descripcion ?? null);
    const comun = { desde: null as string | null, modoVer: this.modoVer, fechaBase: fecha, horaBase: this.horaElegida, metrosMinimos, localidad, sector };
    if (this.modoVer === "MOMENTO") {
      const dias = this.calcularCon === "7" ? 7 : this.calcularCon === "15" ? 15 : this.diasDelPeriodo(fecha);
      const descripcionHorario = this.calcularCon === "PERIODO" ? "Horario: periodo 18 al 17" : `Horario: últimos ${dias} días`;
      if (esAhoraEnMomento) {
        return { ...comun, fechaHora: null, dias, esAhora: true, descripcionRango: `Hoy ${fechaTexto} · ${this.horaElegida}`, descripcionHorario };
      }
      return { ...comun, fechaHora: `${fechaComoTexto(fecha)} ${this.horaElegida}`, dias, esAhora: false, descripcionRango: `${fechaTexto} · ${this.horaElegida}`, descripcionHorario };
    }
    // Un día, una semana o un mes: el horario se mide hasta el final del periodo (o hasta ahora si el periodo sigue en curso).
    const formatoCorto = (dia: Date) => this.datePipe.transform(dia, "dd/MM")!;
    let inicio = fecha;
    let fin = fecha;
    if (this.modoVer === "SEMANA") inicio = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() - 6);
    if (this.modoVer === "MES") {
      inicio = inicioDelPeriodo(fecha);
      fin = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 17);
    }
    const finDelRango = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1);
    const estaEnCurso = finDelRango > ahora;
    const fechaHora = estaEnCurso ? null : `${fechaComoTexto(finDelRango)} 00:00`;
    const diasDelRango = diasEntre(inicio, estaEnCurso ? ahora : fin);
    const sufijo = estaEnCurso && this.modoVer === "MES" ? " (en curso)" : "";
    const desde = `${fechaComoTexto(inicio)} 00:00`;
    if (this.modoVer === "DIA") return { ...comun, desde, fechaHora, dias: 1, esAhora: estaEnCurso, descripcionRango: `Día ${fechaTexto}`, descripcionHorario: "Horario: ese día" };
    if (this.modoVer === "SEMANA") {
      return { ...comun, desde, fechaHora, dias: 7, esAhora: estaEnCurso, descripcionRango: `Semana ${formatoCorto(inicio)} al ${formatoCorto(fin)}`, descripcionHorario: "Horario: esa semana" };
    }
    return {
      ...comun,
      desde,
      fechaHora,
      dias: diasDelRango,
      esAhora: estaEnCurso,
      descripcionRango: `Periodo ${formatoCorto(inicio)} al ${estaEnCurso ? formatoCorto(ahora) : formatoCorto(fin)}${sufijo}`,
      descripcionHorario: "Horario: periodo 18 al 17",
    };
  }

  /** Días desde el último día 18 hasta la fecha, ambos incluidos. */
  private diasDelPeriodo(fecha: Date): number {
    return diasEntre(inicioDelPeriodo(fecha), fecha);
  }

  procesar(): void {
    this.detenerReproduccion();
    if (!this.puedeBuscar) {
      this.avisar("warn", "Aviso", "Revise la fecha, la hora y la presión mínima antes de buscar.");
      return;
    }
    this.consultar(this.armarConsulta(), { esSilenciosa: false });
  }

  /** La búsqueda silenciosa (actualización automática o reproducción) no cierra los filtros, no mueve el mapa ni cierra la ficha. */
  private consultar(consulta: ConsultaAplicada, opciones: { esSilenciosa: boolean; alTerminar?: () => void }): void {
    const filtro: FiltroPuntosAbastecimientoRequest = {
      fechaHora: consulta.fechaHora,
      desde: consulta.desde,
      dias: consulta.dias,
      metrosMinimos: consulta.metrosMinimos,
      localidad: consulta.localidad,
    };
    const numero = ++this.numeroConsulta;
    if (!opciones.esSilenciosa) this.cargando = true;
    this.distribucionService
      .listarPuntos(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (numero !== this.numeroConsulta) return;
          this.cargando = false;
          if (!respuesta.success) {
            this.detenerReproduccion();
            if (!opciones.esSilenciosa) this.limpiarResultado();
            this.avisar("error", "Error", respuesta.mensaje?.trim() || "Ocurrió un error al consultar los puntos de presión");
            return;
          }
          if (!opciones.esSilenciosa) this.filtrosVisible = false;
          this.consultaAplicada = consulta;
          this.rangoProcesado = consulta.descripcionRango;
          this.horarioProcesado = consulta.descripcionHorario;
          this.cargarRegistros(respuesta.data ?? [], !opciones.esSilenciosa, opciones.esSilenciosa);
          if (this.registros.length === 0 && !opciones.esSilenciosa) this.avisar("info", "Resultados", "No hay puntos con esos filtros");
          this.programarActualizacionAutomatica();
          opciones.alTerminar?.();
        },
        error: () => {
          if (numero !== this.numeroConsulta) return;
          this.cargando = false;
          this.detenerReproduccion();
          if (!opciones.esSilenciosa) this.limpiarResultado();
          this.avisar("error", "Error", "Ocurrió un error al consultar los puntos de presión");
        },
      });
  }

  /** Si lo que se ve es «ahora», el mapa se refresca solo cada 15 minutos, que es cada cuánto llegan las lecturas. */
  private programarActualizacionAutomatica(): void {
    this.detenerActualizacionAutomatica();
    if (!this.consultaAplicada?.esAhora) return;
    this.temporizadorActualizacion = setInterval(() => {
      const base = this.consultaAplicada;
      if (!base?.esAhora || this.estaReproduciendo) return;
      const ahora = new Date();
      this.hoy = ahora;
      let consulta = base;
      if (base.modoVer === "MOMENTO") {
        const horaBase = horaDeRedondeoActual();
        const descripcionRango = `Hoy ${this.datePipe.transform(ahora, "dd/MM/yyyy")} · ${horaBase}`;
        consulta = { ...base, fechaBase: ahora, horaBase, descripcionRango };
        if (!this.estaFechaHoraTocada) {
          this.fechaElegida = ahora;
          this.horaElegida = horaBase;
        }
      }
      this.consultar(consulta, { esSilenciosa: true });
    }, INTERVALO_ACTUALIZACION_MS);
  }

  private detenerActualizacionAutomatica(): void {
    if (this.temporizadorActualizacion) clearInterval(this.temporizadorActualizacion);
    this.temporizadorActualizacion = undefined;
  }

  private limpiarResultado(conservarFicha = false): void {
    if (!conservarFicha) {
      this.cerrarFicha();
      this.quitarClientesDelMapa();
    }
    this.puntosLayer.getSource()!.clear();
    this.estilos.limpiar();
    this.puntoPorCodigo.clear();
    this.registros = [];
    this.visibles = [];
    this.estadoFiltrado = null;
    this.avisoCliente = "";
    this.conteoPorEstado = {};
    this.sinCoordenadas = 0;
    this.vistaResumen = "ninguna";
    this.resumenPorLocalidad = [];
  }

  private cargarRegistros(puntosRecibidos: PuntoAbastecimiento[], debeEncuadrar: boolean, conservarFicha: boolean): void {
    const codigoSeleccionado = this.seleccionado?.codigoPunto ?? null;
    const sector = this.consultaAplicada?.sector;
    const registros = sector ? puntosRecibidos.filter((punto) => texto(punto.sector) === sector) : puntosRecibidos;
    this.limpiarResultado(conservarFicha);
    this.registros = registros;
    const puntos: Feature[] = [];
    registros.forEach((registro) => {
      const punto = crearFeaturePunto(registro as unknown as Record<string, unknown>, ORIGEN_COORDENADA);
      if (!punto) return;
      punto.set("_codigo", registro.codigoPunto);
      punto.set("_grupo", this.claveGrupo(registro));
      puntos.push(punto);
      this.puntoPorCodigo.set(registro.codigoPunto, punto);
    });
    this.puntosLayer.getSource()!.addFeatures(puntos);
    this.recalcular();
    if (debeEncuadrar) this.encuadrarVisibles();
    if (codigoSeleccionado) {
      const vigente = this.registros.find((registro) => registro.codigoPunto === codigoSeleccionado);
      if (vigente && conservarFicha) {
        this.actualizarFichaSinRecargar(vigente);
      } else if (vigente) {
        this.mostrarFicha(vigente);
      } else {
        this.cerrarFicha();
      }
    }
  }

  // ---------- Filtros sobre lo consultado ----------

  private cumpleFiltros(punto: PuntoAbastecimiento): boolean {
    return !this.estadoFiltrado || this.claveGrupo(punto) === this.estadoFiltrado;
  }

  /** Tarjetas y panel cuentan todo lo consultado; el mapa y el Excel aplican además el estado elegido. */
  private recalcular(): void {
    const conteo: Record<string, number> = {};
    this.grupos.forEach((grupo) => (conteo[grupo.clave] = 0));
    this.registros.forEach((registro) => conteo[this.claveGrupo(registro)]++);
    this.conteoPorEstado = conteo;
    this.visibles = this.registros.filter((registro) => this.cumpleFiltros(registro));
    this.sinCoordenadas = this.visibles.filter((registro) => !this.puntoPorCodigo.has(registro.codigoPunto)).length;
    const codigosVisibles = new Set(this.visibles.map((registro) => registro.codigoPunto));
    this.puntosLayer.getSource()!.getFeatures().forEach((punto) => punto.set("_visible", codigosVisibles.has(punto.get("_codigo")), true));
    this.calcularResumen();
    if (this.seleccionado && !codigosVisibles.has(this.seleccionado.codigoPunto)) this.cerrarFicha();
    this.puntosLayer?.changed();
  }

  filtrarEstado(clave: string): void {
    this.estadoFiltrado = this.estadoFiltrado === clave ? null : clave;
    this.recalcular();
    this.encuadrarVisibles();
  }

  private encuadrarVisibles(): void {
    const extension = createEmpty();
    this.visibles.forEach((registro) => {
      const punto = this.puntoPorCodigo.get(registro.codigoPunto);
      if (punto) extend(extension, punto.getGeometry()!.getExtent());
    });
    if (isEmpty(extension)) return;
    this.map.getView().fit(extension, { duration: 700, maxZoom: 17, padding: [110, 110, 110, 360] });
  }

  /** En día, semana y mes se ve el horario del periodo; en «un momento», el estado de ese momento. */
  get esVistaPeriodo(): boolean {
    return !!this.consultaAplicada && this.consultaAplicada.modoVer !== "MOMENTO";
  }

  get grupos(): EstadoAbastecimiento[] {
    return this.esVistaPeriodo ? GRUPOS_PERIODO : ESTADOS;
  }

  claveGrupo(punto: PuntoAbastecimiento): string {
    if (!this.esVistaPeriodo) return punto.estado;
    if (punto.estado === "SIN_EQUIPO") return "SIN_EQUIPO";
    const minutos = punto.horario ? Number(punto.minutosAlDia ?? 0) : 0;
    if (!minutos) return "SIN_HORARIO";
    if (minutos >= MINUTOS_POR_DIA) return "H24";
    if (minutos >= 720) return "H12";
    if (minutos >= 360) return "H6";
    return "H0";
  }

  grupoDe(punto: PuntoAbastecimiento): EstadoAbastecimiento {
    return this.grupoPorClave(this.claveGrupo(punto));
  }

  private grupoPorClave(clave: string): EstadoAbastecimiento {
    return this.grupos.find((opcion) => opcion.clave === clave) ?? this.grupos[this.grupos.length - 1];
  }

  // ---------- Búsqueda ----------

  /** Busca por código o nombre del punto; si es un número, busca el punto que atiende a ese cliente. */
  buscar(): void {
    const buscado = texto(this.textoBusqueda);
    this.avisoCliente = "";
    if (!buscado) return;
    if (/^\d+$/.test(buscado)) {
      this.buscarCliente(Number(buscado));
      return;
    }
    const mayusculas = buscado.toUpperCase();
    const registro =
      this.registros.find((punto) => texto(punto.codigoPunto).toUpperCase() === mayusculas) ??
      this.registros.find((punto) => texto(punto.codigoPunto).toUpperCase().includes(mayusculas) || texto(punto.nombre).toUpperCase().includes(mayusculas));
    if (!registro) {
      this.avisar("warn", "Aviso", `No se encontró «${buscado}» en lo consultado.`);
      return;
    }
    this.ubicarPunto(registro);
  }

  private buscarCliente(codcliente: number): void {
    this.estaBuscandoCliente = true;
    this.distribucionService
      .obtenerCliente(codcliente, this.consultaAplicada?.fechaHora ?? null, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.estaBuscandoCliente = false;
          const cliente: ClienteAbastecimiento | null = respuesta?.data ?? null;
          if (!respuesta?.success || !cliente) {
            this.avisar("warn", "Aviso", texto(respuesta?.mensaje) || `No se encontró el cliente ${codcliente}.`);
            return;
          }
          if (cliente.estado === "SIN_PUNTO" || !cliente.codigoPunto) {
            this.avisar("warn", "Aviso", `Cliente ${codcliente}: ${ETIQUETA_SIN_PUNTO}.`);
            return;
          }
          const registro = this.registros.find((punto) => punto.codigoPunto === cliente.codigoPunto);
          const partes = [`Cliente ${cliente.codcliente}: punto ${cliente.codigoPunto}`];
          if (cliente.distanciaMetros !== null && cliente.distanciaMetros !== undefined) partes.push(`a ${cliente.distanciaMetros} m`);
          if (registro?.horario) partes.push(`horario ${registro.horario}`);
          this.avisoCliente = partes.join(" · ");
          if (registro) {
            this.ubicarPunto(registro, cliente);
          } else {
            this.avisar("warn", "Aviso", "Su datalogger está fuera de la búsqueda actual");
            this.dibujarClienteSinDatalogger(cliente);
          }
        },
        error: () => {
          this.estaBuscandoCliente = false;
          this.avisar("error", "Error", "No se pudo consultar el cliente");
        },
      });
  }

  /** El datalogger no está en lo consultado: no se conocen sus coordenadas, así que solo se muestra el pin del cliente. */
  private dibujarClienteSinDatalogger(cliente: ClienteAbastecimiento): void {
    const marcador = crearFeaturePunto({ ...cliente } as unknown as Record<string, unknown>, ORIGEN_COORDENADA);
    if (!marcador || cliente.longitud === null || cliente.longitud === undefined) return;
    this.quitarClientesDelMapa();
    const origen = (marcador.getGeometry() as Point).getCoordinates();
    this.pinesLayer.getSource()!.addFeature(
      this.crearPin(origen, "cliente", {
        _codcliente: cliente.codcliente,
        _codigoPunto: texto(cliente.codigoPunto),
        distanciaMetros: cliente.distanciaMetros,
        direccion: cliente.direccion,
        codsector: cliente.codsector,
      }),
    );
    this.hayCapaClientes = true;
    this.map.getView().animate({ center: origen, zoom: 18, duration: 600 });
  }

  private ubicarPunto(registro: PuntoAbastecimiento, clienteBuscado?: ClienteAbastecimiento): void {
    if (!this.cumpleFiltros(registro)) {
      this.estadoFiltrado = null;
      this.recalcular();
    }
    this.mostrarFicha(registro);
    const punto = this.puntoPorCodigo.get(registro.codigoPunto);
    if (punto && clienteBuscado && this.dibujarClienteBuscado(clienteBuscado, punto, registro.codigoPunto)) return;
    if (punto) {
      this.map.getView().animate({ center: (punto.getGeometry() as Point).getCoordinates(), zoom: 17, duration: 600 });
    } else {
      this.avisar("warn", "Aviso", "El punto no tiene coordenadas para ubicarlo en el mapa.");
    }
  }

  // ---------- Resumen por localidad ----------

  abrirResumen(): void {
    this.vistaResumen = this.vistaResumen === "localidades" ? "ninguna" : "localidades";
  }

  private calcularResumen(): void {
    const porLocalidad = new Map<string, PuntoAbastecimiento[]>();
    this.registros.forEach((registro) => {
      const localidad = texto(registro.localidad);
      porLocalidad.set(localidad, [...(porLocalidad.get(localidad) ?? []), registro]);
    });
    this.resumenPorLocalidad = [...porLocalidad.entries()]
      .map(([localidad, puntos]) => ({
        localidad,
        puntos: puntos.length,
        porGrupo: this.contarPorGrupo(puntos),
        conDatos: puntos.filter((punto) => punto.estado !== "SIN_SENAL" && punto.estado !== "SIN_EQUIPO").length,
        sinSenal: puntos.filter((punto) => punto.estado === "SIN_SENAL").length,
        horarioFrecuente: this.horarioMasFrecuente(puntos),
      }))
      .sort((primera, segunda) => segunda.puntos - primera.puntos);
  }

  private contarPorGrupo(puntos: PuntoAbastecimiento[]): Record<string, number> {
    const conteo: Record<string, number> = {};
    puntos.forEach((punto) => {
      const clave = this.claveGrupo(punto);
      conteo[clave] = (conteo[clave] ?? 0) + 1;
    });
    return conteo;
  }

  private horarioMasFrecuente(puntos: PuntoAbastecimiento[]): string {
    const propios = puntos.filter((punto) => punto.origenHorario === "PROPIO" && texto(punto.horario));
    if (propios.length > 0) return this.valorMasRepetido(propios.map((punto) => texto(punto.horario)));
    const copiados = puntos.filter((punto) => punto.origenHorario === "COPIADO");
    if (copiados.length === 0) return "";
    const origenes = new Set(copiados.map((punto) => texto(punto.puntoOrigen)).filter(Boolean));
    return origenes.size === 1 ? `Copiado de ${[...origenes][0]}` : "Copiado";
  }

  private valorMasRepetido(valores: string[]): string {
    const repeticiones = new Map<string, number>();
    valores.forEach((valor) => repeticiones.set(valor, (repeticiones.get(valor) ?? 0) + 1));
    return [...repeticiones.entries()].sort((primero, segundo) => segundo[1] - primero[1])[0][0];
  }

  /** Clic en una localidad del resumen: vuelve a buscar solo esa localidad; otro clic busca todas. */
  filtrarPorLocalidad(fila: ResumenLocalidad): void {
    const opcion = this.opcionesLocalidad.find((localidad) => localidad.descripcion === fila.localidad);
    if (!opcion) return;
    this.localidadElegida = this.localidadElegida === opcion.codigo ? TODAS : opcion.codigo;
    this.actualizarOpcionesSector();
    this.procesar();
  }

  esLocalidadElegida(fila: ResumenLocalidad): boolean {
    return this.localidadElegida !== TODAS && this.descripcionDeLocalidad(this.localidadElegida) === fila.localidad;
  }

  // ---------- Excel ----------

  private subcabecera(): string[] {
    const filtros = [this.rangoProcesado, this.horarioProcesado, `Localidad: ${this.consultaLocalidad}`];
    if (this.consultaSector) filtros.push(`Sector: ${this.consultaSector}`);
    filtros.push(`Hay agua desde ${this.consultaMetros} m`);
    if (this.estadoFiltrado) filtros.push(`Situación: ${this.grupoPorClave(this.estadoFiltrado).etiqueta}`);
    return filtros;
  }

  async descargarExcel(): Promise<void> {
    if (this.visibles.length === 0) return;
    await descargarListadoExcel(this.excelService, {
      titulo: "HORARIO DE ABASTECIMIENTO",
      subcabecera: this.subcabecera(),
      nombreArchivo: "horario_abastecimiento_",
      columnas: COLUMNAS_EXCEL_PUNTOS,
      filas: this.visibles.map((punto) => ({
        ...punto,
        estadoTexto: this.grupoDe(punto).etiqueta,
        ultimaLectura: fechaHoraTexto(punto.ultimaLectura),
        horasAlDia: this.horasAlDiaTexto(punto),
        origenTexto: this.origenTexto(punto),
        lecturasTexto: this.lecturasTexto(punto),
      })),
    });
  }

  // ---------- Ficha ----------

  private seleccionar(punto: Feature): void {
    this.controladorGis?.cerrarPopupGis();
    const registro = this.registros.find((candidato) => candidato.codigoPunto === punto.get("_codigo"));
    if (registro) this.mostrarFicha(registro);
  }

  /** Refresco silencioso del mismo punto: la ficha sigue abierta, se actualizan el estado y la serie, no el historial ni los meses. */
  private actualizarFichaSinRecargar(registro: PuntoAbastecimiento): void {
    this.seleccionado = registro;
    this.featureSeleccionado = this.puntoPorCodigo.get(registro.codigoPunto) ?? null;
    this.tramosMedidos = tramosDelTexto(texto(registro.horario));
    this.puntosLayer.changed();
    this.cargarSerie(registro.codigoPunto, false);
  }

  private mostrarFicha(registro: PuntoAbastecimiento): void {
    if (this.codigoPuntoClientes && this.codigoPuntoClientes !== registro.codigoPunto) this.quitarClientesDelMapa();
    this.seleccionado = registro;
    this.featureSeleccionado = this.puntoPorCodigo.get(registro.codigoPunto) ?? null;
    this.puntosLayer.changed();
    this.tramosMedidos = tramosDelTexto(texto(registro.horario));
    this.cargarDetalle(registro);
  }

  cerrarFicha(conservarClientes = false): void {
    if (!conservarClientes) this.quitarClientesDelMapa();
    this.seleccionado = null;
    this.featureSeleccionado = null;
    this.graficoPresion = null;
    this.franjaDias = [];
    this.horariosMensuales = [];
    this.avisoDiaSinAgua = "";
    this.tramosMedidos = [];
    this.puntosLayer?.changed();
  }

  /** Rango de la consulta aplicada: hasta la hora pedida, o hasta ahora. */
  private finDeLaConsulta(): Date {
    const consulta = this.consultaAplicada;
    return consulta?.fechaHora ? new Date(consulta.fechaHora.replace(" ", "T")) : new Date();
  }

  private cargarSerie(codigoPunto: string, debeMostrarCarga: boolean): void {
    const metrosMinimos = this.consultaMetros;
    const fin = this.finDeLaConsulta();
    const inicio = new Date(fin.getTime() - 24 * 60 * 60 * 1000);
    const formatoHora = "yyyy-MM-dd HH:mm";
    if (debeMostrarCarga) {
      this.graficoPresion = null;
      this.estaCargandoSerie = true;
    }
    this.distribucionService
      .obtenerSerie(codigoPunto, this.datePipe.transform(inicio, formatoHora)!, this.datePipe.transform(fin, formatoHora)!)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (this.seleccionado?.codigoPunto !== codigoPunto) return;
          this.estaCargandoSerie = false;
          this.graficoPresion = this.armarGraficoPresion(respuesta.data ?? [], inicio, fin, metrosMinimos);
        },
        error: () => (this.estaCargandoSerie = false),
      });
  }

  /** Presión de 24 horas, franja de 30 días y horarios por mes; cada respuesta se descarta si ya se eligió otro punto. */
  private cargarDetalle(registro: PuntoAbastecimiento): void {
    const codigoPunto = registro.codigoPunto;
    const metrosMinimos = this.consultaMetros;
    const fin = this.finDeLaConsulta();
    this.franjaDias = [];
    this.horariosMensuales = [];
    this.avisoDiaSinAgua = "";
    this.cargarSerie(codigoPunto, true);

    this.distribucionService
      .obtenerHistorial(codigoPunto, this.ultimoDiaDelHistorial(), DIAS_HISTORIAL, metrosMinimos)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (this.seleccionado?.codigoPunto !== codigoPunto) return;
          this.armarFranjaDias(respuesta.data ?? []);
        },
      });

    this.distribucionService
      .obtenerMensual(codigoPunto, MESES_HORARIO, metrosMinimos)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (this.seleccionado?.codigoPunto !== codigoPunto) return;
          this.horariosMensuales = (respuesta.data ?? []).map((fila) => ({ ...fila, etiqueta: this.etiquetaPeriodo(fila.periodo) }));
        },
      });
  }

  /** En día, semana y mes el fin es la medianoche siguiente: el último día del rango es un minuto antes. */
  private ultimoDiaDelHistorial(): string {
    const fin = this.finDeLaConsulta();
    return fechaComoTexto(this.consultaAplicada?.modoVer === "MOMENTO" ? fin : new Date(fin.getTime() - 60 * 1000));
  }

  /** Historial de 30 días y horarios por mes del datalogger del cliente elegido (tabla de su ficha). */
  private cargarHistorialDelDatalogger(codcliente: number, codigoPunto: string): void {
    const metrosMinimos = this.consultaMetros;
    const sigueElegido = () => this.clienteSeleccionado?.codcliente === codcliente;
    this.historialDatalogger = [];
    this.mensualDatalogger = [];
    this.estaCargandoHistorialDatalogger = true;
    this.distribucionService
      .obtenerHistorial(codigoPunto, this.ultimoDiaDelHistorial(), DIAS_HISTORIAL, metrosMinimos)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (!sigueElegido()) return;
          this.estaCargandoHistorialDatalogger = false;
          this.historialDatalogger = [...(respuesta.data ?? [])].sort((primero, segundo) => segundo.fecha.localeCompare(primero.fecha)).map((dia) => ({
            ...dia,
            fechaTexto: this.datePipe.transform(new Date(`${dia.fecha}T00:00`), "dd/MM") ?? "",
            horasTexto: this.horasTexto(dia.minutosConAgua),
            estadoTexto: ETIQUETAS_ESTADO_DIA[dia.estado] ?? "",
          }));
        },
        error: () => (this.estaCargandoHistorialDatalogger = false),
      });
    this.distribucionService
      .obtenerMensual(codigoPunto, MESES_HORARIO, metrosMinimos)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          if (!sigueElegido()) return;
          this.mensualDatalogger = (respuesta.data ?? []).map((fila) => ({ ...fila, etiqueta: this.etiquetaPeriodo(fila.periodo) }));
        },
      });
  }

  private etiquetaPeriodo(periodo: string): string {
    const [anio, mes] = periodo.split("-").map(Number);
    const hoy = new Date();
    const enCurso = anio === hoy.getFullYear() && mes === hoy.getMonth() + 1;
    return `${NOMBRES_MES[mes - 1] ?? ""} ${anio}${enCurso ? " (en curso)" : ""}`;
  }

  private armarGraficoPresion(lecturas: LecturaPresionAbastecimiento[], inicio: Date, fin: Date, metrosMinimos: number): GraficoPresion | null {
    const validas = lecturas.filter((lectura) => lectura.presionMetros !== null && lectura.presionMetros !== undefined);
    if (validas.length === 0) return null;
    const ancho = 340;
    const sobre = 10;
    const base = 96;
    const maximoMetros = Math.max(metrosMinimos * 1.5, ...validas.map((lectura) => Number(lectura.presionMetros)));
    const duracion = fin.getTime() - inicio.getTime();
    const ruta = validas
      .map((lectura, posicion) => {
        const tiempo = new Date(lectura.fechaHora.replace(" ", "T")).getTime();
        const equis = Math.min(ancho, Math.max(0, ((tiempo - inicio.getTime()) * ancho) / duracion));
        const ye = base - (Number(lectura.presionMetros) * (base - sobre)) / maximoMetros;
        return `${posicion === 0 ? "M" : "L"}${equis.toFixed(1)} ${ye.toFixed(1)}`;
      })
      .join(" ");
    const formatoEtiqueta = "HH:mm";
    return {
      ruta,
      yMinimo: base - (metrosMinimos * (base - sobre)) / maximoMetros,
      maximoMetros: Math.round(maximoMetros),
      inicio: this.datePipe.transform(inicio, formatoEtiqueta)!,
      mitad: this.datePipe.transform(new Date(inicio.getTime() + duracion / 2), formatoEtiqueta)!,
      fin: this.datePipe.transform(fin, formatoEtiqueta)!,
    };
  }

  private armarFranjaDias(dias: DiaHistorialAbastecimiento[]): void {
    const fechaConsultada = fechaComoTexto(this.consultaAplicada?.fechaBase ?? this.fechaElegida);
    const fechaHoy = fechaComoTexto(new Date());
    // El backend entrega del día más reciente al más antiguo; la franja se lee de izquierda (antiguo) a derecha (reciente).
    const diasEnOrden = [...dias].sort((primero, segundo) => primero.fecha.localeCompare(segundo.fecha));
    this.franjaDias = diasEnOrden.map((dia) => ({
      ...dia,
      titulo: `${this.datePipe.transform(new Date(`${dia.fecha}T00:00`), "dd/MM")} · ${this.horasTexto(dia.minutosConAgua)}`,
      esElegido: dia.fecha === fechaConsultada,
      esHoy: dia.fecha === fechaHoy,
    }));
    const ultimoSinAgua = [...diasEnOrden].reverse().find((dia) => dia.estado === "SIN_AGUA");
    this.avisoDiaSinAgua = ultimoSinAgua ? `${this.datePipe.transform(new Date(`${ultimoSinAgua.fecha}T00:00`), "dd/MM")}: sin agua todo el día` : "";
  }

  get primerDiaFranja(): string {
    return this.franjaDias.length > 0 ? (this.datePipe.transform(new Date(`${this.franjaDias[0].fecha}T00:00`), "dd/MM") ?? "") : "";
  }

  get ultimoDiaFranja(): string {
    const ultimo = this.franjaDias[this.franjaDias.length - 1];
    return ultimo ? (this.datePipe.transform(new Date(`${ultimo.fecha}T00:00`), "dd/MM") ?? "") : "";
  }

  /** Clic en un día de la franja: la fecha del filtro pasa a ese día y se vuelve a buscar. */
  elegirDia(dia: DiaDeFranja): void {
    this.modoVer = "MOMENTO";
    this.fechaElegida = new Date(`${dia.fecha}T00:00`);
    this.estaFechaHoraTocada = true;
    if (esMismoDia(this.fechaElegida, new Date()) && this.horaElegida > horaDeRedondeoActual()) this.horaElegida = horaDeRedondeoActual();
    this.procesar();
  }

  horasTexto(minutos: number | null | undefined): string {
    if (minutos === null || minutos === undefined) return "";
    return `${(minutos / 60).toLocaleString("es-PE", { maximumFractionDigits: 1 })} h`;
  }

  horasAlDiaTexto(punto: PuntoAbastecimiento): string {
    return punto.horario ? this.horasTexto(punto.minutosAlDia) : "";
  }

  origenTexto(punto: PuntoAbastecimiento): string {
    if (punto.origenHorario === "PROPIO") return "Propio del punto";
    if (punto.origenHorario === "COPIADO") return punto.puntoOrigen ? `Copiado de ${punto.puntoOrigen}` : "Copiado";
    return "";
  }

  lecturasTexto(punto: PuntoAbastecimiento): string {
    const recibidas = punto.lecturasRecibidas;
    const esperadas = punto.lecturasEsperadas;
    if (recibidas === null || recibidas === undefined || !esperadas) return "";
    return `${recibidas} de ${esperadas} (${Math.round((recibidas * 100) / esperadas)} %)`;
  }

  presionTexto(punto: PuntoAbastecimiento): string {
    if (punto.presionMetros === null || punto.presionMetros === undefined) return "";
    return `${Number(punto.presionMetros).toLocaleString("es-PE", { maximumFractionDigits: 1 })} m`;
  }

  situacionTitulo(punto: PuntoAbastecimiento): string {
    if (this.esVistaPeriodo) {
      const grupo = this.grupoDe(punto);
      return grupo.clave === "SIN_EQUIPO" || grupo.clave === "SIN_HORARIO" ? grupo.etiqueta : `${grupo.etiqueta} de servicio al día`;
    }
    const base = this.grupoDe(punto).etiqueta;
    const presion = this.presionTexto(punto);
    return punto.estado === "CON_AGUA" || punto.estado === "SIN_AGUA" ? `${base}${presion ? " · " + presion : ""}` : base;
  }

  situacionDetalle(punto: PuntoAbastecimiento): string {
    if (punto.estado === "SIN_EQUIPO") return "Este punto del GIS no tiene equipo de medición";
    const lectura = fechaHoraTexto(punto.ultimaLectura);
    return lectura ? `Última lectura: ${lectura}` : "";
  }

  // ---------- Reportes Excel del script de horarios ----------

  private get filtroAplicado(): FiltroPuntosAbastecimientoRequest | null {
    const consulta = this.consultaAplicada;
    if (!consulta) return null;
    return { fechaHora: consulta.fechaHora, desde: consulta.desde, dias: consulta.dias, metrosMinimos: consulta.metrosMinimos, localidad: consulta.localidad };
  }

  descargarReporteDataloggers(): void {
    const filtro = this.filtroAplicado;
    if (!filtro) return;
    this.reporteEnCurso = "dataloggers";
    this.distribucionService
      .listarReporteDataloggers(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => this.guardarReporte(respuesta.success, respuesta.mensaje, "reporte_dataloggers.xlsx", "Dataloggers", [
          "datalogger", "horario", "precision", "alertas", "minutos", "origen_horario", "punto_origen",
        ], (respuesta.data ?? []).map((fila) => this.valoresDeFilaDatalogger(fila))),
        error: () => this.falloElReporte(),
      });
  }

  descargarReporteConexiones(): void {
    const filtro = this.filtroAplicado;
    if (!filtro) return;
    this.reporteEnCurso = "conexiones";
    this.distribucionService
      .listarReporteConexiones(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => this.guardarReporte(respuesta.success, respuesta.mensaje, "reporte_conexiones.xlsx", "Conexiones", [
          "codcliente", "datalogger", "distance_mt", "horario", "precision", "alertas", "minutos", "origen_horario", "punto_origen",
        ], (respuesta.data ?? []).map((fila) => this.valoresDeFilaConexion(fila))),
        error: () => this.falloElReporte(),
      });
  }

  private valoresDeFilaDatalogger(fila: FilaReporteDatalogger): unknown[] {
    return [fila.datalogger, fila.horario, fila.precision, fila.alertas, fila.minutos, fila.origenHorario, fila.puntoOrigen];
  }

  private valoresDeFilaConexion(fila: FilaReporteConexion): unknown[] {
    return [fila.codcliente, fila.datalogger, fila.distanceMt, fila.horario, fila.precision, fila.alertas, fila.minutos, fila.origenHorario, fila.puntoOrigen];
  }

  /** Ni el listado ni el ExcelService de la pantalla permiten nombre de hoja ni encabezados exactos: se arma el libro con exceljs, como ellos. */
  private async guardarReporte(esCorrecto: boolean, mensaje: string, nombreArchivo: string, nombreHoja: string, encabezados: string[], filas: unknown[][]): Promise<void> {
    this.reporteEnCurso = null;
    if (!esCorrecto) {
      this.avisar("error", "Error", texto(mensaje) || "No se pudo generar el reporte");
      return;
    }
    try {
      const libro = new Workbook();
      const hoja = libro.addWorksheet(nombreHoja);
      hoja.addRow(encabezados);
      filas.forEach((fila) => hoja.addRow(fila.map((valor) => (valor === undefined ? null : valor))));
      hoja.getRow(1).font = { bold: true };
      const contenido = await libro.xlsx.writeBuffer();
      guardarArchivo(new Blob([contenido], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nombreArchivo);
    } catch {
      this.avisar("error", "Error", "No se pudo generar el Excel");
    }
  }

  private falloElReporte(): void {
    this.reporteEnCurso = null;
    this.avisar("error", "Error", "No se pudo generar el reporte");
  }

  // ---------- Calidad de servicio ----------

  private cargarSucursales(): void {
    this.sucursalesService
      .obtener_x_estareg()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sucursales) => (this.opcionesSucursal = sucursales ?? []),
        error: () => this.avisar("error", "Error", "No se pudieron cargar las sucursales"),
      });
  }

  confirmarActualizacion(): void {
    if (!this.sucursalPorActualizar) return;
    this.periodoPorActualizar = textoDelUltimoPeriodo(new Date());
    this.resumenActualizacion = null;
    this.errorActualizacion = "";
    this.mostrarActualizacion = true;
  }

  actualizarCalidadServicio(): void {
    const sucursal = this.sucursalPorActualizar;
    if (!sucursal) return;
    this.estaActualizando = true;
    this.errorActualizacion = "";
    this.distribucionService
      .actualizarCalidadServicio(sucursal.codsuc)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.estaActualizando = false;
          if (respuesta.success) this.resumenActualizacion = respuesta.data;
          else this.errorActualizacion = texto(respuesta.mensaje) || "No se pudo actualizar";
        },
        error: () => {
          this.estaActualizando = false;
          this.errorActualizacion = "No se recibió respuesta del servidor. La actualización puede seguir en curso: espere unos minutos antes de repetirla.";
        },
      });
  }

  // ---------- Clientes en el mapa ----------

  /** Dibuja los clientes del punto como marcadores pequeños unidos con una línea al datalogger, que lleva el pin. */
  verClientesEnElMapa(): void {
    const registro = this.seleccionado;
    const datalogger = registro ? this.puntoPorCodigo.get(registro.codigoPunto) : null;
    if (!registro || !datalogger) {
      this.avisar("warn", "Aviso", "El punto no tiene coordenadas para dibujar sus clientes.");
      return;
    }
    this.estaCargandoClientesMapa = true;
    this.distribucionService
      .listarClientesDelPunto(registro.codigoPunto)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.estaCargandoClientesMapa = false;
          if (this.seleccionado?.codigoPunto !== registro.codigoPunto) return;
          if (!respuesta.success) {
            this.avisar("error", "Error", texto(respuesta.mensaje) || "No se pudieron cargar los clientes del punto");
            return;
          }
          this.dibujarClientes(registro.codigoPunto, datalogger, respuesta.data ?? []);
        },
        error: () => {
          this.estaCargandoClientesMapa = false;
          this.avisar("error", "Error", "No se pudieron cargar los clientes del punto");
        },
      });
  }

  private dibujarClientes(codigoPunto: string, datalogger: Feature, clientes: ClientePuntoAbastecimiento[]): void {
    this.quitarClientesDelMapa();
    const destino = (datalogger.getGeometry() as Point).getCoordinates();
    const marcadores: Feature[] = [];
    const lineas: Feature[] = [];
    clientes.forEach((cliente) => {
      const marcador = crearFeaturePunto({ ...cliente } as unknown as Record<string, unknown>, ORIGEN_COORDENADA);
      if (!marcador) return;
      marcador.set("_codcliente", cliente.codcliente);
      marcador.set("_codigoPunto", codigoPunto);
      marcadores.push(marcador);
      lineas.push(new Feature({ geometry: new LineString([(marcador.getGeometry() as Point).getCoordinates(), destino]) }));
    });
    this.clientesLayer.getSource()!.addFeatures(marcadores);
    this.lineasClientesLayer.getSource()!.addFeatures(lineas);
    this.pinesLayer.getSource()!.addFeature(this.crearPin(destino, "datalogger", { _codigoPunto: codigoPunto }));
    this.codigoPuntoClientes = codigoPunto;
    this.hayCapaClientes = true;
    this.clientesDibujados = marcadores.length;
    this.clientesSinUbicacion = clientes.length - marcadores.length;
    if (clientes.length === 0) {
      this.avisar("info", "Resultados", "El punto no tiene clientes asignados.");
    } else if (marcadores.length === 0) {
      this.avisar("warn", "Aviso", "Los clientes del punto no tienen coordenadas para dibujarlos.");
    }
    this.encuadrarCapaClientes();
  }

  private crearPin(coordenada: number[], tipo: "datalogger" | "cliente", propiedades: Record<string, unknown> = {}): Feature {
    const pin = new Feature({ geometry: new Point(coordenada), ...propiedades });
    pin.set("_pin", tipo);
    return pin;
  }

  private encuadrarCapaClientes(): void {
    const extension = createEmpty();
    [this.clientesLayer, this.pinesLayer].forEach((capa) => capa.getSource()!.getFeatures().forEach((elemento) => extend(extension, elemento.getGeometry()!.getExtent())));
    if (isEmpty(extension)) return;
    this.map.getView().fit(extension, { duration: 700, maxZoom: 18, padding: [110, 110, 110, 360] });
  }

  /** Cliente buscado: su pin, la línea a su datalogger y el encuadre de ambos. Devuelve falso si el cliente no trae coordenadas. */
  private dibujarClienteBuscado(cliente: ClienteAbastecimiento, datalogger: Feature, codigoPunto: string): boolean {
    const marcador = crearFeaturePunto({ ...cliente } as unknown as Record<string, unknown>, ORIGEN_COORDENADA);
    if (!marcador || cliente.longitud === null || cliente.longitud === undefined) return false;
    this.quitarClientesDelMapa();
    const origen = (marcador.getGeometry() as Point).getCoordinates();
    const destino = (datalogger.getGeometry() as Point).getCoordinates();
    this.lineasClientesLayer.getSource()!.addFeature(new Feature({ geometry: new LineString([origen, destino]) }));
    const datosCliente = {
      _codcliente: cliente.codcliente,
      _codigoPunto: codigoPunto,
      distanciaMetros: cliente.distanciaMetros,
      direccion: cliente.direccion,
      codsector: cliente.codsector,
    };
    this.pinesLayer.getSource()!.addFeatures([this.crearPin(destino, "datalogger", { _codigoPunto: codigoPunto }), this.crearPin(origen, "cliente", datosCliente)]);
    this.codigoPuntoClientes = codigoPunto;
    this.hayCapaClientes = true;
    this.clientesDibujados = 0;
    this.clientesSinUbicacion = 0;
    this.encuadrarCapaClientes();
    return true;
  }

  quitarClientesDelMapa(): void {
    [this.lineasClientesLayer, this.clientesLayer, this.pinesLayer].forEach((capa) => capa?.getSource()?.clear());
    this.hayCapaClientes = false;
    this.codigoPuntoClientes = null;
    this.clientesDibujados = 0;
    this.clientesSinUbicacion = 0;
    this.cerrarFichaCliente();
  }

  private seleccionarCliente(marcador: Feature): void {
    this.controladorGis?.cerrarPopupGis();
    const codcliente = Number(marcador.get("_codcliente"));
    const codigoPunto = texto(marcador.get("_codigoPunto"));
    this.featureClienteSeleccionado = marcador;
    this.clienteSeleccionado = {
      codcliente,
      direccion: marcador.get("direccion"),
      codsector: marcador.get("codsector"),
      distanciaMetros: marcador.get("distanciaMetros"),
      codigoPunto,
    };
    this.clientesLayer.changed();
    this.cargarFichaCliente(codcliente, marcador);
    if (codigoPunto) this.cargarHistorialDelDatalogger(codcliente, codigoPunto);
  }

  /** La ficha es la estándar del cliente (mapa-popup-cliente), cargada por código con la misma búsqueda que usa el visor principal. */
  private cargarFichaCliente(codcliente: number, marcador: Feature): void {
    this.peticionFichaCliente?.unsubscribe();
    this.fichaCliente = null;
    this.estaCargandoFichaCliente = true;
    this.peticionFichaCliente = this.busquedaClientesService
      .buscarClientesAvanzada({ codsuc: "ALL", inicio: 0, nropagina: 1, codcliente: String(codcliente) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.estaCargandoFichaCliente = false;
          const registro = (respuesta?.data ?? [])[0] as unknown as Record<string, unknown> | undefined;
          if (!respuesta?.success || !registro) {
            this.avisar("warn", "Aviso", texto(respuesta?.mensaje) || `No se encontró el cliente ${codcliente} en el sistema comercial.`);
            this.cerrarFichaCliente();
            return;
          }
          const geometria = marcador.getGeometry() as Point | undefined;
          const lonLat = geometria ? (toLonLat(geometria.getCoordinates(), this.gis.proyeccionMapa) as [number, number]) : null;
          this.fichaCliente = { lon: lonLat?.[0], lat: lonLat?.[1], ...registro };
        },
        error: () => {
          this.estaCargandoFichaCliente = false;
          this.avisar("error", "Error", "No se pudo cargar la información del cliente");
          this.cerrarFichaCliente();
        },
      });
  }

  cerrarFichaCliente(): void {
    this.peticionFichaCliente?.unsubscribe();
    this.clienteSeleccionado = null;
    this.fichaCliente = null;
    this.estaCargandoFichaCliente = false;
    this.featureClienteSeleccionado = null;
    this.clientesLayer.changed();
  }

  abrirStreetViewCliente(coordenada: { lon: number; lat: number }): void {
    const lonLat = coordenadaLonLat(coordenada.lon, coordenada.lat, this.gis.proyeccionUtm);
    if (!lonLat) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }
    abrirGoogleStreetView(lonLat);
  }

  verMasInformacionCliente(codcliente: number): void {
    const codsuc = texto(this.fichaCliente?.["codsuc"]) || (sessionStorage.getItem("codsuc") ?? "");
    abrirConsultaUsuario(this.dialogService, String(codcliente), codsuc).then((referencia) => (this.referenciaConsulta = referencia));
  }

  /** Datalogger al que pertenece el cliente elegido, con su horario y estado actuales. */
  get dataloggerDelCliente(): PuntoAbastecimiento | null {
    const codigoPunto = this.clienteSeleccionado?.codigoPunto;
    return this.registros.find((punto) => punto.codigoPunto === codigoPunto) ?? null;
  }

  // ---------- Clientes del punto ----------

  verClientes(): void {
    const punto = this.seleccionado;
    if (!punto) return;
    this.mostrarClientes = true;
    this.estaCargandoClientes = true;
    this.clientesDelPunto = [];
    this.distribucionService
      .listarClientesDelPunto(punto.codigoPunto)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.estaCargandoClientes = false;
          this.clientesDelPunto = respuesta.data ?? [];
        },
        error: () => {
          this.estaCargandoClientes = false;
          this.avisar("error", "Error", "No se pudieron cargar los clientes del punto");
        },
      });
  }

  async descargarExcelClientes(): Promise<void> {
    const punto = this.seleccionado;
    if (!punto || this.clientesDelPunto.length === 0) return;
    await descargarListadoExcel(this.excelService, {
      titulo: "CLIENTES DEL PUNTO DE PRESIÓN",
      subcabecera: [`Punto: ${punto.codigoPunto} ${texto(punto.nombre)}`.trim(), `Localidad: ${texto(punto.localidad)}`],
      nombreArchivo: `clientes_punto_${punto.codigoPunto}_`,
      columnas: COLUMNAS_EXCEL_CLIENTES,
      filas: this.clientesDelPunto.map((cliente) => ({ ...cliente })),
    });
  }

  // ---------- Mapa ----------

  private estiloSinEquipo(esSeleccionado: boolean): Style {
    let estilo = this.estilosSinEquipo.get(esSeleccionado);
    if (!estilo) {
      estilo = new Style({
        image: new CircleStyle({
          radius: esSeleccionado ? 9 : 6,
          fill: new Fill({ color: "rgba(255, 255, 255, 0.7)" }),
          stroke: new Stroke({ color: esSeleccionado ? "#000000" : "#475569", width: 2, lineDash: [3, 3] }),
        }),
      });
      this.estilosSinEquipo.set(esSeleccionado, estilo);
    }
    return estilo;
  }

  private estiloAnilloSeleccion(): Style {
    return new Style({ image: new CircleStyle({ radius: 17, stroke: new Stroke({ color: "#00e5ff", width: 3 }) }), zIndex: 1 });
  }

  private crearMapa(): void {
    this.osmLayer = crearCapaOsm(this.baseActive === "osm");
    this.satelitalLayer = crearCapaSatelital(this.baseActive === "satelital");
    this.lotesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("lotes"), false);
    this.manzanasLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("manzanas"), false);
    this.sectoresComercialesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("sectoresComerciales"), false);
    this.callesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("calles"), false);

    const zoomActual = () => this.map?.getView().getZoom() ?? 14;
    this.puntosLayer = new VectorImageLayer({
      source: new VectorSource(),
      visible: true,
      imageRatio: 1.5,
      zIndex: 20,
      style: (elemento) => {
        const punto = elemento as Feature;
        if (!punto.get("_visible")) return undefined;
        const estado = this.grupoPorClave(punto.get("_grupo"));
        const esSeleccionado = punto === this.featureSeleccionado;
        const estiloPunto =
          estado.clave === "SIN_EQUIPO"
            ? this.estiloSinEquipo(esSeleccionado)
            : this.estilos.punto({
                forma: estado.esCuadrado ? "rombo" : "circulo",
                color: estado.color,
                zoom: zoomActual(),
                seleccionado: esSeleccionado,
                etiqueta: punto.get("_codigo"),
                minZoomEtiqueta: 15.5,
                ...RADIOS_LECTURA,
                radiosPorZoom: { z14: 5, z16: 7, z18: 9, max: 10 },
              });
        return esSeleccionado ? [this.estiloAnilloSeleccion(), estiloPunto] : estiloPunto;
      },
    });

    this.lineasClientesLayer = new VectorImageLayer({
      source: new VectorSource(),
      imageRatio: 1.5,
      zIndex: 15,
      style: new Style({ stroke: new Stroke({ color: "rgba(14, 165, 233, 0.6)", width: 1 }) }),
    });
    // Un solo estilo por zoom (el mismo patrón de cobertura por CAR): fluido aunque haya miles de clientes.
    this.clientesLayer = new VectorImageLayer({
      source: new VectorSource(),
      imageRatio: 1.5,
      zIndex: 25,
      style: (elemento) =>
        this.estilos.punto({
          forma: "circulo",
          color: COLOR_CLIENTE,
          zoom: zoomActual(),
          seleccionado: elemento === this.featureClienteSeleccionado,
          etiqueta: String(elemento.get("_codcliente")),
          radioSeleccionado: 8,
          radiosPorZoom: { z14: 2.5, z16: 3.5, z18: 5, max: 6 },
          offsetYTexto: -10,
        }),
    });
    const estiloPinDatalogger = new Style({ image: crearIconoPin(COLOR_PIN_DATALOGGER), zIndex: 40 });
    const estiloPinCliente = new Style({ image: crearIconoPin(COLOR_PIN_CLIENTE), zIndex: 41 });
    this.pinesLayer = new VectorImageLayer({
      source: new VectorSource(),
      imageRatio: 1.5,
      zIndex: 40,
      style: (elemento) => (elemento.get("_pin") === "cliente" ? estiloPinCliente : estiloPinDatalogger),
    });

    this.registroCapas = {
      puntos: this.puntosLayer,
      lotes: this.lotesLayer,
      manzanas: this.manzanasLayer,
      sectores: this.sectoresComercialesLayer,
      calles: this.callesLayer,
    };

    this.map = new OlMap({
      layers: [this.osmLayer, this.satelitalLayer, this.manzanasLayer, this.lotesLayer, this.sectoresComercialesLayer, this.callesLayer, this.lineasClientesLayer, this.puntosLayer, this.clientesLayer, this.pinesLayer],
      view: new View({ projection: this.gis.proyeccionMapa, center: this.gis.vista.centro, zoom: this.gis.vista.zoom }),
      controls: [new Zoom()],
    });

    this.controladorGis = new ControladorMapaGis(this.map, {
      consulta: this.consultaCapasGis,
      gis: this.gis,
      capasComerciales: () => this.capasComercialesConsultables(),
      capasTecnicas: () => this.capasSidebar?.capasTecnicasConsultables() ?? [],
      avisar: (detalle) => this.avisar("info", "Aviso", detalle),
    });

    this.map.on("singleclick", async (evento) => {
      if (estaUsandoHerramientas(this.map)) return;
      // Los pines se detectan por su dibujo: toda la gota responde al clic, no solo la punta.
      const pin = this.map.forEachFeatureAtPixel(evento.pixel, (elemento) => elemento as Feature, {
        layerFilter: (capa) => capa === this.pinesLayer,
        hitTolerance: 4,
      });
      if (pin) {
        if (pin.get("_codcliente") !== undefined) {
          this.seleccionarCliente(pin);
        } else {
          const registro = this.registros.find((punto) => punto.codigoPunto === pin.get("_codigoPunto"));
          if (registro) {
            this.cerrarFichaCliente();
            this.mostrarFicha(registro);
          }
        }
        return;
      }
      const elegidoEnPunto = await elegirElementoEnPixel(this.map, evento.pixel, (capa) => !capa.get("isDrawLayer") && !capa.get(MARCA_CAPA_RESALTADO), TOLERANCIA_CLIC_PX);
      if (elegidoEnPunto === null) return;
      const punto = elegidoEnPunto?.elemento;
      if (punto?.get("_codcliente") !== undefined) {
        this.seleccionarCliente(punto);
      } else if (punto?.get("_codigo") !== undefined) {
        this.clienteSeleccionado = null;
        this.featureClienteSeleccionado = null;
        this.seleccionar(punto);
      } else if (!punto) {
        this.cerrarFicha(true);
        this.cerrarFichaCliente();
        this.controladorGis?.consultarPunto(evento.coordinate);
      }
    });
  }

  private capasComercialesConsultables(): CapaConsultable[] {
    return [
      { rol: "lotes", capa: this.lotesLayer },
      { rol: "calles", capa: this.callesLayer },
      { rol: "manzanas", capa: this.manzanasLayer },
      { rol: "sectoresComerciales", capa: this.sectoresComercialesLayer },
    ];
  }

  setBaseLayer(id: string): void {
    this.baseActive = id;
    this.osmLayer.setVisible(id === "osm");
    this.satelitalLayer.setVisible(id === "satelital");
  }

  toggleCommercialLayer(opcion: { id: string; active: boolean }): void {
    opcion.active = !opcion.active;
    this.registroCapas[opcion.id]?.setVisible(opcion.active);
  }

  onSidebarToggle(): void {
    setTimeout(() => this.map?.updateSize(), 300);
  }

  private avisar(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}
