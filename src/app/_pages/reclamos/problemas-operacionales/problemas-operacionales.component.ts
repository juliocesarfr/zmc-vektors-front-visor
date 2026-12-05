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
import { DatePickerModule } from "primeng/datepicker";
import { MessageService } from "primeng/api";
import { DialogService, DynamicDialogRef } from "primeng/dynamicdialog";

import OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import BaseLayer from "ol/layer/Base";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import TileWMS from "ol/source/TileWMS";
import View from "ol/View";
import VectorImageLayer from "ol/layer/VectorImage";
import HeatmapLayer from "ol/layer/Heatmap";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import { createEmpty, extend, isEmpty } from "ol/extent";
import { getPointResolution } from "ol/proj";
import Zoom from "ol/control/Zoom";

import { OperacionalService } from "@host/_servicios/vektors/operacional.service";
import { ExcelService } from "@host/_servicios/reportes/excel.service";
import {
  FiltroProblemasOperacionalesRequest,
  OpcionFiltroOperacional,
  ProblemaOperacional,
} from "@host/_models/vektors/Operacional/ProblemasOperacionales";

import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import { CapaConsultable, ConsultaCapasGisService, GisConfigService } from "../../../core/gis";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import { AltoDeLeyenda } from "../../../shared/mapa/alto-de-leyenda";
import { FormaPunto, MapEstilosFactory, RADIOS_FICHA, RADIOS_LECTURA } from "../../../shared/mapa/mapa-estilos";
import { Fill, Stroke, Style, Text } from "ol/style";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { elementoPropioEn } from "../../../shared/mapa/elemento-bajo-cursor";
import { elegirElementoEnPixel } from "../../../shared/mapa/elegir-elemento-en-pixel";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import { ColumnaListado, FilaListado, descargarListadoExcel } from "../../../shared/utils/listado-excel";
import { crearFeaturePunto } from "../../../shared/mapa/geo.utils";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { CAPAS_BASE_UI, crearCapaOsm, crearCapaSatelital, crearCapaWms } from "../../../shared/mapa/capas";
import { abrirGoogleStreetView, coordenadaLonLat } from "../../../shared/mapa/street-view";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";
// El mismo mínimo de reincidencia que la ventana de reclamos fundados e infundados.
import { MINIMO_REINCIDENTE } from "../reclamos-fundados-infundados/reglas-reclamo";

const TOLERANCIA_CLIC_PX = 5;
const RADIO_CALOR_METROS = 60;
const RADIO_CALOR_MINIMO_PX = 3;
const RADIO_CALOR_MAXIMO_PX = 45;
const TODAS = "TODAS";
/** Desde este zoom el punto del cliente con varias solicitudes muestra cuántas son (como en reclamos fundados e infundados). */
const ZOOM_MINIMO_CANTIDAD = 15;

type ClaveGrupo = "ATIEMPO" | "FUERA" | "PENDIENTE" | "OTRO";
type VistaMapa = "puntos" | "calor";

interface GrupoSituacion {
  clave: ClaveGrupo;
  etiqueta: string;
  color: string;
}

/** Situación de la solicitud frente al plazo SUNASS: la calcula la función de PostgreSQL. */
const GRUPOS: GrupoSituacion[] = [
  { clave: "ATIEMPO", etiqueta: "Atendido a tiempo", color: "#15803d" },
  { clave: "FUERA", etiqueta: "Atendido fuera de plazo", color: "#c0262d" },
  { clave: "PENDIENTE", etiqueta: "Pendiente", color: "#c2620a" },
  { clave: "OTRO", etiqueta: "Sin plazo o rechazado", color: "#6b7280" },
];

const ETIQUETAS_SITUACION: Record<string, string> = {
  ATIEMPO: "Atendido a tiempo",
  FUERA: "Atendido fuera de plazo",
  PENDIENTE: "Pendiente",
  SINPLAZO: "Atendido, sin plazo en la norma",
  RECHAZADA: "Rechazado",
};

const PRIORIDADES: Record<string, string> = { E: "Emergencia", U: "Urgente", N: "Normal" };

/** Alcance SUNASS del catálogo. En el mapa, el general (problema de la red) va en cuadrado; el resto, en el predio del cliente, en círculo. */
export interface AlcanceProblema {
  clave: string;
  etiqueta: string;
  detalle: string;
  forma: FormaPunto;
}

const ALCANCES: AlcanceProblema[] = [
  { clave: "GENERAL", etiqueta: "GENERAL", detalle: "problema en la red", forma: "rombo" },
  { clave: "PARTICULAR", etiqueta: "PARTICULAR", detalle: "problema en la conexión del cliente", forma: "circulo" },
  { clave: "COMERCIAL", etiqueta: "COMERCIAL", detalle: "reclamo comercial", forma: "circulo" },
];

/** Opción de una lista de filtros; codigo 'TODAS' = sin filtro. */
export interface OpcionLista {
  codigo: string;
  descripcion: string;
}

export interface ResumenProblemas {
  /** Clave del grupo: el nombre del problema con su alcance y código (el catálogo repite nombres), o la localidad. */
  clave: string;
  nombre: string;
  alcanceClave: string;
  codigoSunass: string;
  alcance: string;
  plazo: string;
  solicitudes: number;
  atiempo: number;
  fuera: number;
  pendientes: number;
  porcentajeATiempo: number | null;
}

function grupoDe(registro: ProblemaOperacional): ClaveGrupo {
  const situacion = String(registro.situacion ?? "").trim();
  if (situacion === "ATIEMPO" || situacion === "FUERA" || situacion === "PENDIENTE") return situacion;
  return "OTRO";
}

