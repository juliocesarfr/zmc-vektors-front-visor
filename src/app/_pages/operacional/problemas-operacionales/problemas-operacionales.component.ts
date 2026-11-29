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
  ProblemaOperacional,
} from "@host/_models/vektors/Operacional/ProblemasOperacionales";

import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import { CapaConsultable, ConsultaCapasGisService, GisConfigService } from "../../../core/gis";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import { MapEstilosFactory, RADIOS_LECTURA } from "../../../shared/mapa/mapa-estilos";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { elementoPropioEn } from "../../../shared/mapa/elemento-bajo-cursor";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import { ColumnaListado, FilaListado, descargarListadoExcel } from "../../../shared/utils/listado-excel";
import { crearFeaturePunto } from "../../../shared/mapa/geo.utils";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { CAPAS_BASE_UI, crearCapaOsm, crearCapaSatelital, crearCapaWms } from "../../../shared/mapa/capas";
import { abrirGoogleStreetView, coordenadaLonLat } from "../../../shared/mapa/street-view";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";

const TOLERANCIA_CLIC_PX = 5;
const RADIO_CALOR_METROS = 60;
const RADIO_CALOR_MINIMO_PX = 3;
const RADIO_CALOR_MAXIMO_PX = 45;
const TODAS = "TODAS";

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

export interface ResumenProblemas {
  nombre: string;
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
  { campo: "alcanceTexto", titulo: "Alcance", anchoExcel: 12 },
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

