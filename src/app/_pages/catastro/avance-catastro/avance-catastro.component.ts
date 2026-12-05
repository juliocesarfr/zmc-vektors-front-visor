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
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { forkJoin, of, Subject } from "rxjs";
import { catchError, takeUntil } from "rxjs/operators";
import { ButtonModule } from "primeng/button";
import { ToastModule } from "primeng/toast";
import { SelectModule } from "primeng/select";
import { InputTextModule } from "primeng/inputtext";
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
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import { createEmpty, extend, isEmpty } from "ol/extent";
import Zoom from "ol/control/Zoom";

import { CatastroService } from "@host/_servicios/vektors/catastro.service";
import { ConsulGenericService } from "@host/_servicios/consultaGeneral/consul-generic.service";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { SectoresCicloService } from "@host/_servicios/seguridad/sectores-ciclo.service";
import { ExcelService } from "@host/_servicios/reportes/excel.service";
import {
  ClienteAvanceCatastro,
  FiltroAvanceCatastroRequest,
} from "@host/_models/vektors/Catastro/AvanceCatastro";

import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import { CapaConsultable, ConsultaCapasGisService, GisConfigService } from "../../../core/gis";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import { MapEstilosFactory, RADIOS_LECTURA } from "../../../shared/mapa/mapa-estilos";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { elementoPropioEn } from "../../../shared/mapa/elemento-bajo-cursor";
import { elegirElementoEnPixel } from "../../../shared/mapa/elegir-elemento-en-pixel";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import {
  ColumnaListado,
  FilaListado,
  descargarListadoExcel,
  direccionDe,
} from "../../../shared/utils/listado-excel";
import { crearFeaturePunto } from "../../../shared/mapa/geo.utils";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { CAPAS_BASE_UI, crearCapaOsm, crearCapaSatelital, crearCapaWms } from "../../../shared/mapa/capas";
import { abrirGoogleStreetView, coordenadaLonLat } from "../../../shared/mapa/street-view";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";
import { grupoDeEstadoServicio } from "../../../shared/constantes/estados-servicio";
import { fondoMuestra } from "../../../shared/components/leyenda-grupos/leyenda-grupos.component";
import { FotosFichaClienteComponent } from "../../../shared/components/fotos-ficha-cliente/fotos-ficha-cliente.component";

const TOLERANCIA_CLIC_PX = 5;
const COLOR_TOMADO = "#16a34a";
const COLOR_FALTA = "#dc2626";

type FiltroCatastro = "todos" | "tomados" | "faltan";
type OrdenManzanas = "avance" | "codigo";

/** Avance de una manzana: la unidad con que se reparte y se revisa el barrido en campo. */
export interface AvanceManzana {
  clave: string;
  codsector: string;
  nombresector: string;
  codmza: string;
  total: number;
  tomados: number;
  faltan: number;
  porcentaje: number;
}

const COLUMNAS_CLIENTES: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "catastro", titulo: "Catastro", anchoExcel: 14 },
  { campo: "codsector", titulo: "Sector", anchoExcel: 8 },
  { campo: "codmza", titulo: "Mza", anchoExcel: 8 },
  { campo: "lote", titulo: "Lote", anchoExcel: 10 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 38 },
  { campo: "propietario", titulo: "Titular", anchoExcel: 38 },
  { campo: "nromed", titulo: "Medidor", anchoExcel: 15 },
  { campo: "nombreestadoservicio", titulo: "Estado del servicio", anchoExcel: 30 },
];

const COLUMNAS_MANZANAS: ColumnaListado[] = [
  { campo: "codsector", titulo: "Sector", anchoExcel: 8 },
  { campo: "nombresector", titulo: "Nombre del sector", anchoExcel: 28 },
  { campo: "codmza", titulo: "Mza", anchoExcel: 8 },
  { campo: "total", titulo: "Clientes", anchoExcel: 10 },
  { campo: "tomados", titulo: "Tomados", anchoExcel: 10 },
  { campo: "faltan", titulo: "Faltan", anchoExcel: 10 },
  { campo: "avance", titulo: "Avance", anchoExcel: 10 },
];