/** Cliente con varias solicitudes en el periodo; solo se cuenta cuando la solicitud tiene código de cliente. */
function esReincidente(registro: ProblemaOperacional): boolean {
  return Number(registro.solicitudescliente) >= MINIMO_REINCIDENTE;
}

function texto(valor: unknown): string {
  return String(valor ?? "").trim();
}

const COLUMNAS_EXCEL: ColumnaListado[] = [
  { campo: "nrosolicitud", titulo: "N° de solicitud", anchoExcel: 18 },
  { campo: "fechasolicitud", titulo: "Recibida el", anchoExcel: 17 },
  { campo: "localidad", titulo: "Localidad", anchoExcel: 22 },
  { campo: "sector", titulo: "Sector", anchoExcel: 8 },
  { campo: "problema", titulo: "Tipo de problema", anchoExcel: 34 },
  { campo: "tipoproblema", titulo: "Grupo del problema", anchoExcel: 24 },
  { campo: "alcanceTexto", titulo: "Alcance (código SUNASS)", anchoExcel: 18 },
  { campo: "prioridadTexto", titulo: "Prioridad", anchoExcel: 12 },
  { campo: "modalidad", titulo: "Cómo llegó", anchoExcel: 16 },
  { campo: "situacionTexto", titulo: "Situación", anchoExcel: 28 },
  { campo: "plazoTexto", titulo: "Plazo (norma)", anchoExcel: 10 },
  { campo: "atenderhasta", titulo: "Atender hasta (sistema)", anchoExcel: 17 },
  { campo: "atendidoel", titulo: "Atendido el (ejecutado)", anchoExcel: 17 },
  { campo: "horas", titulo: "Horas", anchoExcel: 9 },
  { campo: "norma", titulo: "Norma", anchoExcel: 44 },
  { campo: "cantidadordenes", titulo: "Órdenes de trabajo", anchoExcel: 10 },
  { campo: "nroorden", titulo: "N° de la última orden", anchoExcel: 18 },
  { campo: "tipotrabajo", titulo: "Tipo de trabajo", anchoExcel: 22 },
  { campo: "causa", titulo: "Causa", anchoExcel: 30 },
  { campo: "inicioorden", titulo: "Inicio de la orden", anchoExcel: 17 },
  { campo: "finorden", titulo: "Fin de la orden", anchoExcel: 17 },
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "propietario", titulo: "Propietario", anchoExcel: 30 },
  { campo: "solicitante", titulo: "Reportado por", anchoExcel: 30 },
  { campo: "direccion", titulo: "Dirección de referencia", anchoExcel: 30 },
  { campo: "solicitudesclienteTexto", titulo: "Solicitudes del cliente en el periodo", anchoExcel: 14 },
  { campo: "observaciondatos", titulo: "Observación de datos", anchoExcel: 34 },
  { campo: "descripcion", titulo: "Descripción", anchoExcel: 60 },
];

