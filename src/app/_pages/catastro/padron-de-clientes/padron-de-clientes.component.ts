import {
  Component,
  AfterViewInit,
  OnInit,
  OnDestroy,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ViewChild,
  ElementRef,
  inject,
} from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { ButtonModule } from "primeng/button";
import { ToastModule } from "primeng/toast";
import { SelectModule } from "primeng/select";
import { InputTextModule } from "primeng/inputtext";
import { MessageService } from "primeng/api";
import { CatastroService } from "@host/_servicios/vektors/catastro.service";
import { FacturacionService } from "@host/_servicios/vektors/facturacion.service";
import { ConsulGenericService } from "@host/_servicios/consultaGeneral/consul-generic.service";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { SectoresCicloService } from "@host/_servicios/seguridad/sectores-ciclo.service";
import { TarifasService } from "@host/_servicios/catastro/tarifas.service";
import { UrbamaeService } from "@host/_servicios/catastro/urbamae.service";
import { TipousuarioService } from "@host/_servicios/catastro/tipousuario.service";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { forkJoin, of, Subject } from "rxjs";
import { catchError, finalize, switchMap, takeUntil } from "rxjs/operators";

import OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import BaseLayer from "ol/layer/Base";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import TileWMS from "ol/source/TileWMS";
import View from "ol/View";
import VectorLayer from "ol/layer/Vector";
import VectorImageLayer from "ol/layer/VectorImage";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import { containsCoordinate, createEmpty, extend, Extent, getCenter, isEmpty } from "ol/extent";
import { transform } from "ol/proj";
import Zoom from "ol/control/Zoom";
import { DialogService, DynamicDialogRef } from "primeng/dynamicdialog";

import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import {
  CapaConsultable,
  ConsultaCapasGisService,
  DescargaShapeGisService,
  GisConfigService,
  WGS84,
} from "../../../core/gis";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import {
  MapEstilosFactory,
  RADIOS_LECTURA,
} from "../../../shared/mapa/mapa-estilos";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { elementoPropioEn } from "../../../shared/mapa/elemento-bajo-cursor";
import { elegirElementoEnPixel } from "../../../shared/mapa/elegir-elemento-en-pixel";
import { ZonaDeClientes, ZonasDeClientesService } from "../../../core/gis/zonas-de-clientes.service";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import { ColumnaListado, FilaListado, direccionDe } from "../../../shared/utils/listado-excel";
import { ExcelService } from "@host/_servicios/reportes/excel.service";
import { crearFeaturePunto, extraerCoordenada } from "../../../shared/mapa/geo.utils";
import { FiltroPadronClientesTipoActividadRequest } from "@host/_models/vektors/Catastro/FiltroPadronClientesTipoActividadRequest";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { crearCapaWms, crearCapaOsm, crearCapaSatelital, CAPAS_BASE_UI } from "../../../shared/mapa/capas";
import { coordenadaLonLat, abrirGoogleStreetView } from "../../../shared/mapa/street-view";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";
import { abrirVistaPreviaShape } from "../../../shared/dialogos/vista-previa-shape.dialog";
import { grupoDeEstadoServicio } from "../../../shared/constantes/estados-servicio";
import {
  contarPorGrupo,
  EntradaLeyenda,
  fondoMuestra,
  GrupoLeyenda,
  LeyendaGruposComponent,
} from "../../../shared/components/leyenda-grupos/leyenda-grupos.component";
import { CapaShape, ColumnaShape } from "../../../shared/utils/shapefile";

import { FotosFichaClienteComponent } from "../../../shared/components/fotos-ficha-cliente/fotos-ficha-cliente.component";
const TOLERANCIA_CLIC_PX = 5;

const COLUMNAS_TABLA_PADRON: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "propietario", titulo: "Titular", anchoExcel: 35 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 35 },
  { campo: "codsector", titulo: "Sector", anchoExcel: 8 },
  { campo: "codmza", titulo: "Mza", anchoExcel: 8 },
  { campo: "nrolote", titulo: "Lote", anchoExcel: 8 },
  { campo: "nromed", titulo: "Medidor", anchoExcel: 15 },
  { campo: "tarifa", titulo: "Categoría", anchoExcel: 22 },
  { campo: "actividad", titulo: "Actividad", anchoExcel: 22 },
  { campo: "estadoservicio", titulo: "Estado del servicio", anchoExcel: 18 },
  { campo: "tiposervicio", titulo: "Tipo de servicio", anchoExcel: 18 },
  { campo: "tipousuario", titulo: "Tipo de usuario", anchoExcel: 20 },
  { campo: "consumo", titulo: "Consumo", anchoExcel: 10 },
  { campo: "reservorio", titulo: "Reservorio", anchoExcel: 20 },
  { campo: "distrito", titulo: "Distrito", anchoExcel: 22 },
];

// Las mismas columnas del listado; los nombres de columna de un .dbf no pasan de 10 caracteres.
const COLUMNAS_SHAPE_PADRON: ColumnaShape[] = [
  { nombre: "codcliente", campo: "codcliente" },
  { nombre: "titular", campo: "propietario" },
  { nombre: "direccion", campo: "direccion" },
  { nombre: "sector", campo: "codsector" },
  { nombre: "manzana", campo: "codmza" },
  { nombre: "lote", campo: "nrolote" },
  { nombre: "medidor", campo: "nromed" },
  { nombre: "categoria", campo: "tarifa" },
  { nombre: "actividad", campo: "actividad" },
  { nombre: "estado", campo: "estadoservicio" },
  { nombre: "tipo_serv", campo: "tiposervicio" },
  { nombre: "consumo", campo: "consumo" },
  { nombre: "reservorio", campo: "reservorio" },
  { nombre: "distrito", campo: "distrito" },
];