  readonly baseLayers = CAPAS_BASE_UI;
  readonly grupos = GRUPOS;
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
  listaLocalidades: string[] = [TODAS];
  listaTipos: string[] = [TODAS];
  localidadElegida = TODAS;
  tipoElegido = TODAS;
  grupoFiltrado: ClaveGrupo | null = null;
  vistaMapa: VistaMapa = "puntos";
  conteoPorGrupo: Record<ClaveGrupo, number> = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
  sinCoordenadas = 0;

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
    };
    const rango = `Del ${this.datePipe.transform(this.fechaInicial, "dd/MM/yyyy")} al ${this.datePipe.transform(this.fechaFinal, "dd/MM/yyyy")}`;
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
          this.cargarRegistros(respuesta.data ?? []);
          if (this.registros.length === 0) this.avisar("info", "Resultados", "No hay solicitudes en ese rango de fechas");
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
    this.limpiarResultado();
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
    this.listaLocalidades = [TODAS];
    this.listaTipos = [TODAS];
    this.localidadElegida = TODAS;
    this.tipoElegido = TODAS;
    this.grupoFiltrado = null;
    this.conteoPorGrupo = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
    this.sinCoordenadas = 0;
    this.mostrarResumen = false;
  }

  private cargarRegistros(registros: ProblemaOperacional[]): void {
    this.limpiarResultado();
    this.registros = registros;
    this.listaLocalidades = [TODAS, ...[...new Set(registros.map((r) => texto(r.localidad)).filter(Boolean))].sort()];
    this.listaTipos = [TODAS, ...[...new Set(registros.map((r) => texto(r.problema)).filter(Boolean))].sort()];
    const puntos: Feature[] = [];
    registros.forEach((registro) => {
      const punto = crearFeaturePunto(registro as unknown as Record<string, unknown>, ORIGENES_COORDENADA.usuario);
      if (!punto) return;
      punto.set("_id", registro.id);
      punto.set("_grupo", grupoDe(registro));
      puntos.push(punto);
      this.puntoPorSolicitud.set(registro.id, punto);
    });
    this.problemasLayer.getSource()!.addFeatures(puntos);
    this.recalcular();
    this.encuadrarVisibles();
  }

  // ---------- Filtros ----------

  private cumpleFiltros(registro: ProblemaOperacional, conGrupo = true): boolean {
    if (this.localidadElegida !== TODAS && texto(registro.localidad) !== this.localidadElegida) return false;
    if (this.tipoElegido !== TODAS && texto(registro.problema) !== this.tipoElegido) return false;
    if (conGrupo && this.grupoFiltrado && grupoDe(registro) !== this.grupoFiltrado) return false;
    return true;
  }

  /** Tarjetas y leyenda cuentan con localidad y tipo, sin el grupo elegido; el mapa y el Excel aplican todo. */
  private recalcular(): void {
    const conteo: Record<ClaveGrupo, number> = { ATIEMPO: 0, FUERA: 0, PENDIENTE: 0, OTRO: 0 };
    this.registros.forEach((registro) => {
      if (this.cumpleFiltros(registro, false)) conteo[grupoDe(registro)]++;
    });
    this.conteoPorGrupo = conteo;
    this.visibles = this.registros.filter((registro) => this.cumpleFiltros(registro));
    this.sinCoordenadas = this.visibles.filter((registro) => !this.puntoPorSolicitud.has(registro.id)).length;
    const idsVisibles = new Set(this.visibles.map((registro) => registro.id));
    this.problemasLayer.getSource()!.getFeatures().forEach((punto) => punto.set("_visible", idsVisibles.has(punto.get("_id")), true));
    this.actualizarCalor();
    if (this.mostrarResumen) this.calcularResumen();
    if (this.seleccionado && !idsVisibles.has(this.seleccionado.id)) this.cerrarFicha();
    this.problemasLayer.changed();
  }

  get totalConFiltros(): number {
    return GRUPOS.reduce((total, grupo) => total + this.conteoPorGrupo[grupo.clave], 0);
  }

  cambiarLocalidadOTipo(): void {
    this.recalcular();
    this.encuadrarVisibles();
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

  private encuadrarVisibles(): void {
    const extension = createEmpty();
    this.visibles.forEach((registro) => {
      const punto = this.puntoPorSolicitud.get(registro.id);
      if (punto) extend(extension, punto.getGeometry()!.getExtent());
    });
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
      this.localidadElegida = TODAS;
      this.tipoElegido = TODAS;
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
    const registros = this.registros.filter((registro) => this.cumpleFiltros(registro, false));
    this.resumenPorTipo = this.agrupar(registros, (r) => texto(r.problema) || "Sin tipo", true);
    this.resumenPorLocalidad = this.agrupar(registros, (r) => texto(r.localidad) || "Sin localidad", false);
  }

  private agrupar(registros: ProblemaOperacional[], clave: (registro: ProblemaOperacional) => string, conPlazo: boolean): ResumenProblemas[] {
    const grupos = new Map<string, ResumenProblemas>();
    registros.forEach((registro) => {
      const nombre = clave(registro);
      let fila = grupos.get(nombre);
      if (!fila) {
        fila = {
          nombre,
          alcance: conPlazo ? this.alcanceTexto(registro) : "",
          plazo: conPlazo && registro.plazohoras ? `${registro.plazohoras} h` : "",
          solicitudes: 0,
          atiempo: 0,
          fuera: 0,
          pendientes: 0,
          porcentajeATiempo: null,
        };
        grupos.set(nombre, fila);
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

  filtrarPorTipo(nombre: string): void {
    this.tipoElegido = this.tipoElegido === nombre ? TODAS : nombre;
    this.cambiarLocalidadOTipo();
  }

  filtrarPorLocalidad(nombre: string): void {
    this.localidadElegida = this.localidadElegida === nombre ? TODAS : nombre;
    this.cambiarLocalidadOTipo();
  }

  // ---------- Excel ----------

  private aFila(registro: ProblemaOperacional): FilaListado {
    return {
      ...registro,
      alcanceTexto: this.alcanceTexto(registro),
      prioridadTexto: PRIORIDADES[texto(registro.prioridad)] ?? texto(registro.prioridad),
      situacionTexto: this.situacionTexto(registro),
      plazoTexto: registro.plazohoras ? `${registro.plazohoras} h` : "",
      cantidadordenes: Number(registro.cantidadordenes) > 0 ? registro.cantidadordenes : null,
    };
  }

  private subcabecera(): string[] {
    const filtros = [this.rangoProcesado];
    if (this.localidadElegida !== TODAS) filtros.push(`Localidad: ${this.localidadElegida}`);
    if (this.tipoElegido !== TODAS) filtros.push(`Tipo de problema: ${this.tipoElegido}`);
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

  alcanceTexto(registro: ProblemaOperacional): string {
    const alcance = texto(registro.alcance);
    if (alcance === "GENERAL") return "General";
    if (alcance === "PARTICULAR") return "Particular";
    return "Sin plazo en la norma";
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

  cerrarFicha(): void {
    this.seleccionado = null;
    this.featureSeleccionado = null;
    this.problemasLayer?.changed();
  }

  verCliente(registro: ProblemaOperacional): void {
    if (!registro.codcliente) return;
    abrirConsultaUsuario(this.dialogService, String(registro.codcliente), registro.codsuc).then((referencia) => (this.ref = referencia));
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
        return this.estilos.punto({
          forma: "circulo",
          color: grupo?.color ?? "#6b7280",
          zoom: zoomActual(),
          seleccionado: punto === this.featureSeleccionado,
          etiqueta: undefined,
          ...RADIOS_LECTURA,
        });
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

    this.map.on("singleclick", (evento) => {
      if (estaUsandoHerramientas(this.map)) return;
      const punto = elementoPropioEn(
        this.map,
        evento.pixel,
        TOLERANCIA_CLIC_PX,
        (capa) => !capa.get("isDrawLayer") && !capa.get(MARCA_CAPA_RESALTADO),
      );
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