@Component({
  selector: "app-problemas-operacionales",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    ToastModule,
    SelectModule,
    InputTextModule,
    DatePickerModule,
    CapasSidebarComponent,
    PanelesMapaGisComponent,
  ],
  templateUrl: "./problemas-operacionales.component.html",
  styleUrl: "./problemas-operacionales.component.scss",
  providers: [MessageService, DialogService, DatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class ProblemasOperacionalesComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly gis = inject(GisConfigService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  private readonly excelService = inject(ExcelService);
  private readonly operacionalService = inject(OperacionalService);
  private readonly messageService = inject(MessageService);
  private readonly dialogService = inject(DialogService);
  private readonly datePipe = inject(DatePipe);
  private readonly estilos = new MapEstilosFactory();
  private detenerObservadorMapa?: () => void;

  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;
  private readonly altoDeLeyenda = new AltoDeLeyenda();
  @ViewChild("panelSituacion") private set panelSituacion(panel: ElementRef<HTMLElement> | undefined) {
    this.altoDeLeyenda.seguir(panel?.nativeElement);
  }
  @ViewChild("mapContainer", { static: false }) private mapContainer!: ElementRef<HTMLDivElement>;

  controladorGis?: ControladorMapaGis;
  map!: OlMap;
  private problemasLayer!: VectorImageLayer<VectorSource>;
  private calorLayer!: HeatmapLayer;
  private lotesLayer!: TileLayer<TileWMS>;
  private callesLayer!: TileLayer<TileWMS>;
  private manzanasLayer!: TileLayer<TileWMS>;
  private sectoresComercialesLayer!: TileLayer<TileWMS>;
  private osmLayer!: TileLayer<OSM>;
  private satelitalLayer!: TileLayer<XYZ>;
  private registroCapas: Record<string, BaseLayer> = {};
  private puntoPorSolicitud = new Map<number, Feature>();
  private estilosCantidad = new Map<number, Style>();

  readonly baseLayers = CAPAS_BASE_UI;
  readonly grupos = GRUPOS;
  readonly minimoReincidente = MINIMO_REINCIDENTE;
  readonly opcionesAlcance = [{ clave: TODAS, etiqueta: "TODOS" }, ...ALCANCES];
  baseActive: string | null = "osm";
  commercialLayers = [
    { id: "problemas", label: "Problemas operacionales", active: true },
    { id: "lotes", label: "Lotes", active: true },
    { id: "manzanas", label: "Manzanas", active: false },
    { id: "sectores", label: "Sectores Comerciales", active: false },
    { id: "calles", label: "Calles", active: false },
  ];

  // Al entrar desde el menú los filtros ya están a la vista; se cierran solos al procesar.
  filtrosVisible = true;
  cargando = false;
  fechaInicial: Date = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  fechaFinal: Date = new Date();
  /** Rango con que se armó lo que está en pantalla (el Excel lo repite aunque luego se cambie el panel). */
  private rangoProcesado = "";

  registros: ProblemaOperacional[] = [];
  visibles: ProblemaOperacional[] = [];
  // Filtros que se mandan al backend: se eligen antes de buscar (las listas se cargan al abrir la ventana).
  opcionesLocalidad: OpcionLista[] = [{ codigo: TODAS, descripcion: "TODAS" }];
  opcionesProblema: OpcionLista[] = [{ codigo: TODAS, descripcion: "TODOS" }];
  private catalogoProblemas: OpcionFiltroOperacional[] = [];
  localidadElegida = TODAS;
  alcanceElegido = TODAS;
  problemaElegido = TODAS;
  /** Lo que se consultó, para los chips y el Excel (aunque luego se cambie el panel). */
  private filtrosProcesados = { localidad: "Todas las localidades", alcance: "", problema: "Todos los tipos" };
  grupoFiltrado: ClaveGrupo | null = null;
  vistaMapa: VistaMapa = "puntos";
  conteoPorGrupo: Record<ClaveGrupo, number> = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
  sinCoordenadas = 0;
  /** Solicitudes de clientes reincidentes en lo consultado; la tarjeta filtra el mapa con ellas. */
  deReincidentes = 0;
  soloReincidentes = false;
  private historialCliente: { id: number | null; registros: ProblemaOperacional[]; lista: ProblemaOperacional[] } = { id: null, registros: [], lista: [] };

  mostrarPanel = true;
  mostrarResumen = false;
  resumenPorTipo: ResumenProblemas[] = [];
  resumenPorLocalidad: ResumenProblemas[] = [];

  textoBusqueda = "";
  seleccionado: ProblemaOperacional | null = null;
  private featureSeleccionado: Feature | null = null;
  ref: DynamicDialogRef | null | undefined;

  get rangoTexto(): string {
    return this.rangoProcesado;
  }

  get localidadProcesada(): string {
    return this.filtrosProcesados.localidad;
  }

  get problemaProcesado(): string {
    return this.filtrosProcesados.problema;
  }

  get alcanceProcesado(): string {
    return this.filtrosProcesados.alcance;
  }

  get hayRangoDeFechasValido(): boolean {
    return !!this.fechaInicial && !!this.fechaFinal && this.fechaInicial <= this.fechaFinal;
  }

  get porcentajeATiempo(): number {
    const medidos = this.conteoPorGrupo.ATIEMPO + this.conteoPorGrupo.FUERA;
    return medidos ? Math.round((this.conteoPorGrupo.ATIEMPO * 100) / medidos) : 0;
  }

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    this.crearMapa();
    this.cargarFiltros();
  }

  private cargarFiltros(): void {
    this.operacionalService
      .listarFiltrosProblemasOperacionales()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          const opciones = respuesta.data ?? [];
          this.opcionesLocalidad = [
            { codigo: TODAS, descripcion: "TODAS" },
            ...opciones.filter((opcion) => opcion.tipo === "LOCALIDAD").map((opcion) => ({ codigo: opcion.codigo, descripcion: opcion.descripcion })),
          ];
          this.catalogoProblemas = opciones.filter((opcion) => opcion.tipo === "PROBLEMA");
          this.actualizarOpcionesProblema();
        },
        error: () => this.avisar("warn", "Aviso", "No se pudieron cargar las localidades y los tipos de problema"),
      });
  }

  /** Tipos de problema del tipo de reclamo elegido; el nombre lleva su código SUNASS porque el catálogo repite nombres. */
  private actualizarOpcionesProblema(): void {
    const delAlcance = this.catalogoProblemas.filter((opcion) => this.alcanceElegido === TODAS || texto(opcion.alcance) === this.alcanceElegido);
    this.opcionesProblema = [
      { codigo: TODAS, descripcion: "TODOS" },
      ...delAlcance.map((opcion) => ({ codigo: opcion.codigo, descripcion: this.nombreProblema(opcion) })),
    ];
    if (!this.opcionesProblema.some((opcion) => opcion.codigo === this.problemaElegido)) this.problemaElegido = TODAS;
  }

  private nombreProblema(opcion: OpcionFiltroOperacional): string {
    const codigo = texto(opcion.codigosunass);
    return codigo ? `${opcion.descripcion} (${codigo})` : opcion.descripcion;
  }

  cambiarAlcance(): void {
    this.actualizarOpcionesProblema();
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
    this.altoDeLeyenda.detener();
    this.detenerObservadorMapa?.();
    this.controladorGis?.destruir();
    this.map?.setTarget(undefined);
    this.ref?.close();
  }

  volverAlMain(): void {
    volverAlMainGeoreferencia(this.router);
  }

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  // ---------- Consulta ----------

  procesar(): void {
    if (!this.hayRangoDeFechasValido) {
      this.avisar("warn", "Aviso de usuario", "La fecha desde no puede ser mayor que la fecha hasta");
      return;
    }
    const filtro: FiltroProblemasOperacionalesRequest = {
      fechaini: this.datePipe.transform(this.fechaInicial, "yyyy-MM-dd 00:00:00")!,
      fechafin: this.datePipe.transform(this.fechaFinal, "yyyy-MM-dd 23:59:59")!,
      codsuc: null,
      codcliente: null,
      ubigeo: this.localidadElegida === TODAS ? null : this.localidadElegida,
      alcance: this.alcanceElegido === TODAS ? null : this.alcanceElegido,
      problemas: this.problemaElegido === TODAS ? null : this.problemaElegido,
    };
    const rango = `Del ${this.datePipe.transform(this.fechaInicial, "dd/MM/yyyy")} al ${this.datePipe.transform(this.fechaFinal, "dd/MM/yyyy")}`;
    const filtrosPedidos = {
      localidad: this.localidadElegida === TODAS ? "Todas las localidades" : this.descripcionDe(this.opcionesLocalidad, this.localidadElegida),
      alcance: this.alcanceElegido === TODAS ? "" : this.etiquetaAlcance(this.alcanceElegido),
      problema: this.problemaElegido === TODAS ? "Todos los tipos" : this.descripcionDe(this.opcionesProblema, this.problemaElegido),
    };
    this.cargando = true;
    this.operacionalService
      .listarProblemasOperacionales(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.cargando = false;
          if (!respuesta.success) {
            this.limpiarResultado();
            this.avisar("error", "Error", respuesta.mensaje?.trim() || "Ocurrió un error al consultar los problemas operacionales");
            return;
          }
          this.filtrosVisible = false;
          this.rangoProcesado = rango;
          this.filtrosProcesados = filtrosPedidos;
          this.cargarRegistros(respuesta.data ?? []);
          if (this.registros.length === 0) this.avisar("info", "Resultados", "No hay solicitudes con esos filtros");
        },
        error: () => {
          this.cargando = false;
          this.limpiarResultado();
          this.avisar("error", "Error", "Ocurrió un error al consultar los problemas operacionales");
        },
      });
  }

  limpiar(): void {
    this.fechaInicial = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    this.fechaFinal = new Date();
    this.localidadElegida = TODAS;
    this.alcanceElegido = TODAS;
    this.problemaElegido = TODAS;
    this.actualizarOpcionesProblema();
    this.limpiarResultado();
  }

  private descripcionDe(opciones: OpcionLista[], codigo: string): string {
    return opciones.find((opcion) => opcion.codigo === codigo)?.descripcion ?? "";
  }

  private limpiarResultado(): void {
    this.cerrarFicha();
    this.controladorGis?.descartarListado();
    this.problemasLayer.getSource()!.clear();
    this.calorLayer.getSource()!.clear();
    this.estilos.limpiar();
    this.puntoPorSolicitud.clear();
    this.registros = [];
    this.visibles = [];
    this.grupoFiltrado = null;
    this.soloReincidentes = false;
    this.deReincidentes = 0;
    this.conteoPorGrupo = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
    this.sinCoordenadas = 0;
    this.mostrarResumen = false;
  }

  private cargarRegistros(registros: ProblemaOperacional[]): void {
    this.limpiarResultado();
    this.registros = registros;
    const puntos: Feature[] = [];
    registros.forEach((registro) => {
      const punto = crearFeaturePunto(registro as unknown as Record<string, unknown>, ORIGENES_COORDENADA.usuario);
      if (!punto) return;
      punto.set("_id", registro.id);
      punto.set("_grupo", grupoDe(registro));
      punto.set("_forma", ALCANCES.find((alcance) => alcance.clave === texto(registro.alcance))?.forma ?? "circulo");
      punto.set("_codcliente", registro.codcliente || null);
      // Las solicitudes ubicadas en el cliente caen en el mismo punto: se agrupan como en reclamos fundados e infundados.
      punto.set("_cliente", registro.origencoordenada === "CLIENTE" && registro.codcliente ? registro.codcliente : null);
      puntos.push(punto);
      this.puntoPorSolicitud.set(registro.id, punto);
    });
    this.problemasLayer.getSource()!.addFeatures(puntos);
    this.recalcular();
    this.encuadrarVisibles();
  }

  // ---------- Filtros ----------

  /** Localidad, tipo de reclamo y tipo de problema ya vienen filtrados del backend; aquí solo queda la situación elegida. */
  private cumpleFiltros(registro: ProblemaOperacional): boolean {
    if (this.soloReincidentes && !esReincidente(registro)) return false;
    return !this.grupoFiltrado || grupoDe(registro) === this.grupoFiltrado;
  }

  /** Tarjetas y leyenda cuentan todo lo consultado; el mapa y el Excel aplican además la situación elegida. */
  private recalcular(): void {
    const conteo: Record<ClaveGrupo, number> = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
    this.registros.forEach((registro) => conteo[grupoDe(registro)]++);
    this.conteoPorGrupo = conteo;
    this.deReincidentes = this.registros.filter(esReincidente).length;
    this.visibles = this.registros.filter((registro) => this.cumpleFiltros(registro));
    this.sinCoordenadas = this.visibles.filter((registro) => !this.puntoPorSolicitud.has(registro.id)).length;
    const idsVisibles = new Set(this.visibles.map((registro) => registro.id));
    // Un punto por cliente: se dibuja su solicitud más reciente (vienen ordenadas de la más nueva) con la cantidad.
    const cantidadPorCliente = new Map<number, number>();
    const principalPorCliente = new Map<number, number>();
    this.problemasLayer.getSource()!.getFeatures().forEach((punto) => {
      const cliente = punto.get("_cliente");
      if (!cliente || !idsVisibles.has(punto.get("_id"))) return;
      cantidadPorCliente.set(cliente, (cantidadPorCliente.get(cliente) ?? 0) + 1);
    });
    this.visibles.forEach((registro) => {
      const cliente = this.puntoPorSolicitud.get(registro.id)?.get("_cliente");
      if (cliente && !principalPorCliente.has(cliente)) principalPorCliente.set(cliente, registro.id);
    });
    this.problemasLayer.getSource()!.getFeatures().forEach((punto) => {
      const cliente = punto.get("_cliente");
      const visible = idsVisibles.has(punto.get("_id")) && (!cliente || principalPorCliente.get(cliente) === punto.get("_id"));
      punto.set("_visible", visible, true);
      punto.set("_cantidad", cliente ? (cantidadPorCliente.get(cliente) ?? 1) : 1, true);
    });
    this.actualizarCalor();
    if (this.mostrarResumen) this.calcularResumen();
    if (this.seleccionado && !idsVisibles.has(this.seleccionado.id)) this.cerrarFicha();
    this.problemasLayer.changed();
  }

  get totalConFiltros(): number {
    return GRUPOS.reduce((total, grupo) => total + this.conteoPorGrupo[grupo.clave], 0);
  }

  etiquetaAlcance(clave: string): string {
    return ALCANCES.find((alcance) => alcance.clave === clave)?.etiqueta ?? "Todos los alcances";
  }

  /** Tarjeta de reincidentes: muestra solo las solicitudes de clientes reincidentes; otro clic vuelve a todas. */
  alternarReincidentes(): void {
    this.soloReincidentes = !this.soloReincidentes;
    this.recalcular();
    this.encuadrarVisibles();
  }

  esReincidente(registro: ProblemaOperacional): boolean {
    return esReincidente(registro);
  }

  /** Solicitudes consultadas del mismo cliente que la de la ficha (de la más reciente a la más antigua). */
  get solicitudesDelClienteSeleccionado(): ProblemaOperacional[] {
    const solicitud = this.seleccionado;
    if (!solicitud?.codcliente) return [];
    if (this.historialCliente.id !== solicitud.id || this.historialCliente.registros !== this.registros) {
      const lista = this.registros.filter((registro) => registro.codcliente === solicitud.codcliente);
      this.historialCliente = { id: solicitud.id, registros: this.registros, lista };
    }
    return this.historialCliente.lista;
  }

  get posicionDeLaSolicitudSeleccionada(): number {
    return this.solicitudesDelClienteSeleccionado.findIndex((registro) => registro.id === this.seleccionado?.id) + 1;
  }

  estaVisible(registro: ProblemaOperacional): boolean {
    return this.cumpleFiltros(registro);
  }

  /** Clic en otra solicitud del mismo cliente: la ficha pasa a esa y el mapa la centra. */
  elegirSolicitudDelHistorial(registro: ProblemaOperacional): void {
    const punto = this.puntoPorSolicitud.get(registro.id);
    this.seleccionado = registro;
    this.featureSeleccionado = punto ?? null;
    this.problemasLayer.changed();
    if (punto) this.map.getView().animate({ center: (punto.getGeometry() as Point).getCoordinates(), duration: 500 });
  }

  /** Clic en la leyenda o en una tarjeta: muestra solo ese grupo; otro clic vuelve a todos. */
  filtrarGrupo(clave: ClaveGrupo): void {
    this.grupoFiltrado = this.grupoFiltrado === clave ? null : clave;
    this.recalcular();
    this.encuadrarVisibles();
  }

  elegirVista(vista: VistaMapa): void {
    this.vistaMapa = vista;
    this.aplicarVisibilidad();
  }

  private aplicarVisibilidad(): void {
    const encendida = this.commercialLayers.find((capa) => capa.id === "problemas")?.active ?? true;
    this.problemasLayer.setVisible(encendida && this.vistaMapa === "puntos");
    this.calorLayer.setVisible(encendida && this.vistaMapa === "calor");
  }

  private actualizarCalor(): void {
    const origen = this.calorLayer.getSource()!;
    origen.clear();
    const elementos: Feature[] = [];
    this.visibles.forEach((registro) => {
      const punto = this.puntoPorSolicitud.get(registro.id);
      if (punto) elementos.push(new Feature({ geometry: (punto.getGeometry() as Point).clone(), peso: 0.4 }));
    });
    origen.addFeatures(elementos);
  }

  /**
   * Encuadra donde están casi todos los puntos: con 10 o más se deja fuera el 5 % más alejado de cada lado, porque unas
   * pocas solicitudes con la coordenada mal escrita (a 10 km del resto) alejaban el mapa. Siguen en el mapa.
   */
  private encuadrarVisibles(): void {
    const coordenadas = this.visibles
      .map((registro) => this.puntoPorSolicitud.get(registro.id))
      .filter((punto): punto is Feature => !!punto)
      .map((punto) => (punto.getGeometry() as Point).getCoordinates());
    if (coordenadas.length === 0) return;
    const extension = createEmpty();
    if (coordenadas.length < 10) {
      coordenadas.forEach((coordenada) => extend(extension, [coordenada[0], coordenada[1], coordenada[0], coordenada[1]]));
    } else {
      const equis = coordenadas.map((coordenada) => coordenada[0]).sort((a, b) => a - b);
      const yes = coordenadas.map((coordenada) => coordenada[1]).sort((a, b) => a - b);
      const desde = Math.floor(coordenadas.length * 0.05);
      const hasta = Math.ceil(coordenadas.length * 0.95) - 1;
      extend(extension, [equis[desde], yes[desde], equis[hasta], yes[hasta]]);
    }
    if (isEmpty(extension)) return;
    this.map.getView().fit(extension, { duration: 700, maxZoom: 18, padding: [110, 110, 110, 360] });
  }

  // ---------- Búsqueda ----------

  /** Busca en lo consultado por N° de solicitud o código de cliente. */
  buscar(): void {
    const buscado = texto(this.textoBusqueda).toUpperCase();
    if (!buscado) return;
    const registro =
      this.registros.find((r) => texto(r.nrosolicitud).toUpperCase() === buscado || texto(r.nrosolicitud).toUpperCase().endsWith(buscado)) ??
      this.registros.find((r) => texto(r.codcliente) === buscado);
    if (!registro) {
      this.avisar("warn", "Aviso", `No se encontró «${this.textoBusqueda}» en el rango consultado.`);
      return;
    }
    if (!this.cumpleFiltros(registro)) {
      this.grupoFiltrado = null;
      this.recalcular();
    }
    const punto = this.puntoPorSolicitud.get(registro.id);
    this.seleccionado = registro;
    this.featureSeleccionado = punto ?? null;
    this.problemasLayer.changed();
    if (punto) {
      this.map.getView().animate({ center: (punto.getGeometry() as Point).getCoordinates(), zoom: 19, duration: 600 });
    } else {
      this.avisar("warn", "Aviso", "La solicitud no tiene coordenadas para ubicarla en el mapa.");
    }
  }

  // ---------- Resumen ----------

  abrirResumen(): void {
    this.mostrarResumen = !this.mostrarResumen;
    if (this.mostrarResumen) this.calcularResumen();
  }

  private calcularResumen(): void {
    this.resumenPorTipo = this.agrupar(
      this.registros,
      (r) => `${texto(r.problema)}|${texto(r.alcance)}|${texto(r.codigosunass)}`,
      (r) => texto(r.problema) || "Sin tipo",
      true,
    );
    this.resumenPorLocalidad = this.agrupar(this.registros, (r) => texto(r.localidad), (r) => texto(r.localidad) || "Sin localidad", false);
  }

  private agrupar(
    registros: ProblemaOperacional[],
    clave: (registro: ProblemaOperacional) => string,
    nombreDe: (registro: ProblemaOperacional) => string,
    conPlazo: boolean,
  ): ResumenProblemas[] {
    const grupos = new Map<string, ResumenProblemas>();
    registros.forEach((registro) => {
      const claveGrupo = clave(registro);
      let fila = grupos.get(claveGrupo);
      if (!fila) {
        fila = {
          clave: claveGrupo,
          nombre: nombreDe(registro),
          alcanceClave: texto(registro.alcance),
          codigoSunass: texto(registro.codigosunass),
          alcance: conPlazo ? this.alcanceTexto(registro) : "",
          plazo: conPlazo ? this.plazoTexto(registro) : "",
          solicitudes: 0,
          atiempo: 0,
          fuera: 0,
          pendientes: 0,
          porcentajeATiempo: null,
        };
        grupos.set(claveGrupo, fila);
      }
      fila.solicitudes++;
      const grupo = grupoDe(registro);
      if (grupo === "ATIEMPO") fila.atiempo++;
      if (grupo === "FUERA") fila.fuera++;
      if (grupo === "PENDIENTE") fila.pendientes++;
    });
    return [...grupos.values()]
      .map((fila) => ({
        ...fila,
        porcentajeATiempo: fila.atiempo + fila.fuera ? Math.round((fila.atiempo * 100) / (fila.atiempo + fila.fuera)) : null,
      }))
      .sort((a, b) => b.solicitudes - a.solicitudes);
  }

  /** Clic en un tipo del resumen: vuelve a buscar solo ese tipo de problema; otro clic busca todos. */
  filtrarPorTipo(fila: ResumenProblemas): void {
    const opcion = this.opcionDelResumen(fila);
    if (!opcion) return;
    if (this.problemaElegido === opcion.codigo) {
      this.problemaElegido = TODAS;
    } else {
      this.alcanceElegido = fila.alcanceClave || TODAS;
      this.actualizarOpcionesProblema();
      this.problemaElegido = opcion.codigo;
    }
    this.procesar();
  }

  esProblemaElegido(fila: ResumenProblemas): boolean {
    return this.problemaElegido !== TODAS && this.opcionDelResumen(fila)?.codigo === this.problemaElegido;
  }

  private opcionDelResumen(fila: ResumenProblemas): OpcionFiltroOperacional | undefined {
    return this.catalogoProblemas.find(
      (problema) => problema.descripcion === fila.nombre && texto(problema.alcance) === fila.alcanceClave && texto(problema.codigosunass) === fila.codigoSunass,
    );
  }

  /** Clic en una localidad del resumen: vuelve a buscar solo esa localidad; otro clic busca todas. */
  filtrarPorLocalidad(fila: ResumenProblemas): void {
    const opcion = this.opcionesLocalidad.find((localidad) => localidad.descripcion === fila.nombre);
    if (!opcion) return;
    this.localidadElegida = this.localidadElegida === opcion.codigo ? TODAS : opcion.codigo;
    this.procesar();
  }

  esLocalidadElegida(fila: ResumenProblemas): boolean {
    return this.localidadElegida !== TODAS && this.descripcionDe(this.opcionesLocalidad, this.localidadElegida) === fila.nombre;
  }

  // ---------- Excel ----------

  private aFila(registro: ProblemaOperacional): FilaListado {
    return {
      ...registro,
      alcanceTexto: this.alcanceTexto(registro),
      prioridadTexto: PRIORIDADES[texto(registro.prioridad)] ?? texto(registro.prioridad),
      situacionTexto: this.situacionTexto(registro),
      plazoTexto: this.plazoTexto(registro),
      cantidadordenes: Number(registro.cantidadordenes) > 0 ? registro.cantidadordenes : null,
      solicitudesclienteTexto: Number(registro.solicitudescliente) > 0 ? registro.solicitudescliente : null,
    };
  }

  private subcabecera(): string[] {
    const filtros = [this.rangoProcesado];
    filtros.push(`Localidad: ${this.filtrosProcesados.localidad}`);
    if (this.filtrosProcesados.alcance) filtros.push(`Tipo de reclamo: ${this.filtrosProcesados.alcance}`);
    if (this.soloReincidentes) filtros.push(`Solo clientes reincidentes (${MINIMO_REINCIDENTE} o más solicitudes)`);
    filtros.push(`Tipo de problema: ${this.filtrosProcesados.problema}`);
    if (this.grupoFiltrado) filtros.push(`Situación: ${GRUPOS.find((g) => g.clave === this.grupoFiltrado)?.etiqueta}`);
    return filtros;
  }

  /** Todas las solicitudes filtradas, no solo lo que se ve en pantalla. */
  async descargarExcel(): Promise<void> {
    if (this.visibles.length === 0) return;
    await descargarListadoExcel(this.excelService, {
      titulo: "PROBLEMAS OPERACIONALES",
      subcabecera: this.subcabecera(),
      nombreArchivo: "problemas_operacionales_",
      columnas: COLUMNAS_EXCEL,
      filas: this.visibles.map((registro) => this.aFila(registro)),
    });
  }

  // ---------- Ficha ----------

  /** Alcance según el catálogo, con su código SUNASS; el comercial es un reclamo, no un problema operacional. */
  /** Para la ficha: el alcance con lo que significa, porque la forma del punto sola no lo dice. */
  tipoReclamoTexto(registro: ProblemaOperacional): string {
    const alcance = ALCANCES.find((opcion) => opcion.clave === texto(registro.alcance));
    return alcance ? `${alcance.etiqueta} · ${alcance.detalle}` : "";
  }

  alcanceTexto(registro: ProblemaOperacional): string {
    const codigo = texto(registro.codigosunass);
    const nombres: Record<string, string> = { GENERAL: "General", PARTICULAR: "Particular", COMERCIAL: "Comercial" };
    const nombre = nombres[texto(registro.alcance)] ?? "";
    if (!nombre) return codigo;
    return codigo ? `${nombre} (${codigo})` : nombre;
  }

  /** Plazo como lo dice la norma: en horas, o en días cuando son días completos (la filtración: 5 días calendario). */
  plazoTexto(registro: ProblemaOperacional): string {
    const horas = Number(registro.plazohoras);
    if (!horas) return "";
    return horas > 48 && horas % 24 === 0 ? `${horas / 24} días` : `${horas} h`;
  }

  situacionTexto(registro: ProblemaOperacional): string {
    const base = ETIQUETAS_SITUACION[texto(registro.situacion)] ?? "";
    return Number(registro.vencido) === 1 ? `${base} · venció el plazo` : base;
  }

  colorDe(registro: ProblemaOperacional): string {
    return GRUPOS.find((grupo) => grupo.clave === grupoDe(registro))?.color ?? "#6b7280";
  }

  prioridadTexto(registro: ProblemaOperacional): string {
    return PRIORIDADES[texto(registro.prioridad)] ?? texto(registro.prioridad);
  }

  private seleccionar(punto: Feature): void {
    this.controladorGis?.cerrarPopupGis();
    this.featureSeleccionado = punto;
    const id = Number(punto.get("_id"));
    this.seleccionado = this.registros.find((registro) => registro.id === id) ?? null;
    this.problemasLayer.changed();
  }

  /** Burbuja con la cantidad de solicitudes del cliente (el mismo dibujo que en reclamos fundados e infundados). */
  private estiloCantidad(cantidad: number): Style {
    let estilo = this.estilosCantidad.get(cantidad);
    if (!estilo) {
      estilo = new Style({
        zIndex: 2,
        text: new Text({
          text: String(cantidad),
          font: "800 10px Inter, system-ui, sans-serif",
          // Abajo a la derecha: arriba va el código de cliente.
          offsetX: 12,
          offsetY: 11,
          padding: [1, 4, 0, 4],
          fill: new Fill({ color: "#ffffff" }),
          backgroundFill: new Fill({ color: "#0f172a" }),
          backgroundStroke: new Stroke({ color: "#ffffff", width: 1.5 }),
        }),
      });
      this.estilosCantidad.set(cantidad, estilo);
    }
    return estilo;
  }

  cerrarFicha(): void {
    this.seleccionado = null;
    this.featureSeleccionado = null;
    this.problemasLayer?.changed();
  }

  verCliente(registro: ProblemaOperacional): void {
    if (!registro.codcliente) return;
    // La sucursal del cliente (casi siempre la del número de solicitud, pero no siempre).
    const sucursal = registro.codsuccliente || registro.codsuc;
    abrirConsultaUsuario(this.dialogService, String(registro.codcliente), sucursal).then((referencia) => (this.ref = referencia));
  }

  abrirStreetView(registro: ProblemaOperacional): void {
    const lonLat = coordenadaLonLat(registro.lon, registro.lat, this.gis.proyeccionUtm);
    if (!lonLat) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }
    abrirGoogleStreetView(lonLat);
  }

  ubicarFilaEnMapa(fila: FilaListado): void {
    const punto = this.puntoPorSolicitud.get(Number(fila["id"]));
    if (!punto) {
      this.avisar("warn", "Aviso", "La solicitud no tiene coordenadas para ubicarla.");
      return;
    }
    this.seleccionar(punto);
    this.controladorGis?.encuadrarEnZonaLibre(punto.getGeometry()!.getExtent());
  }

  // ---------- Mapa ----------

  private crearMapa(): void {
    this.osmLayer = crearCapaOsm(this.baseActive === "osm");
    this.satelitalLayer = crearCapaSatelital(this.baseActive === "satelital");
    this.lotesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("lotes"), true);
    this.manzanasLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("manzanas"), false);
    this.sectoresComercialesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("sectoresComerciales"), false);
    this.callesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("calles"), false);

    const zoomActual = () => this.map?.getView().getZoom() ?? 14;
    // Como imagen: al mover el mapa se desplaza una sola imagen en vez de redibujar miles de puntos en cada cuadro.
    this.problemasLayer = new VectorImageLayer({
      source: new VectorSource(),
      visible: true,
      imageRatio: 1.5,
      zIndex: 20,
      style: (elemento) => {
        const punto = elemento as Feature;
        if (!punto.get("_visible")) return undefined;
        const grupo = GRUPOS.find((g) => g.clave === punto.get("_grupo"));
        const cantidad = Number(punto.get("_cantidad")) || 1;
        const cliente = punto.get("_cliente");
        const zoom = zoomActual();
        const estiloPunto = this.estilos.punto({
          forma: punto.get("_forma") ?? "circulo",
          color: grupo?.color ?? "#6b7280",
          zoom,
          seleccionado: punto === this.featureSeleccionado || (!!cliente && cliente === this.seleccionado?.codcliente),
          // El código de cliente encima del punto al acercarse, como en reclamos fundados e infundados.
          etiqueta: punto.get("_codcliente") ?? undefined,
          ...(cantidad > 1 ? RADIOS_FICHA : RADIOS_LECTURA),
        });
        return cantidad > 1 && zoom >= ZOOM_MINIMO_CANTIDAD ? [estiloPunto, this.estiloCantidad(cantidad)] : estiloPunto;
      },
    });
    this.calorLayer = new HeatmapLayer({
      source: new VectorSource(),
      visible: false,
      zIndex: 19,
      blur: 6,
      radius: 4,
      weight: (elemento) => Number(elemento.get("peso")) || 0,
    });

    this.registroCapas = {
      problemas: this.problemasLayer,
      lotes: this.lotesLayer,
      manzanas: this.manzanasLayer,
      sectores: this.sectoresComercialesLayer,
      calles: this.callesLayer,
    };

    this.map = new OlMap({
      layers: [
        this.osmLayer,
        this.satelitalLayer,
        this.manzanasLayer,
        this.lotesLayer,
        this.sectoresComercialesLayer,
        this.callesLayer,
        this.calorLayer,
        this.problemasLayer,
      ],
      view: new View({ projection: this.gis.proyeccionMapa, center: this.gis.vista.centro, zoom: this.gis.vista.zoom }),
      controls: [new Zoom()],
    });

    this.controladorGis = new ControladorMapaGis(this.map, {
      consulta: this.consultaCapasGis,
      gis: this.gis,
      capasComerciales: () => this.capasComercialesConsultables(),
      capasTecnicas: () => this.capasSidebar?.capasTecnicasConsultables() ?? [],
      avisar: (detalle) => this.avisar("info", "Aviso", detalle),
      listado: {
        columnas: COLUMNAS_EXCEL,
        tituloReporte: "PROBLEMAS OPERACIONALES",
        nombreArchivo: "problemas_operacionales_area_",
        origen: ORIGENES_COORDENADA.usuario,
        registros: () => this.visibles as unknown as Record<string, unknown>[],
        aFila: (registro) => this.aFila(registro as unknown as ProblemaOperacional),
        subcabecera: () => this.subcabecera(),
        excelService: this.excelService,
      },
    });

    this.map.on("singleclick", async (evento) => {
      if (estaUsandoHerramientas(this.map)) return;
      const elegidoEnPunto = await elegirElementoEnPixel(this.map, evento.pixel, (capa) => !capa.get("isDrawLayer") && !capa.get(MARCA_CAPA_RESALTADO), TOLERANCIA_CLIC_PX);
      // Varios puntos encimados (clientes de un mismo lote) y se cerró la lista sin elegir: no se hace nada.
      if (elegidoEnPunto === null) return;
      const punto = elegidoEnPunto?.elemento;
      if (punto) {
        this.seleccionar(punto);
      } else {
        this.cerrarFicha();
        this.controladorGis?.consultarPunto(evento.coordinate);
      }
    });
    this.map.getView().on("change:resolution", () => this.ajustarRadioCalor());
    this.ajustarRadioCalor();
  }

  /** Radio del calor en píxeles según los metros que representa cada píxel al zoom actual. */
  private ajustarRadioCalor(): void {
    const vista = this.map.getView();
    const resolucion = vista.getResolution();
    if (!resolucion) return;
    const metrosPorPixel = getPointResolution(vista.getProjection(), resolucion, vista.getCenter() ?? [0, 0], "m");
    const radio = Math.min(RADIO_CALOR_MAXIMO_PX, Math.max(RADIO_CALOR_MINIMO_PX, RADIO_CALOR_METROS / metrosPorPixel));
    this.calorLayer.setRadius(radio);
    this.calorLayer.setBlur(radio * 1.5);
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
    if (opcion.id === "problemas") {
      this.aplicarVisibilidad();
      return;
    }
    this.registroCapas[opcion.id]?.setVisible(opcion.active);
  }

  onSidebarToggle(): void {
    setTimeout(() => this.map?.updateSize(), 300);
  }

  private avisar(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}