@Component({
  selector: "app-padron-de-clientes",
  standalone: true,
  imports: [FotosFichaClienteComponent, 
    CapasSidebarComponent,
    PanelesMapaGisComponent,
    CommonModule,
    FormsModule,
    ButtonModule,
    ToastModule,
    SelectModule,
    InputTextModule,
    LeyendaGruposComponent,
  ],
  templateUrl: "./padron-de-clientes.component.html",
  styleUrl: "./padron-de-clientes.component.scss",
  providers: [MessageService, DialogService],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class PadronDeClientesComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  private readonly destroyRef = inject(DestroyRef);

  private readonly cicloCambiado = new Subject<void>();
  private readonly sucursalCambiada = new Subject<void>();
  private readonly busquedaIniciada = new Subject<void>();
  private promesaTiposUsuario?: Promise<void>;
  private readonly gis = inject(GisConfigService);
  private readonly facturacionService = inject(FacturacionService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  private readonly descargaShapeGis = inject(DescargaShapeGisService);
  private readonly excelService = inject(ExcelService);
  private readonly zonasDeClientesService = inject(ZonasDeClientesService);
  private readonly router = inject(Router);
  controladorGis?: ControladorMapaGis;
  private readonly estilos = new MapEstilosFactory();

  volverAlMain(): void {
    volverAlMainGeoreferencia(this.router);
  }
  private detenerObservadorMapa?: () => void;

  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;
  @ViewChild("mapContainer", { static: false })
  private mapContainer!: ElementRef<HTMLDivElement>;

  map!: OlMap;
  usuariosLayer!: VectorImageLayer<VectorSource>;
  lotesLayer!: TileLayer<TileWMS>;
  sectoresComercialesLayer!: TileLayer<TileWMS>;
  callesLayer!: TileLayer<TileWMS>;
  manzanasLayer!: TileLayer<TileWMS>;
  osmLayer!: TileLayer<OSM>;
  satelitalLayer!: TileLayer<XYZ>;

  private registroCapas: Record<string, BaseLayer> = {};
  private capasVector: (VectorLayer<VectorSource> | VectorImageLayer<VectorSource>)[] = [];

  // Al entrar desde el menú los filtros ya están a la vista; se cierran solos al procesar.
  filtrosVisible = true;
  baseActive: string | null = "osm";
  cargando = false;
  descargandoShape = false;

  resultadoBusquedaJson: any[] = [];
  totalClientes = 0;
  totalSinCoordenadas = 0;

  entradasLeyenda: EntradaLeyenda[] = [];
  /** Estado elegido en la leyenda: el mapa muestra solo ese y lo encuadra. `null` = todos. */
  grupoFiltrado: string | null = null;
  mostrarLeyenda = true;

  dataCiclos: any[] = [];
  listaSucursales: any[] = [];
  listaSectores: any[] = [];
  listaEstadoServicio: any[] = [];
  listaTipoServicio: any[] = [];
  listaTarifas: any[] = [];
  listaUrbanizaciones: any[] = [];
  listaActividades: any[] = [];
  listaTipoUsuario: any[] = [];
  private reservorios: ZonaDeClientes[] = [];
  private distritos: ZonaDeClientes[] = [];
  listaReservorios: ZonaDeClientes[] = [];
  listaDistritos: ZonaDeClientes[] = [];

  selectedCiclo: any = null;
  selectedSucursal: any = null;
  selectedSector: any = null;
  selectedEstadoServicio: any = null;
  selectedTipoServicio: any = null;
  selectedTarifa: any = null;
  selectedUrbanizacion: any = null;
  selectedActividad: any = null;
  selectedTipoUsuario: any = null;
  selectedReservorio = "ALL";
  selectedDistrito = "ALL";

  mostrarSearchPanel = false;
  searchCodCliente = "";
  isBusquedaClienteActiva = false;
  resultadoBusquedaOriginalJson: any[] | undefined = undefined;

  clienteSeleccionado: any = null;
  featureSeleccionado: Feature | null = null;
  ref: DynamicDialogRef | null | undefined;

  readonly baseLayers = CAPAS_BASE_UI;

  commercialLayers = [
    { id: "usuarios", label: "Usuarios", active: true },
    { id: "lotes", label: "Lotes", active: true },
    { id: "sectores", label: "Sectores Comerciales", active: false },
    { id: "manzanas", label: "Manzanas", active: false },
    { id: "calles", label: "Calles", active: false },
  ];

  constructor(
    private catastroService: CatastroService,
    private consulGenericService: ConsulGenericService,
    private sucursalesService: SucursalesService,
    private sectoresCicloService: SectoresCicloService,
    private tarifasService: TarifasService,
    private urbamaeService: UrbamaeService,
    private tipoUsuarioService: TipousuarioService,
    private messageService: MessageService,
    private dialogService: DialogService,
  ) {}

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    this.crearMapa();

    forkJoin([this.zonasDeClientesService.reservorios(), this.zonasDeClientesService.distritos()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([reservorios, distritos]) => {
        this.reservorios = reservorios;
        this.distritos = distritos;
        this.cargarZonasDeLaSucursal();
      });

    forkJoin({
      ciclos: this.consulGenericService
        .getconsultaService("CCO", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      estadoServicio: this.consulGenericService
        .getconsultaService("TES", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      tipoServicio: this.consulGenericService
        .getconsultaService("TSE", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      actividades: this.consulGenericService
        .getconsultaService("TAC", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      tipoUsuario: this.tipoUsuarioService
        .drop()
        .pipe(catchError(() => of<any[]>([]))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({
          ciclos,
          estadoServicio,
          tipoServicio,
          actividades,
          tipoUsuario,
        }) => {
          this.dataCiclos = [
            { codigo: "ALL", descripcion: "TODOS", codemp: "ALL", estareg: 1 },
            ...ciclos,
          ];
          if (this.dataCiclos.length > 0) {
            this.selectedCiclo = this.dataCiclos[1] || this.dataCiclos[0];
            this.onCicloChange();
          }

          this.listaEstadoServicio = [
            { codigo: "ALL", descripcion: "TODOS" },
            ...estadoServicio,
          ];
          this.selectedEstadoServicio = "ALL";

          this.listaTipoServicio = [
            { codigo: "ALL", descripcion: "TODOS" },
            ...tipoServicio,
          ];
          this.selectedTipoServicio = "ALL";

          this.listaActividades = [
            { codigo: "ALL", descripcion: "TODOS" },
            ...actividades,
          ];
          this.selectedActividad = "ALL";

          this.listaTipoUsuario = [
            { tipousuario: "ALL", descripcion: "TODOS" },
            ...(tipoUsuario || []),
          ];
          this.selectedTipoUsuario = "ALL";
        },
        error: (err) => {
          console.error("Error cargando catálogos iniciales:", err);
          this.avisar(
            "error",
            "Error",
            "Error al cargar catálogos iniciales. Revisa tu conexión.",
          );
        },
      });
  }

  onCicloChange(): void {
    this.cicloCambiado.next();
    this.sucursalCambiada.next();
    this.selectedSucursal = null;
    this.selectedSector = null;
    this.listaSucursales = [];
    this.listaSectores = [];
    this.listaTarifas = [];
    this.listaUrbanizaciones = [];
    if (!this.selectedCiclo) return;

    this.sucursalesService
      .drop_sucursales_x_ciclo(this.selectedCiclo.codigo)
      .pipe(takeUntil(this.cicloCambiado), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.listaSucursales = data || [];
          if (this.listaSucursales.length > 0) {
            this.selectedSucursal = this.listaSucursales[0];
            this.onSucursalChange();
          }
        },
        error: (err) => {
          console.error("Error al cargar sucursales:", err);
          this.listaSucursales = [];
        },
      });
  }

  onSucursalChange(): void {
    this.sucursalCambiada.next();
    this.selectedSector = null;
    this.selectedTarifa = null;
    this.selectedUrbanizacion = null;
    this.listaSectores = [];
    this.listaTarifas = [];
    this.listaUrbanizaciones = [];

    this.cargarZonasDeLaSucursal();

    if (!this.selectedSucursal) return;

    const sucursalCode = this.selectedSucursal.codsuc;

    this.tarifasService
      .drop(sucursalCode)
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          const uniqueData = (data || []).filter(
            (item: any, index: number, self: any[]) =>
              index === self.findIndex((t) => t.nomtar === item.nomtar),
          );
          this.listaTarifas = [
            { catetar: "ALL", nomtar: "TODOS", codigo: "ALL" },
            ...uniqueData,
          ];
          this.selectedTarifa = "ALL";
        },
        error: (err) => console.error("Error al cargar tarifas:", err),
      });

    if (
      this.selectedSucursal.codsuc === "ALL" ||
      this.selectedCiclo.codigo === "ALL"
    ) {
      this.listaSectores = [{ codsector: "ALL", descripcion: "TODOS" }];
      this.selectedSector = this.listaSectores[0];
      return;
    }

    this.sectoresCicloService
      .drop_sectores_x_ciclo(
        this.selectedSucursal.codsuc,
        this.selectedCiclo.codigo,
      )
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.listaSectores = [
            { codsector: "ALL", descripcion: "TODOS" },
            ...(data || []),
          ];
          this.selectedSector = this.listaSectores[0];
        },
        error: (err) => {
          console.error("Error al cargar sectores:", err);
          this.listaSectores = [{ codsector: "ALL", descripcion: "TODOS" }];
          this.selectedSector = this.listaSectores[0];
        },
      });

    this.urbamaeService
      .drop_x_sucursales(this.selectedSucursal.codsuc)
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.listaUrbanizaciones = [
            { codurbaso: "ALL", descripcionurba: "TODOS" },
            ...(data || []),
          ];
          this.selectedUrbanizacion = "ALL";
        },
        error: (err) => console.error("Error al cargar urbanizaciones:", err),
      });
  }

  // El código del reservorio se repite entre sucursales: solo se ofrecen los de la elegida.
  private cargarZonasDeLaSucursal(): void {
    this.selectedReservorio = "ALL";
    this.selectedDistrito = "ALL";
    this.listaReservorios = this.opcionesDeZona(this.reservorios, "SIN RESERVORIO");
    this.listaDistritos = this.opcionesDeZona(this.distritos, "SIN DISTRITO");
  }

  private opcionesDeZona(zonas: ZonaDeClientes[], sinZona: string): ZonaDeClientes[] {
    const codsuc = this.selectedSucursal?.codsuc ?? "";
    const propias = zonas.filter((zona) => zona.codsuc === codsuc);
    const todos = { codsuc, codigo: "ALL", descripcion: "TODOS" };
    if (propias.length === 0) return [todos];
    return [
      todos,
      ...propias,
      { codsuc, codigo: "SIN", descripcion: sinZona },
    ];
  }

  getDescReservorio(): string {
    return this.listaReservorios.find((zona) => zona.codigo === this.selectedReservorio)?.descripcion ?? "TODOS";
  }

  getDescDistrito(): string {
    return this.listaDistritos.find((zona) => zona.codigo === this.selectedDistrito)?.descripcion ?? "TODOS";
  }

  getDescEstadoServicio(): string {
    return (
      this.listaEstadoServicio?.find(
        (e) => e.codigo === this.selectedEstadoServicio,
      )?.descripcion ?? "TODOS"
    );
  }

  getDescTipoUsuario(): string {
    return (
      this.listaTipoUsuario?.find(
        (e) => e.tipousuario === this.selectedTipoUsuario,
      )?.descripcion ?? "TODOS"
    );
  }

  getDescTipoServicio(): string {
    return (
      this.listaTipoServicio?.find(
        (e) => e.codigo === this.selectedTipoServicio,
      )?.descripcion ?? "TODOS"
    );
  }

  getDescTarifa(): string {
    return (
      this.listaTarifas?.find((e) => e.catetar === this.selectedTarifa)
        ?.nomtar ?? "TODOS"
    );
  }

  getTarifaName(catetar: string): string {
    if (!catetar) return "";
    const tarifa = this.listaTarifas?.find((t) => t.catetar === catetar);
    return tarifa ? tarifa.nomtar : "";
  }

  getDescUrbanizacion(): string {
    return (
      this.listaUrbanizaciones?.find(
        (e) => e.codurbaso === this.selectedUrbanizacion,
      )?.descripcionurba ?? "TODOS"
    );
  }

  getDescActividad(): string {
    return (
      this.listaActividades?.find((e) => e.codigo === this.selectedActividad)
        ?.descripcion ?? "TODOS"
    );
  }

  procesar(): void {
    if (!this.selectedCiclo || !this.selectedSucursal) {
      this.avisar(
        "warn",
        "Aviso de usuario",
        "Debe seleccionar Ciclo y Sucursal",
      );
      return;
    }

    this.busquedaIniciada.next();
    this.promesaTiposUsuario = undefined;
    this.cargando = true;
    const toNull = (val: any, key?: string) =>
      !val || val === "ALL" ? null : val;

    const filtro: FiltroPadronClientesTipoActividadRequest = {
      codciclo: toNull(this.selectedCiclo.codigo),
      codsuc: toNull(this.selectedSucursal.codsuc),
      codsector: toNull(this.selectedSector?.codsector),
      estservicio: toNull(this.selectedEstadoServicio),
      tiposervicio: toNull(this.selectedTipoServicio),
      catetar: toNull(this.selectedTarifa),
      urbani: toNull(this.selectedUrbanizacion),
      tipousuario: toNull(this.selectedTipoUsuario),
      actividad: toNull(this.selectedActividad),
      reservorio: toNull(this.selectedReservorio),
      distrito: toNull(this.selectedDistrito),
    };

    this.catastroService
      .listarPadronActividad(filtro)
      .pipe(takeUntil(this.busquedaIniciada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.cargando = false;
          this.filtrosVisible = false;
          if (!response.success) {
            this.resultadoBusquedaJson = [];
            this.limpiarCapas();
            this.avisar("error", "Error", this.mensajeDeError(response.mensaje));
            return;
          }
          if (response.data && response.data.length > 0) {
            this.resultadoBusquedaJson = response.data;
            this.actualizarCapasComerciales();
            this.enriquecerTiposUsuario(filtro, response.data);
            this.enriquecerConsumos(filtro, response.data);
          } else {
            this.resultadoBusquedaJson = [];
            this.limpiarCapas();
            this.avisar(
              "info",
              "Resultados",
              "No se encontraron registros con los filtros seleccionados",
            );
          }
        },
        error: (err) => {
          console.error("Error al cargar padrón de clientes:", err);
          this.cargando = false;
          this.limpiarCapas();
          this.resultadoBusquedaJson = [];
          this.avisar(
            "error",
            "Error",
            "Ocurrió un error al cargar el padrón de clientes",
          );
        },
      });
  }

  limpiar(): void {
    this.busquedaIniciada.next();
    this.promesaTiposUsuario = undefined;
    this.selectedCiclo = this.dataCiclos[1] || this.dataCiclos[0];
    this.onCicloChange();
    this.selectedEstadoServicio = "ALL";
    this.selectedTipoServicio = "ALL";
    this.selectedActividad = "ALL";
    this.selectedTipoUsuario = "ALL";
    this.limpiarCapas();
    this.resultadoBusquedaJson = [];
  }

  private actualizarCapasComerciales(fitBounds = true): void {
    this.estilos.limpiar();
    this.limpiarCapas();

    const registros = this.resultadoBusquedaJson || [];
    this.totalClientes = registros.length;
    if (registros.length === 0) return;

    const featuresUsr = registros
      .map((registro) => {
        const punto = crearFeaturePunto(registro, ORIGENES_COORDENADA.usuario);
        punto?.set("_grupo", grupoDeEstadoServicio(registro.estadoservicio));
        return punto;
      })
      .filter((f): f is Feature => f !== null);
    this.usuariosLayer.getSource()!.addFeatures(featuresUsr);
    this.entradasLeyenda = contarPorGrupo(registros.map((registro) => grupoDeEstadoServicio(registro.estadoservicio)));

    this.totalSinCoordenadas = registros.length - featuresUsr.length;

    this.ajustarVista(fitBounds);
  }

  private ajustarVista(fitBounds: boolean): void {
    const srcUsuarios = this.usuariosLayer.getSource()!;

    if (srcUsuarios.getFeatures().length === 0) {
      this.avisar(
        "info",
        "Aviso",
        "No se encontraron coordenadas para los clientes",
      );
      return;
    }

    if (fitBounds) {
      const extent = srcUsuarios.getExtent();
      this.map
        .getView()
        .fit(extent!, { duration: 800, maxZoom: 18, padding: [60, 60, 60, 60] });
    }
    // Sin encuadre es la búsqueda de un cliente: avisar "clientes cargados" ahí solo confunde.
    if (!fitBounds) return;
    this.avisar(
      "success",
      "Proceso completado",
      "Clientes cargados en el mapa",
    );
  }

  private limpiarCapas(): void {
    this.capasVector.forEach((capa) => capa?.getSource()?.clear());
    this.controladorGis?.descartarListado();
    this.totalClientes = 0;
    this.totalSinCoordenadas = 0;
    this.entradasLeyenda = [];
    this.grupoFiltrado = null;
  }

  /** Como los estados de Seguimiento de programa: clic filtra y lleva al grupo, otro clic vuelve a todos. */
  filtrarPorGrupo(clave: string): void {
    this.grupoFiltrado = this.grupoFiltrado === clave ? null : clave;
    const grupoSeleccionado = this.featureSeleccionado?.get("_grupo") as GrupoLeyenda | undefined;
    if (this.grupoFiltrado && grupoSeleccionado && grupoSeleccionado.clave !== this.grupoFiltrado) this.cerrarPopup();
    this.refrescarCapasVector();

    const extension = createEmpty();
    this.usuariosLayer.getSource()!.getFeatures().forEach((punto) => {
      const grupo = punto.get("_grupo") as GrupoLeyenda | undefined;
      if (grupo && (!this.grupoFiltrado || grupo.clave === this.grupoFiltrado)) {
        extend(extension, punto.getGeometry()!.getExtent());
      }
    });
    if (!isEmpty(extension)) {
      this.map.getView().fit(extension, { duration: 700, maxZoom: 18, padding: [120, 120, 120, 340] });
    }
  }

  /** Muestra de color del estado de servicio, igual que en la leyenda del GIS. */
  fondoEstado(codigo: unknown): string {
    return fondoMuestra(grupoDeEstadoServicio(codigo));
  }

  ngAfterViewInit(): void {
    this.capasSidebar?.conectarMapa(this.map);

    requestAnimationFrame(() => {
      const el = this.mapContainer?.nativeElement;
      if (!el) return;
      this.map.setTarget(el);
      this.map.updateSize();
      this.detenerObservadorMapa = observarTamanoMapa(this.map, el);
    });
  }

  ngOnDestroy(): void {
    this.detenerObservadorMapa?.();
    this.controladorGis?.destruir();
    this.map?.setTarget(undefined);
    this.ref?.close();
  }

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  abrirBusqueda(): void {
    this.mostrarSearchPanel = true;
    this.searchCodCliente = "";
  }

  cerrarBusqueda(): void {
    this.mostrarSearchPanel = false;
    this.reiniciarBusqueda();
  }

  reiniciarBusqueda(): void {
    this.searchCodCliente = "";
    this.controladorGis?.quitarPredio();
    if (this.isBusquedaClienteActiva) {
      this.isBusquedaClienteActiva = false;
      if (this.resultadoBusquedaOriginalJson !== undefined) {
        this.resultadoBusquedaJson = this.resultadoBusquedaOriginalJson;
        this.resultadoBusquedaOriginalJson = undefined;
      }
      this.actualizarCapasComerciales();
    }
  }

  buscarPorCodCliente(): void {
    const query = String(this.searchCodCliente || "").trim();
    if (!query) {
      this.reiniciarBusqueda();
      return;
    }

    const feature = this.usuariosLayer
      ?.getSource()
      ?.getFeatures()
      .find((f) => {
        const fc = String(
          f.get("codcliente") || f.get("nroSuministro") || "",
        ).trim();
        return fc === query;
      });

    if (feature) {
      if (!this.isBusquedaClienteActiva) {
        this.resultadoBusquedaOriginalJson = this.resultadoBusquedaJson;
        this.isBusquedaClienteActiva = true;
      }

      const userFeature = this.resultadoBusquedaOriginalJson?.find(
        (r: any) =>
          String(r.codcliente || r.nroSuministro || "").trim() === query,
      );

      if (userFeature) {
        this.resultadoBusquedaJson = [userFeature];
        this.actualizarCapasComerciales(false);

        const refound = this.usuariosLayer
          ?.getSource()
          ?.getFeatures()
          .find(
            (f) =>
              String(
                f.get("codcliente") || f.get("nroSuministro") || "",
              ).trim() === query,
          );

        if (refound) {
          const geom = refound.getGeometry();
          if (geom) {
            this.map.getView().animate({
              center: getCenter(geom.getExtent()),
              zoom: 21,
              duration: 800,
            });
          }
          this.seleccionarFeature(refound);
        }
        this.controladorGis?.marcarPredio(query);
      }
      return;
    }

    if (!this.selectedSucursal) return;

    this.cargando = true;
    this.catastroService
      .buscarClienteActividad({
        codsuc: this.selectedSucursal.codsuc,
        codcliente: Number(query),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.cargando = false;
          if (!response.success) {
            this.avisar("error", "Error", this.mensajeDeError(response.mensaje));
            return;
          }
          if (response.data) {
            if (!this.isBusquedaClienteActiva) {
              this.resultadoBusquedaOriginalJson = this.resultadoBusquedaJson;
              this.isBusquedaClienteActiva = true;
            }
            this.resultadoBusquedaJson = [response.data];
            this.searchCodCliente = "";
            this.actualizarCapasComerciales(false);
            if (!this.getTipoUsuarioName(response.data) || !this.consumoPositivo(response.data["consumo"])) {
              const codsuc = this.selectedSucursal.codsuc;
              const registro = response.data as Record<string, unknown>;
              const carga = new Promise<void>((resolve) => {
                this.catastroService
                  .buscarClienteCatastro({ codsuc, codcliente: Number(query) })
                  .pipe(
                    catchError(() => of(null)),
                    takeUntilDestroyed(this.destroyRef),
                    finalize(resolve),
                  )
                  .subscribe((catResp) => {
                    const cat = catResp?.data?.[0];
                    if (!cat) return;
                    let actualizado = false;
                    const codigo = cat.tipousuario?.trim();
                    if (codigo && !this.getTipoUsuarioName(registro)) {
                      registro["tipousuario"] = codigo;
                      actualizado = true;
                    }
                    const consumo = this.extraerConsumo(cat as unknown as Record<string, unknown>);
                    if (consumo !== undefined && !this.consumoPositivo(registro["consumo"])) {
                      registro["consumo"] = consumo;
                      actualizado = true;
                    }
                    if (actualizado) this.controladorGis?.refrescarListado();
                  });
              });
              this.registrarEnriquecimiento(carga);
            }

            const coord = extraerCoordenada(
              response.data,
              ORIGENES_COORDENADA["usuario"],
            );
            if (coord) {
              this.map
                .getView()
                .animate({ center: coord, zoom: 21, duration: 600 });
            }

            const refound = this.usuariosLayer
              ?.getSource()
              ?.getFeatures()
              .find(
                (f) =>
                  String(
                    f.get("codcliente") || f.get("nroSuministro") || "",
                  ).trim() === query,
              );
            if (refound) {
              this.seleccionarFeature(refound);
            }
            this.controladorGis?.marcarPredio(query);
          } else {
            this.avisar(
              "warn",
              "Aviso",
              "No se encontró un usuario con ese código.",
            );
          }
        },
        error: (err) => {
          this.cargando = false;
          this.avisar(
            "error",
            "Error",
            "Ocurrió un error al buscar el cliente.",
          );
        },
      });
  }

  // MAPA

  private crearMapa(): void {
    this.osmLayer = crearCapaOsm(this.baseActive === "osm");
    this.satelitalLayer = crearCapaSatelital(this.baseActive === "satelital");

    this.lotesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("lotes"), true);
    this.sectoresComercialesLayer = crearCapaWms(this.gis.urlWms(),
      this.gis.capa("sectoresComerciales"),
      false,
    );
    this.callesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("calles"), false);
    this.manzanasLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("manzanas"), false);

    const zoomActual = () => this.map?.getView().getZoom() ?? 14;

    // Como imagen: al mover o acercar el mapa se desplaza una sola imagen en vez de redibujar en cada cuadro
    // los miles de clientes del padrón, que es lo que congelaba la pantalla.
    this.usuariosLayer = new VectorImageLayer({
      source: new VectorSource(),
      visible: true,
      imageRatio: 1.5,
      style: (f) => {
        const grupo = f.get("_grupo") as GrupoLeyenda | undefined;
        if (this.grupoFiltrado && grupo?.clave !== this.grupoFiltrado) return undefined;
        return this.estilos.punto({
          forma: "circulo",
          color: grupo?.color ?? "#3b82f6",
          zoom: zoomActual(),
          seleccionado: f === this.featureSeleccionado,
          etiqueta: f.get("codcliente") || f.get("nroSuministro"),
          ...RADIOS_LECTURA,
        });
      },
    });

    this.capasVector = [this.usuariosLayer];

    this.registroCapas = {
      usuarios: this.usuariosLayer,
      lotes: this.lotesLayer,
      sectores: this.sectoresComercialesLayer,
      calles: this.callesLayer,
      manzanas: this.manzanasLayer,
    };

    this.map = new OlMap({
      layers: [
        this.osmLayer,
        this.satelitalLayer,
        this.manzanasLayer,
        this.lotesLayer,
        this.sectoresComercialesLayer,
        this.callesLayer,
        this.usuariosLayer,
      ],
      view: new View({
        projection: this.gis.proyeccionMapa,
        center: this.gis.vista.centro,
        zoom: this.gis.vista.zoom,
      }),
      controls: [new Zoom()],
    });

    this.controladorGis = new ControladorMapaGis(this.map, {
      consulta: this.consultaCapasGis,
      gis: this.gis,
      capasComerciales: () => this.capasComercialesConsultables(),
      capasTecnicas: () => this.capasSidebar?.capasTecnicasConsultables() ?? [],
      avisar: (detalle) => this.avisar("info", "Aviso", detalle),
      listado: {
        columnas: COLUMNAS_TABLA_PADRON,
        tituloReporte: "PADRÓN DE CLIENTES",
        nombreArchivo: "padron_clientes_area_",
        origen: ORIGENES_COORDENADA.usuario,
        registros: () => this.resultadoBusquedaJson ?? [],
        aFila: (registro) => this.aFilaTabla(registro),
        subcabecera: () => [
          `Ciclo: ${this.selectedCiclo?.descripcion ?? "-"}`,
          `Sucursal: ${this.selectedSucursal?.nombre ?? "-"}`,
          `Sector: ${this.selectedSector?.descripcion ?? "TODOS"}`,
          `Estado Servicio: ${this.getDescEstadoServicio()}`,
          `Tipo Servicio: ${this.getDescTipoServicio()}`,
          `Categoría: ${this.getDescTarifa()}`,
          `Urbanización: ${this.getDescUrbanizacion()}`,
          `Tipo Actividad: ${this.getDescActividad()}`,
          `Tipo de Usuario: ${this.getDescTipoUsuario()}`,
        ],
        excelService: this.excelService,
      },
    });

    this.initClick();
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

  toggleCommercialLayer(layerOption: any): void {
    layerOption.active = !layerOption.active;
    const capa = this.registroCapas[layerOption.id];
    if (capa) {
      capa.setVisible(layerOption.active);
    }
  }

  onSidebarToggle(): void {
    setTimeout(() => {
      this.map?.updateSize();
    }, 300);
  }

  private initClick(): void {
    this.map.on("singleclick", async (evt) => {
      if (estaUsandoHerramientas(this.map)) return;
      const elegidoEnPunto = await elegirElementoEnPixel(this.map, evt.pixel, (capa) => !capa.get("isDrawLayer") && !capa.get(MARCA_CAPA_RESALTADO), TOLERANCIA_CLIC_PX);
      // Varios puntos encimados (clientes de un mismo lote) y se cerró la lista sin elegir: no se hace nada.
      if (elegidoEnPunto === null) return;
      const feature = elegidoEnPunto?.elemento;

      if (feature) {
        this.seleccionarFeature(feature);
      } else {
        this.cerrarPopup();
        this.controladorGis?.consultarPunto(evt.coordinate);
      }
    });
  }

  private aFilaTabla(registro: Record<string, unknown>): FilaListado {
    const direccion = direccionDe(registro);
    const catetar = String(registro["catetar"] ?? "");
    const tipousuario = this.getTipoUsuarioName(registro);
    return { ...registro, direccion, tarifa: this.getTarifaName(catetar) || catetar, tipousuario };
  }

  private getTipoUsuarioName(registro: Record<string, unknown>): string | undefined {
    const porClave = new Map<string, string>();
    for (const [clave, valor] of Object.entries(registro)) {
      if (valor === null || valor === undefined) continue;
      const texto = String(valor).trim();
      if (texto !== "") porClave.set(clave.toLowerCase().replace(/_/g, ""), texto);
    }

    for (const claveDesc of [
      "destipousuario",
      "desctipousuario",
      "descripciontipousuario",
      "nombretipousuario",
      "destipousu",
      "desctipousu",
    ]) {
      const desc = porClave.get(claveDesc);
      if (desc) return desc;
    }

    const codigo =
      porClave.get("tipousuario") ??
      porClave.get("codtipousuario") ??
      porClave.get("tipousu") ??
      porClave.get("codtipousu");
    if (!codigo) return undefined;

    const tipo = this.listaTipoUsuario?.find(
      (t) => t.tipousuario !== "ALL" && String(t.tipousuario ?? "").trim() === codigo,
    );
    return tipo?.descripcion || codigo;
  }

  /**
   * El SP `clientes/listar` filtra por `tipousuario` en base de datos, pero no devuelve esa columna en cada fila.
   * Completa el dato sobre cada registro independientemente de si el filtro quedó en "TODOS".
   */
  private enriquecerTiposUsuario(
    filtroBase: FiltroPadronClientesTipoActividadRequest,
    registros: Record<string, unknown>[],
  ): void {
    if (registros.some((r) => Boolean(this.getTipoUsuarioName(r)))) return;

    if (filtroBase.tipousuario) {
      const desc =
        this.listaTipoUsuario?.find(
          (t) => String(t.tipousuario ?? "").trim() === filtroBase.tipousuario,
        )?.descripcion || filtroBase.tipousuario;
      for (const registro of registros) {
        registro["tipousuario"] = desc;
      }
      this.controladorGis?.refrescarListado();
      return;
    }

    const tiposReales = (this.listaTipoUsuario ?? []).filter(
      (t) => t.tipousuario && t.tipousuario !== "ALL",
    );
    if (tiposReales.length === 0) return;

    const peticiones = tiposReales.map((tipo) =>
      this.catastroService
        .listarPadronActividad({ ...filtroBase, tipousuario: tipo.tipousuario })
        .pipe(catchError(() => of(null))),
    );

    const carga = new Promise<void>((resolve) => {
      forkJoin(peticiones)
        .pipe(
          takeUntil(this.busquedaIniciada),
          takeUntilDestroyed(this.destroyRef),
          finalize(resolve),
        )
        .subscribe((respuestas) => {
          const porCliente = new Map<string, string>();
          respuestas.forEach((resp, idx) => {
            const tipo = tiposReales[idx];
            const desc = tipo.descripcion || tipo.tipousuario;
            for (const item of resp?.data ?? []) {
              const cod = String(item?.codcliente ?? "").trim();
              if (cod && !porCliente.has(cod)) porCliente.set(cod, desc);
            }
          });
          for (const registro of registros) {
            if (this.getTipoUsuarioName(registro)) continue;
            const cod = String(registro["codcliente"] ?? "").trim();
            const desc = porCliente.get(cod);
            if (desc) registro["tipousuario"] = desc;
          }
          this.controladorGis?.refrescarListado();
        });
    });
    this.registrarEnriquecimiento(carga);
  }

  /**
   * Si `clientes/listar` llega sin consumos positivos, consulta seguimiento comercial
   * (periodo actual y, si viene vacío, mes anterior) para completar `consumo` por cliente.
   */
  private enriquecerConsumos(
    filtroBase: FiltroPadronClientesTipoActividadRequest,
    registros: Record<string, unknown>[],
  ): void {
    if (registros.some((r) => this.consumoPositivo(r["consumo"]))) return;

    const toPercent = (v: string | null | undefined) => (v && v !== "ALL" ? v : "%");
    const hoy = new Date();
    const periodoActual = {
      anio: String(hoy.getFullYear()),
      mes: String(hoy.getMonth() + 1).padStart(2, "0"),
    };
    const mesAnteriorFecha = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    const periodoAnterior = {
      anio: String(mesAnteriorFecha.getFullYear()),
      mes: String(mesAnteriorFecha.getMonth() + 1).padStart(2, "0"),
    };

    const base = {
      codciclo: toPercent(filtroBase.codciclo),
      codsuc: toPercent(filtroBase.codsuc),
      codsector: toPercent(filtroBase.codsector),
      codest: toPercent(filtroBase.estservicio),
      tipserv: toPercent(filtroBase.tiposervicio),
      catet: toPercent(filtroBase.catetar),
    };

    const carga = new Promise<void>((resolve) => {
      this.facturacionService
        .listarFacturacionSeguimientoComercial({ ...base, ...periodoActual })
        .pipe(
          catchError(() => of(null)),
          switchMap((resp) => {
            const tieneDatos = (resp?.data ?? []).some(
              (item) => this.extraerConsumo(item) !== undefined,
            );
            return tieneDatos
              ? of(resp)
              : this.facturacionService
                  .listarFacturacionSeguimientoComercial({ ...base, ...periodoAnterior })
                  .pipe(catchError(() => of(null)));
          }),
          takeUntil(this.busquedaIniciada),
          takeUntilDestroyed(this.destroyRef),
          finalize(resolve),
        )
        .subscribe((resp) => {
          const porCliente = new Map<string, number>();
          for (const item of resp?.data ?? []) {
            const cod = String(item?.codcliente ?? "").trim();
            const valor = this.extraerConsumo(item);
            if (cod && valor !== undefined && !porCliente.has(cod)) {
              porCliente.set(cod, valor);
            }
          }
          if (porCliente.size === 0) return;

          let actualizado = false;
          for (const registro of registros) {
            if (this.consumoPositivo(registro["consumo"])) continue;
            const cod = String(registro["codcliente"] ?? "").trim();
            const valor = porCliente.get(cod);
            if (valor !== undefined) {
              registro["consumo"] = valor;
              actualizado = true;
            }
          }
          if (actualizado) this.controladorGis?.refrescarListado();
        });
    });
    this.registrarEnriquecimiento(carga);
  }

  private registrarEnriquecimiento(carga: Promise<void>): void {
    this.promesaTiposUsuario = this.promesaTiposUsuario
      ? Promise.all([this.promesaTiposUsuario, carga]).then(() => undefined)
      : carga;
  }

  private consumoPositivo(valor: unknown): boolean {
    if (valor === null || valor === undefined || valor === "") return false;
    const n = Number(valor);
    return Number.isFinite(n) && n > 0;
  }

  private extraerConsumo(item: Record<string, unknown> | null | undefined): number | undefined {
    if (!item) return undefined;
    const c = Number(item["consumo"]);
    const cf = Number(item["consumofac"]);
    if (item["consumo"] !== null && item["consumo"] !== undefined && item["consumo"] !== "" && Number.isFinite(c) && c > 0) {
      return c;
    }
    if (item["consumofac"] !== null && item["consumofac"] !== undefined && item["consumofac"] !== "" && Number.isFinite(cf) && cf > 0) {
      return cf;
    }
    if (item["consumo"] !== null && item["consumo"] !== undefined && item["consumo"] !== "" && Number.isFinite(c)) {
      return c;
    }
    if (item["consumofac"] !== null && item["consumofac"] !== undefined && item["consumofac"] !== "" && Number.isFinite(cf)) {
      return cf;
    }
    return undefined;
  }

  ubicarFilaEnMapa(fila: FilaListado): void {
    const codigo = String(fila["codcliente"] ?? "").trim();
    const punto = this.usuariosLayer
      ?.getSource()
      ?.getFeatures()
      .find((f) => String(f.get("codcliente") ?? "").trim() === codigo);
    if (!punto) {
      this.avisar("warn", "Aviso", `El cliente ${codigo} no tiene coordenadas para ubicarlo.`);
      return;
    }
    this.seleccionarFeature(punto);
    this.controladorGis?.encuadrarEnZonaLibre(punto.getGeometry()!.getExtent());
  }

  // Los dos popups ocupan el mismo lugar: abrir el del cliente cierra el de GIS.
  private seleccionarFeature(feature: Feature): void {
    this.controladorGis?.cerrarPopupGis();
    this.featureSeleccionado = feature;
    this.refrescarCapasVector();
    this.clienteSeleccionado = feature.getProperties();
  }

  cerrarPopup(): void {
    this.clienteSeleccionado = null;
    this.featureSeleccionado = null;
    this.refrescarCapasVector();
  }

  private refrescarCapasVector(): void {
    this.usuariosLayer?.changed();
  }

  abrirStreetView(x: unknown, y: unknown): void {
    const lonLat = coordenadaLonLat(x, y, this.gis.proyeccionUtm);
    if (!lonLat) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }
    abrirGoogleStreetView(lonLat);
  }

  verMasInformacion(codcliente: string | undefined): void {
    if (!codcliente) return;
    abrirConsultaUsuario(
      this.dialogService,
      codcliente,
      // Con "Todas" las sucursales el código de la sucursal sale del propio cliente.
      this.clienteSeleccionado?.codsuc || this.selectedSucursal?.codsuc,
    ).then((referencia) => (this.ref = referencia));
  }

  // SHAPE

  /** Muestra lo que tendrá el shape y descarga solo si el usuario confirma. */
  descargarShape(): void {
    if (this.descargandoShape) return;
    // Lo seleccionado (lote del clic o predio buscado) no queda resaltado al descargar.
    this.controladorGis?.quitarSeleccion();
    const extension = this.map.getView().calculateExtent(this.map.getSize());
    const capasGis = [
      ...this.capasComercialesConsultables(),
      ...(this.capasSidebar?.capasTecnicasConsultables() ?? []),
    ];
    const capasLocales = this.capasLocalesParaShape(extension);
    const nombreArchivo = `padron_clientes_${new Date().toISOString().slice(0, 10)}`;

    this.ref = abrirVistaPreviaShape(this.dialogService, {
      nombreArchivo,
      capasLocales,
      capasGis: this.descargaShapeGis.etiquetasCapasGis(capasGis),
    });
    this.ref?.onClose
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmado) => {
        if (confirmado) this.ejecutarDescargaShape(capasGis, capasLocales, extension, nombreArchivo);
      });
  }

  private async ejecutarDescargaShape(
    capasGis: CapaConsultable[],
    capasLocales: CapaShape[],
    extension: Extent,
    nombreArchivo: string,
  ): Promise<void> {
    this.descargandoShape = true;
    try {
      const { capas } = await this.descargaShapeGis.descargar({ capasGis, capasLocales, extension, nombreArchivo });
      if (capas.length === 0) {
        this.avisar("warn", "Sin datos", "Encienda al menos una capa con elementos en la zona que se ve.");
      } else {
        this.avisar("success", "Shape descargado", `Capas: ${capas.join(", ")}.`);
      }
    } catch (error) {
      this.avisar(
        "error",
        "No se pudo descargar",
        error instanceof Error ? error.message : "GeoServer no respondió. Intente de nuevo.",
      );
    } finally {
      this.descargandoShape = false;
    }
  }

  // Desde los registros y no desde los puntos pintados: los clientes de un mismo predio comparten un punto.
  private capasLocalesParaShape(extension: Extent): CapaShape[] {
    const aLonLat = (coordenada: number[]) => transform(coordenada, this.gis.proyeccionMapa, WGS84);
    const registros = this.usuariosLayer.getVisible() ? this.resultadoBusquedaJson ?? [] : [];
    return [
      {
        nombre: "padron_clientes",
        tipo: "punto",
        columnas: COLUMNAS_SHAPE_PADRON,
        elementos: registros.flatMap((registro) => {
          const coordenada = extraerCoordenada(registro, ORIGENES_COORDENADA.usuario);
          if (!coordenada || !containsCoordinate(extension, coordenada)) return [];
          return [{ coordenadas: [aLonLat(coordenada)], atributos: this.aFilaTabla(registro) }];
        }),
      },
    ];
  }

  // El backend responde 200 con success=false y el detalle en mensaje (p. ej. error SQL de la base GIS).
  private mensajeDeError(mensaje: string | undefined): string {
    return mensaje?.trim() || "Ocurrió un error al consultar el padrón de clientes";
  }

  /** Clic en la tarjeta "Clientes": Excel de todos los clientes cargados. */
  async descargarClientes(): Promise<void> {
    if (this.totalClientes === 0) return;
    await this.promesaTiposUsuario;
    const cantidad = await (this.controladorGis?.descargarTodos() ?? Promise.resolve(0));
    if (cantidad > 0) {
      this.avisar("success", "Excel descargado", `${cantidad} clientes exportados.`);
    }
  }

  /** Imprime el reporte ficha individual del cliente abierto en el popup. */
  imprimirFichaCliente(): void {
    if (!this.clienteSeleccionado) return;
    void this.controladorGis?.descargarPdfCliente(this.clienteSeleccionado);
  }

  /** Clic en la tarjeta "Sin Coord.": Excel de los clientes cargados que no se pintan en el mapa. */
  async descargarSinCoordenadas(): Promise<void> {
    if (this.totalSinCoordenadas === 0) return;
    await this.promesaTiposUsuario;
    const cantidad = await (this.controladorGis?.descargarSinCoordenadas() ?? Promise.resolve(0));
    if (cantidad === 0) {
      this.avisar("info", "Aviso", "Todos los registros cargados tienen coordenadas.");
    } else {
      this.avisar("success", "Excel descargado", `${cantidad} registros sin coordenadas.`);
    }
  }

  private avisar(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}