function estaTomado(registro: { catastrotomado?: unknown } | null | undefined): boolean {
  return Number(registro?.catastrotomado) === 1;
}

function claveManzana(registro: Pick<ClienteAvanceCatastro, "codsuc" | "codsector" | "codmza">): string {
  return `${registro.codsuc}|${registro.codsector}|${String(registro.codmza ?? "").trim()}`;
}

// 100 % solo si está completo y 0 % solo si no empezó: redondeando, 199 de 200 diría 100 % y 1 de 300 diría 0 %.
function porcentajeDe(parte: number, total: number): number {
  if (!total || parte <= 0) return 0;
  if (parte >= total) return 100;
  return Math.min(99, Math.max(1, Math.round((parte / total) * 100)));
}

@Component({
  selector: "app-avance-catastro",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    ToastModule,
    SelectModule,
    InputTextModule,
    CapasSidebarComponent,
    PanelesMapaGisComponent,
    FotosFichaClienteComponent,
  ],
  templateUrl: "./avance-catastro.component.html",
  styleUrl: "./avance-catastro.component.scss",
  providers: [MessageService, DialogService],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AvanceCatastroComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly gis = inject(GisConfigService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  private readonly excelService = inject(ExcelService);
  private readonly catastroService = inject(CatastroService);
  private readonly consulGenericService = inject(ConsulGenericService);
  private readonly sucursalesService = inject(SucursalesService);
  private readonly sectoresCicloService = inject(SectoresCicloService);
  private readonly messageService = inject(MessageService);
  private readonly dialogService = inject(DialogService);
  private readonly estilos = new MapEstilosFactory();
  private readonly cicloCambiado = new Subject<void>();
  private readonly sucursalCambiada = new Subject<void>();
  private detenerObservadorMapa?: () => void;

  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;
  @ViewChild("mapContainer", { static: false }) private mapContainer!: ElementRef<HTMLDivElement>;

  controladorGis?: ControladorMapaGis;
  map!: OlMap;
  private clientesLayer!: VectorImageLayer<VectorSource>;
  private lotesLayer!: TileLayer<TileWMS>;
  private sectoresComercialesLayer!: TileLayer<TileWMS>;
  private callesLayer!: TileLayer<TileWMS>;
  private manzanasLayer!: TileLayer<TileWMS>;
  private osmLayer!: TileLayer<OSM>;
  private satelitalLayer!: TileLayer<XYZ>;
  private registroCapas: Record<string, BaseLayer> = {};
  /** Punto de cada cliente, para ubicarlo desde la búsqueda, la lista de manzanas o el listado. */
  private puntoPorCliente = new Map<number, Feature>();

  readonly baseLayers = CAPAS_BASE_UI;
  baseActive: string | null = "osm";
  commercialLayers = [
    { id: "clientes", label: "Clientes", active: true },
    { id: "lotes", label: "Lotes", active: true },
    { id: "manzanas", label: "Manzanas", active: true },
    { id: "sectores", label: "Sectores Comerciales", active: false },
    { id: "calles", label: "Calles", active: false },
  ];

  // Al entrar desde el menú los filtros ya están a la vista; se cierran solos al procesar.
  filtrosVisible = true;
  cargando = false;

  dataCiclos: any[] = [];
  listaSucursales: any[] = [];
  listaSectores: any[] = [];
  listaEstadoServicio: any[] = [];
  selectedCiclo: any = null;
  selectedSucursal: any = null;
  selectedSector: any = null;
  selectedEstadoServicio = "ALL";

  /** Filtros con que se armó lo que está en pantalla (el Excel los repite aunque luego se cambie el panel). */
  private consultaProcesada: string[] = [];

  registros: ClienteAvanceCatastro[] = [];
  totalTomados = 0;
  totalSinCoordenadas = 0;
  faltantesSinCoordenadas = 0;

  filtroCatastro: FiltroCatastro = "todos";
  avanceManzanas: AvanceManzana[] = [];
  manzanaElegida: AvanceManzana | null = null;
  ordenManzanas: OrdenManzanas = "avance";
  textoManzana = "";
  mostrarPanelManzanas = true;

  mostrarSearchPanel = false;
  searchCodCliente = "";

  clienteSeleccionado: ClienteAvanceCatastro | null = null;
  private featureSeleccionado: Feature | null = null;
  ref: DynamicDialogRef | null | undefined;

  get totalClientes(): number {
    return this.registros.length;
  }

  get totalFaltan(): number {
    return this.totalClientes - this.totalTomados;
  }

  get porcentajeAvance(): number {
    return porcentajeDe(this.totalTomados, this.totalClientes);
  }

  /** Con un solo sector consultado no hace falta repetirlo en cada manzana. */
  get haySectoresVarios(): boolean {
    return new Set(this.avanceManzanas.map((manzana) => manzana.codsector)).size > 1;
  }

  get manzanasCompletas(): number {
    return this.avanceManzanas.filter((manzana) => manzana.faltan === 0).length;
  }

  get manzanasSinEmpezar(): number {
    return this.avanceManzanas.filter((manzana) => manzana.tomados === 0).length;
  }

  get manzanasVisibles(): AvanceManzana[] {
    const texto = this.textoManzana.trim().toUpperCase();
    const lista = texto
      ? this.avanceManzanas.filter(
          (manzana) => manzana.codmza.toUpperCase().includes(texto) || manzana.nombresector.toUpperCase().includes(texto),
        )
      : [...this.avanceManzanas];
    return lista.sort((primera, segunda) =>
      this.ordenManzanas === "avance"
        ? primera.porcentaje - segunda.porcentaje || segunda.faltan - primera.faltan || primera.clave.localeCompare(segunda.clave)
        : primera.clave.localeCompare(segunda.clave),
    );
  }

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    this.crearMapa();

    forkJoin({
      ciclos: this.consulGenericService.getconsultaService("CCO", "ALL", "ALL", "ALL").pipe(catchError(() => of<any[]>([]))),
      estadoServicio: this.consulGenericService.getconsultaService("TES", "ALL", "ALL", "ALL").pipe(catchError(() => of<any[]>([]))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ ciclos, estadoServicio }) => {
        this.dataCiclos = [{ codigo: "ALL", descripcion: "TODOS" }, ...(ciclos || [])];
        this.selectedCiclo = this.dataCiclos[1] || this.dataCiclos[0];
        this.onCicloChange();
        this.listaEstadoServicio = [{ codigo: "ALL", descripcion: "TODOS" }, ...(estadoServicio || [])];
        this.selectedEstadoServicio = "ALL";
      });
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

  // FILTROS

  onCicloChange(): void {
    this.cicloCambiado.next();
    this.sucursalCambiada.next();
    this.selectedSucursal = null;
    this.selectedSector = null;
    this.listaSucursales = [];
    this.listaSectores = [];
    if (!this.selectedCiclo) return;

    this.sucursalesService
      .drop_sucursales_x_ciclo(this.selectedCiclo.codigo)
      .pipe(takeUntil(this.cicloCambiado), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sucursales) => {
          this.listaSucursales = sucursales || [];
          if (this.listaSucursales.length > 0) {
            this.selectedSucursal = this.listaSucursales[0];
            this.onSucursalChange();
          }
        },
        error: () => (this.listaSucursales = []),
      });
  }

  onSucursalChange(): void {
    this.sucursalCambiada.next();
    this.selectedSector = null;
    this.listaSectores = [];
    if (!this.selectedSucursal) return;

    const todos = { codsector: "ALL", descripcion: "TODOS" };
    if (this.selectedSucursal.codsuc === "ALL" || this.selectedCiclo?.codigo === "ALL") {
      this.listaSectores = [todos];
      this.selectedSector = todos;
      return;
    }
    this.sectoresCicloService
      .drop_sectores_x_ciclo(this.selectedSucursal.codsuc, this.selectedCiclo.codigo)
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (sectores) => {
          this.listaSectores = [todos, ...(sectores || [])];
          this.selectedSector = todos;
        },
        error: () => {
          this.listaSectores = [todos];
          this.selectedSector = todos;
        },
      });
  }

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  get descripcionEstadoServicio(): string {
    return this.listaEstadoServicio.find((estado) => estado.codigo === this.selectedEstadoServicio)?.descripcion ?? "TODOS";
  }

  fondoEstado(codigo: unknown): string {
    return fondoMuestra(grupoDeEstadoServicio(codigo));
  }

  procesar(): void {
    if (!this.selectedCiclo || !this.selectedSucursal) {
      this.avisar("warn", "Aviso de usuario", "Debe seleccionar ciclo y sucursal");
      return;
    }
    const valor = (codigo: unknown) => (!codigo || codigo === "ALL" ? null : String(codigo));
    const filtro: FiltroAvanceCatastroRequest = {
      codciclo: valor(this.selectedCiclo.codigo),
      codsuc: valor(this.selectedSucursal.codsuc),
      codsector: valor(this.selectedSector?.codsector),
      estadoservicio: valor(this.selectedEstadoServicio),
    };
    const consulta = [
      `Ciclo: ${this.selectedCiclo.descripcion ?? ""}`,
      `Sucursal: ${this.selectedSucursal.nombre ?? ""}`,
      `Sector: ${this.selectedSector?.descripcion ?? "TODOS"}`,
      `Estado del servicio: ${this.descripcionEstadoServicio}`,
    ];

    this.cargando = true;
    this.catastroService
      .listarAvanceCatastro(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (respuesta) => {
          this.cargando = false;
          if (!respuesta.success) {
            this.limpiarResultado();
            this.avisar("error", "Error", respuesta.mensaje?.trim() || "Ocurrió un error al consultar el avance del catastro");
            return;
          }
          this.filtrosVisible = false;
          this.consultaProcesada = consulta;
          this.cargarRegistros(respuesta.data ?? []);
          if (this.registros.length === 0) {
            this.avisar("info", "Resultados", "No se encontraron clientes con los filtros seleccionados");
          }
        },
        error: () => {
          this.cargando = false;
          this.limpiarResultado();
          this.avisar("error", "Error", "Ocurrió un error al consultar el avance del catastro");
        },
      });
  }

  limpiar(): void {
    this.selectedCiclo = this.dataCiclos[1] || this.dataCiclos[0];
    this.selectedEstadoServicio = "ALL";
    this.onCicloChange();
    this.limpiarResultado();
  }

  private limpiarResultado(): void {
    this.cerrarPopup();
    this.controladorGis?.descartarListado();
    this.clientesLayer.getSource()!.clear();
    this.estilos.limpiar();
    this.puntoPorCliente.clear();
    this.registros = [];
    this.avanceManzanas = [];
    this.manzanaElegida = null;
    this.filtroCatastro = "todos";
    this.totalTomados = 0;
    this.totalSinCoordenadas = 0;
    this.faltantesSinCoordenadas = 0;
  }

  // DATOS

  private cargarRegistros(registros: ClienteAvanceCatastro[]): void {
    this.limpiarResultado();
    this.registros = registros;

    const puntos: Feature[] = [];
    const manzanas = new Map<string, AvanceManzana>();
    registros.forEach((registro) => {
      const tomado = estaTomado(registro);
      if (tomado) this.totalTomados++;

      const clave = claveManzana(registro);
      let manzana = manzanas.get(clave);
      if (!manzana) {
        manzana = {
          clave,
          codsector: registro.codsector,
          nombresector: registro.nombresector ?? "",
          codmza: String(registro.codmza ?? "").trim(),
          total: 0,
          tomados: 0,
          faltan: 0,
          porcentaje: 0,
        };
        manzanas.set(clave, manzana);
      }
      manzana.total++;
      if (tomado) manzana.tomados++;

      const punto = crearFeaturePunto(registro as unknown as Record<string, unknown>, ORIGENES_COORDENADA.usuario);
      if (!punto) {
        this.totalSinCoordenadas++;
        if (!tomado) this.faltantesSinCoordenadas++;
        return;
      }
      punto.set("_tomado", tomado);
      punto.set("_manzana", clave);
      puntos.push(punto);
      this.puntoPorCliente.set(Number(registro.codcliente), punto);
    });

    manzanas.forEach((manzana) => {
      manzana.faltan = manzana.total - manzana.tomados;
      manzana.porcentaje = porcentajeDe(manzana.tomados, manzana.total);
    });
    this.avanceManzanas = [...manzanas.values()];
    this.clientesLayer.getSource()!.addFeatures(puntos);
    this.encuadrarVisibles();
  }

  private esVisible(punto: Feature): boolean {
    if (this.manzanaElegida && punto.get("_manzana") !== this.manzanaElegida.clave) return false;
    const tomado = punto.get("_tomado") as boolean;
    if (this.filtroCatastro === "tomados") return tomado;
    if (this.filtroCatastro === "faltan") return !tomado;
    return true;
  }

  /** Los registros que se ven con la manzana y el filtro de catastro elegidos; también los que no tienen coordenadas. */
  private registrosVisibles(): ClienteAvanceCatastro[] {
    return this.registros.filter((registro) => {
      if (this.manzanaElegida && claveManzana(registro) !== this.manzanaElegida.clave) return false;
      const tomado = estaTomado(registro);
      if (this.filtroCatastro === "tomados") return tomado;
      if (this.filtroCatastro === "faltan") return !tomado;
      return true;
    });
  }

  /** Clic en las tarjetas: otro clic en la misma vuelve a todos. */
  filtrarCatastro(filtro: FiltroCatastro): void {
    this.filtroCatastro = this.filtroCatastro === filtro ? "todos" : filtro;
    this.cerrarPopupSiNoSeVe();
    this.refrescarClientes();
    this.encuadrarVisibles();
  }

  elegirManzana(manzana: AvanceManzana): void {
    this.manzanaElegida = this.manzanaElegida?.clave === manzana.clave ? null : manzana;
    this.cerrarPopupSiNoSeVe();
    this.refrescarClientes();
    this.encuadrarVisibles();
  }

  verTodasLasManzanas(): void {
    this.manzanaElegida = null;
    this.refrescarClientes();
    this.encuadrarVisibles();
  }

  cambiarOrdenManzanas(orden: OrdenManzanas): void {
    this.ordenManzanas = orden;
  }

  private encuadrarVisibles(): void {
    const extension = createEmpty();
    this.clientesLayer.getSource()!.getFeatures().forEach((punto) => {
      if (this.esVisible(punto)) extend(extension, punto.getGeometry()!.getExtent());
    });
    if (isEmpty(extension)) return;
    this.map.getView().fit(extension, { duration: 700, maxZoom: 19, padding: [110, 110, 110, 360] });
  }

  private cerrarPopupSiNoSeVe(): void {
    if (this.featureSeleccionado && !this.esVisible(this.featureSeleccionado)) this.cerrarPopup();
  }

  private refrescarClientes(): void {
    this.clientesLayer?.changed();
  }

  // EXCEL

  private aFila(registro: ClienteAvanceCatastro): FilaListado {
    const lote = [registro.nrolote, registro.nrosublote].filter((parte) => String(parte ?? "").trim() !== "").join(" / ");
    return {
      ...registro,
      catastro: estaTomado(registro) ? "Tomado" : "Falta tomar",
      lote,
      direccion: direccionDe(registro as unknown as Record<string, unknown>),
    };
  }

  /** Hoja de ruta para campo: los clientes que faltan, de la manzana elegida o de todo lo consultado, en orden de manzana y lote. */
  async descargarFaltantes(): Promise<void> {
    const faltantes = this.registros.filter(
      (registro) => !estaTomado(registro) && (!this.manzanaElegida || claveManzana(registro) === this.manzanaElegida.clave),
    );
    if (faltantes.length === 0) {
      this.avisar("info", "Aviso", "No hay clientes que falten tomar en lo elegido.");
      return;
    }
    const alcance = this.manzanaElegida
      ? [`Manzana: ${this.manzanaElegida.codmza} (sector ${this.manzanaElegida.codsector})`]
      : [];
    await descargarListadoExcel(this.excelService, {
      titulo: "CATASTRO - CLIENTES QUE FALTAN TOMAR",
      subcabecera: [...this.consultaProcesada, ...alcance],
      nombreArchivo: "catastro_faltantes_",
      columnas: COLUMNAS_CLIENTES,
      filas: faltantes.map((registro) => this.aFila(registro)),
    });
  }

  async descargarAvanceManzanas(): Promise<void> {
    if (this.avanceManzanas.length === 0) return;
    const filas = [...this.avanceManzanas]
      .sort((primera, segunda) => primera.clave.localeCompare(segunda.clave))
      .map((manzana) => ({ ...manzana, avance: `${manzana.porcentaje} %` }));
    await descargarListadoExcel(this.excelService, {
      titulo: "CATASTRO - AVANCE POR MANZANA",
      subcabecera: [
        ...this.consultaProcesada,
        `Avance: ${this.totalTomados} de ${this.totalClientes} clientes (${this.porcentajeAvance} %)`,
      ],
      nombreArchivo: "catastro_avance_manzanas_",
      columnas: COLUMNAS_MANZANAS,
      filas,
    });
  }

  async descargarSinCoordenadas(): Promise<void> {
    if (this.totalSinCoordenadas === 0) return;
    const cantidad = await (this.controladorGis?.descargarSinCoordenadas() ?? Promise.resolve(0));
    if (cantidad > 0) this.avisar("success", "Excel descargado", `${cantidad} clientes sin coordenadas.`);
  }

  // BÚSQUEDA

  abrirBusqueda(): void {
    this.mostrarSearchPanel = true;
    this.searchCodCliente = "";
  }

  cerrarBusqueda(): void {
    this.mostrarSearchPanel = false;
    this.searchCodCliente = "";
    this.controladorGis?.quitarPredio();
  }

  buscarPorCodCliente(): void {
    const codigo = Number(String(this.searchCodCliente ?? "").trim());
    if (!codigo) return;
    const registro = this.registros.find((cliente) => Number(cliente.codcliente) === codigo);
    if (!registro) {
      this.avisar("warn", "Aviso", `El cliente ${codigo} no está en lo consultado. Revise la sucursal, el sector y el estado del servicio.`);
      return;
    }
    const punto = this.puntoPorCliente.get(codigo);
    if (!punto) {
      this.clienteSeleccionado = registro;
      this.avisar("warn", "Aviso", `El cliente ${codigo} no tiene coordenadas para ubicarlo.`);
      return;
    }
    this.mostrarClienteAunqueEsteFiltrado(punto);
    this.seleccionarFeature(punto);
    this.map.getView().animate({ center: (punto.getGeometry() as any).getCoordinates(), zoom: 20, duration: 600 });
    this.controladorGis?.marcarPredio(String(codigo));
    this.mostrarSearchPanel = false;
  }

  ubicarFilaEnMapa(fila: FilaListado): void {
    const codigo = Number(fila["codcliente"]);
    const punto = this.puntoPorCliente.get(codigo);
    if (!punto) {
      this.avisar("warn", "Aviso", `El cliente ${codigo} no tiene coordenadas para ubicarlo.`);
      return;
    }
    this.mostrarClienteAunqueEsteFiltrado(punto);
    this.seleccionarFeature(punto);
    this.controladorGis?.encuadrarEnZonaLibre(punto.getGeometry()!.getExtent());
  }

  // Un cliente buscado tiene que verse aunque el filtro lo oculte: se quitan la manzana y el filtro que lo esconden.
  private mostrarClienteAunqueEsteFiltrado(punto: Feature): void {
    if (this.esVisible(punto)) return;
    this.manzanaElegida = null;
    this.filtroCatastro = "todos";
    this.refrescarClientes();
  }

  // MAPA

  private crearMapa(): void {
    this.osmLayer = crearCapaOsm(this.baseActive === "osm");
    this.satelitalLayer = crearCapaSatelital(this.baseActive === "satelital");
    this.lotesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("lotes"), true);
    this.manzanasLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("manzanas"), true);
    this.sectoresComercialesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("sectoresComerciales"), false);
    this.callesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("calles"), false);

    const zoomActual = () => this.map?.getView().getZoom() ?? 14;
    // Como imagen: al mover el mapa se desplaza una sola imagen en vez de redibujar miles de puntos en cada cuadro.
    this.clientesLayer = new VectorImageLayer({
      source: new VectorSource(),
      visible: true,
      imageRatio: 1.5,
      style: (punto) => {
        const feature = punto as Feature;
        if (!this.esVisible(feature)) return undefined;
        return this.estilos.punto({
          forma: "circulo",
          color: feature.get("_tomado") ? COLOR_TOMADO : COLOR_FALTA,
          zoom: zoomActual(),
          seleccionado: feature === this.featureSeleccionado,
          etiqueta: feature.get("codcliente"),
          ...RADIOS_LECTURA,
        });
      },
    });

    this.registroCapas = {
      clientes: this.clientesLayer,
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
        this.clientesLayer,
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
        columnas: COLUMNAS_CLIENTES,
        tituloReporte: "AVANCE DEL CATASTRO",
        nombreArchivo: "avance_catastro_area_",
        origen: ORIGENES_COORDENADA.usuario,
        registros: () => this.registrosVisibles() as unknown as Record<string, unknown>[],
        aFila: (registro) => this.aFila(registro as unknown as ClienteAvanceCatastro),
        subcabecera: () => this.consultaProcesada,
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
        this.seleccionarFeature(punto);
      } else {
        this.cerrarPopup();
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

  // FICHA

  // La ficha y el popup de GIS ocupan el mismo lugar: abrir uno cierra el otro.
  private seleccionarFeature(punto: Feature): void {
    this.controladorGis?.cerrarPopupGis();
    this.featureSeleccionado = punto;
    const codigo = Number(punto.get("codcliente"));
    this.clienteSeleccionado = this.registros.find((registro) => Number(registro.codcliente) === codigo) ?? null;
    this.refrescarClientes();
  }

  cerrarPopup(): void {
    this.clienteSeleccionado = null;
    this.featureSeleccionado = null;
    this.refrescarClientes();
  }

  esTomado(registro: ClienteAvanceCatastro | null): boolean {
    return estaTomado(registro);
  }

  direccionCliente(registro: ClienteAvanceCatastro): string {
    return direccionDe(registro as unknown as Record<string, unknown>);
  }

  avanceDeManzanaDe(registro: ClienteAvanceCatastro): AvanceManzana | undefined {
    const clave = claveManzana(registro);
    return this.avanceManzanas.find((manzana) => manzana.clave === clave);
  }

  elegirManzanaDelCliente(registro: ClienteAvanceCatastro): void {
    const manzana = this.avanceDeManzanaDe(registro);
    if (!manzana) return;
    this.mostrarPanelManzanas = true;
    if (this.manzanaElegida?.clave !== manzana.clave) this.elegirManzana(manzana);
  }

  abrirStreetView(registro: ClienteAvanceCatastro): void {
    const lonLat = coordenadaLonLat(registro.lon ?? registro.lonpredio, registro.lat ?? registro.latpredio, this.gis.proyeccionUtm);
    if (!lonLat) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }
    abrirGoogleStreetView(lonLat);
  }

  verMasInformacion(registro: ClienteAvanceCatastro): void {
    abrirConsultaUsuario(this.dialogService, String(registro.codcliente), registro.codsuc).then(
      (referencia) => (this.ref = referencia),
    );
  }

  private avisar(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}
