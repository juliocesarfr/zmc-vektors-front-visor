import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
  DestroyRef
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { SelectModule } from 'primeng/select';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { forkJoin, of, Observable, Subscription, TimeoutError } from 'rxjs';
import { catchError, finalize, map, timeout } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorImageLayer from 'ol/layer/VectorImage';
import LayerGroup from 'ol/layer/Group';
import BaseLayer from 'ol/layer/Base';
import OSM from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import VectorSource from 'ol/source/Vector';
import TileWMS from 'ol/source/TileWMS';
import Feature, { FeatureLike } from 'ol/Feature';
import Point from 'ol/geom/Point';
import CircleGeom from 'ol/geom/Circle';
import { circular } from 'ol/geom/Polygon';
import type { Coordinate } from 'ol/coordinate';
import { createEmpty, extend, getCenter, isEmpty, type Extent } from 'ol/extent';
import { transform, getPointResolution } from 'ol/proj';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';

import { CapaConsultable, ConsultaCapasGisService, GisConfigService, ClientesRadioService, ElementoGis, PROPIEDAD_ROLES_POR_CAPA } from '../../core/gis';
import { OsmComerciosService, ResumenDeteccionOsm, ComercioOsm, EstadoCruceComercial, normalizarCoordenadaWgs84 } from '../../core/gis/osm-comercios.service';
import { DialogoComerciosOsmComponent } from '../../shared/components/dialogo-comercios-osm/dialogo-comercios-osm.component';
import { WGS84 } from '../../core/gis/gis-proyeccion';
import { ControladorMapaGis } from '../../shared/mapa/controlador-mapa-gis';
import { MARCA_CAPA_RESALTADO } from '../../shared/mapa/interaccion-gis';
import { PanelesMapaGisComponent } from '../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component';
import { FormaPunto, MapEstilosFactory, RADIOS_LECTURA, RADIOS_FICHA } from '../../shared/mapa/mapa-estilos';
import { colorPorEstadoLectura, COLORES_LECTURA, COLOR_FICHA_AGUA, COLOR_FICHA_ALCANTARILLADO } from '../../shared/constantes/colores-mapa';
import { observarTamanoMapa } from '../../shared/mapa/observar-tamano-mapa';
import { CapasSidebarComponent, CapaSwitchUi } from '../../shared/components/capas-sidebar/capas-sidebar.component';
import { CAPAS_BASE_UI, crearCapaOsm, crearCapaSatelital, crearCapaWms } from '../../shared/mapa/capas';
import { MicromedicionService } from '@host/_servicios/vektors/micromedicion.service';
import { SucursalesService } from '@host/_servicios/seguridad/sucursales.service';
import { DISTANCIA_MAX_ACOMETIDA_M, ORIGENES_COORDENADA } from '../../shared/constantes/coordenadas';
import { TIPOS_RECEPCION_FOTOS_LECTURA } from '../../shared/constantes/lecturas';
import { coordenadaLonLat, abrirGoogleStreetView } from '../../shared/mapa/street-view';
import { RegistroLectura } from '@host/_models/vektors/RegistroLectura';
import { abrirConsultaUsuario } from '../../shared/dialogos/consulta-usuario.dialog';
import { formatoFechaCorta, rangoFotosRecientes } from '../../shared/utils/fechas.utils';
import { ControlImgService } from '@host/_servicios/procesar-img/control-img.service';
import { ClientesService } from '@host/_servicios/catastro/clientes.service';
import { CatastroService } from '@host/_servicios/vektors/catastro.service';
import { crearFeaturePunto, crearFeatureLinea, extraerCoordenada } from '../../shared/mapa/geo.utils';
import { estaUsandoHerramientas } from '../../shared/mapa/herramientas-medicion';
import { ZOOM_PREDIO } from '../../shared/mapa/predio-buscado';
import { ColumnaListado, FilaListado, direccionDe } from '../../shared/utils/listado-excel';
import { ExcelService } from '@host/_servicios/reportes/excel.service';
import { CallesService } from '@host/_servicios/catastro/calles.service';
import { TipodocidentService } from '@host/_servicios/catastro/tipodocident.service';
import { Calles } from '@host/_models/catastro/calles';
import { TipoDocIdent } from '@host/_models/catastro/tipodocident';
import { AutoCompleteModule } from 'primeng/autocomplete';
import { BusquedaAvanzadaClientesService } from '../../../../../host/src/app/_servicios/vektors/busqueda-avanzada-clientes.service';
import { BusquedaAvanzadaClientesRequest } from '../../../../../host/src/app/_models/vektors/busqueda-avanzada-clientes.models';

import { FotosFichaClienteComponent } from "../../shared/components/fotos-ficha-cliente/fotos-ficha-cliente.component";
import { elementoEnPixel } from "../../shared/mapa/elemento-bajo-cursor";
import { elegirElementoEnPixel, mostrarListaEnMapa } from "../../shared/mapa/elegir-elemento-en-pixel";
type TipoPopup = "lectura" | "agua" | "alcantarillado";

/** Columnas de la tabla y del Excel de los clientes que caen en el área dibujada. */
const COLUMNAS_LISTADO_AREA: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "propietario", titulo: "Titular", anchoExcel: 35 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 35 },
  { campo: "codsector", titulo: "Sector", anchoExcel: 8 },
  { campo: "codmza", titulo: "Mza", anchoExcel: 8 },
  { campo: "nrolote", titulo: "Lote", anchoExcel: 8 },
  { campo: "nromed", titulo: "Medidor", anchoExcel: 15 },
  { campo: "descatetar", titulo: "Categoría", anchoExcel: 22 },
  { campo: "tipoactividad", titulo: "Actividad", anchoExcel: 22 },
];

/** Capas que quedan encendidas al buscar: el resto se apaga para que se vea solo el cliente y su lote. */
const CAPAS_DE_BUSQUEDA = ["usuarios", "lotes"];
// Sin respuesta en este tiempo se avisa y se libera la pantalla en vez de quedarse cargando.
const MS_ESPERA_SERVIDOR = 40000;
// Es el valor por defecto del backend (usp_vektors_busqueda_avanzada_clientes): en la práctica, sin tope.
const SIN_TOPE_DE_REGISTROS = 99999;

@Component({
  selector: 'app-main-georeferencia',
  templateUrl: './main-georeferencia.component.html',
  styleUrl: './main-georeferencia.component.scss',
  standalone: true,
  imports: [FotosFichaClienteComponent, 
    CapasSidebarComponent,
    PanelesMapaGisComponent,
    DialogoComerciosOsmComponent,
    CommonModule,
    FormsModule,
    SelectModule,
    AutoCompleteModule,
    ButtonModule,
    InputTextModule,
    ToastModule,
    DialogModule
  ],
  providers: [MessageService, DialogService]
})
export class MainGeoreferenciaComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('mapa') private mapaEl!: ElementRef<HTMLDivElement>;
  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;

  readonly gis = inject(GisConfigService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  controladorGis?: ControladorMapaGis;
  private readonly destroyRef = inject(DestroyRef);
  private readonly estilos = new MapEstilosFactory();
  private readonly micromedicionService = inject(MicromedicionService);
  private readonly sucursalesService = inject(SucursalesService);
  private readonly messageService = inject(MessageService);
  private readonly controlImgService = inject(ControlImgService);
  private readonly clientesService = inject(ClientesService);
  private readonly dialogService = inject(DialogService);
  private readonly catastroService = inject(CatastroService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly busquedaAvanzadaService = inject(BusquedaAvanzadaClientesService);
  private readonly clientesRadioService = inject(ClientesRadioService);
  private readonly excelService = inject(ExcelService);
  private readonly callesService = inject(CallesService);
  private readonly tipodocidentService = inject(TipodocidentService);
  private readonly osmComerciosService = inject(OsmComerciosService);

  readonly baseLayers = CAPAS_BASE_UI;
  baseActive: string | null = 'osm';

  resumenOsm: ResumenDeteccionOsm | null = null;
  mostrarDialogoOsm = false;
  filtroEstadoComercios: "TODOS" | EstadoCruceComercial = "TODOS";
  modoDeteccionOsm = false;
  radioDeteccionSeleccionado = 100;

  commercialLayers: CapaSwitchUi[] = [
    { id: "usuarios", label: "Usuarios", active: false, simbolo: { forma: "punto", color: COLORES_LECTURA.normal } },
    { id: "lotes", label: "Lotes", active: true, simbolo: { forma: "area", color: "#cbd5e1" } },
    { id: "caja_agua", label: "Ficha Agua", active: false, simbolo: { forma: "rombo", color: COLOR_FICHA_AGUA } },
    { id: "acometida", label: "Acometida de Agua", active: false, simbolo: { forma: "linea", color: COLOR_FICHA_AGUA } },
    { id: "ficha_alc", label: "Ficha Alcantarillado", active: false, simbolo: { forma: "rombo", color: COLOR_FICHA_ALCANTARILLADO } },
    { id: "acc_alc", label: "Acometida de Alcantarillado", active: false, simbolo: { forma: "linea", color: COLOR_FICHA_ALCANTARILLADO } },
    { id: "sectores", label: "Sectores Comerciales", active: false, simbolo: { forma: "area", color: "#a78bfa" } },
    { id: "manzanas", label: "Manzanas", active: false, simbolo: { forma: "area", color: "#aaaaaa" } },
    { id: "calles", label: "Calles", active: false, simbolo: { forma: "linea", color: "#cbd5e1" } },
    { id: "rutaLectura", label: "Ruta de Lectura", active: false, simbolo: { forma: "linea", color: "#cba029" } },
  ];

  map?: OlMap;
  lecturasLayer!: VectorImageLayer<VectorSource>;
  circuloDeteccionLayer!: VectorImageLayer<VectorSource>;
  cajaAguaLayer!: VectorImageLayer<VectorSource>;
  fichaAlcLayer!: VectorImageLayer<VectorSource>;
  acomAguaLayer!: VectorImageLayer<VectorSource>;
  acomDesagueLayer!: VectorImageLayer<VectorSource>;
  lotesLayer!: TileLayer<TileWMS>;
  sectoresComercialesLayer!: TileLayer<TileWMS>;
  callesLayer!: TileLayer<TileWMS>;
  manzanasLayer!: TileLayer<TileWMS>;
  rutaLecturaLayer!: TileLayer<TileWMS>;
  fichaAguaWmsLayer?: TileLayer<TileWMS>;
  fichaAlcantarilladoWmsLayer?: TileLayer<TileWMS>;
  /** Fichas de predio de GeoServer: donde está configurado, es lo que muestra el interruptor «Usuarios». */
  usuariosWmsLayer?: TileLayer<TileWMS>;
  osmLayer!: TileLayer<OSM>;
  satelitalLayer!: TileLayer<XYZ>;

  private registroCapas: Record<string, BaseLayer> = {};
  // Capa de GeoServer que se enciende junto con el interruptor: la vectorial solo trae los puntos de la búsqueda.
  private capasWmsDelInterruptor: Record<string, BaseLayer | undefined> = {};
  private capasVector: VectorImageLayer<VectorSource>[] = [];
  /** Capas encendidas al abrir la pantalla; a ellas se vuelve al limpiar una búsqueda. */
  private capasAlAbrir: string[] = [];
  private detenerObservadorMapa?: () => void;

  loteSeleccionadoGis: ElementoGis | null = null;
  private coordenadaUltimoClic: Coordinate | null = null;
  // Cliente elegido en la lista de un lote: se muestra sin mover el mapa ni cambiar el lote marcado.
  private eleccionEnLote: { lote: ElementoGis | null; ficha: ElementoGis } | null = null;
  pestanaActivaPopup: 'cliente' | 'lote' = 'cliente';
  tipoPopup: TipoPopup = "lectura";
  featureSeleccionado: Feature | null = null;
  resultadoBusquedaJson: RegistroLectura[] | null = null;
  /** Todos los usuarios de la sucursal: es lo que vuelve a verse al limpiar una búsqueda. */
  // Una sola petición del mapa a la vez: si llega tarde una anterior, no pisa el resultado de la última.
  private peticionMapa?: Subscription;
  private peticionPopup?: Subscription;
  /** Código que llegó por la URL y se busca cuando el mapa y las sucursales están listos. */
  private codigoPendiente: string | null = null;
  private sucursalesListas = false;
  mensajeCarga = '';
  /** El cliente de la ficha no tiene coordenadas: la ficha lo avisa y el mapa no señala ningún lugar. */
  sinUbicacion = false;
  totalLecturas = 0;
  totalSinCoordenadas = 0;

  mostrarSearchPanel = false;
  buscadorEstabaAbierto = false;
  searchSuministro = '';
  searchDniRuc = '';
  searchNombre = '';
  searchCatastral = '';
  cargando = false;
  isBusquedaActiva = false;
  mostrarBusquedaAvanzadaModal = false;

  // Pestañas del Buscador Adaptativo
  tabActivaBuscador: string = 'usuario';
  
  // Tab Manzana
  searchSector: string = '';
  searchManzana: string = '';
  searchLote: string = '';
  
  // Tab Caja Agua / Acant
  searchMedidor: string = '';
  
  // Resultados encontrados en tabs
  resultadosTab: any[] = [];
  
  /** Filtra la tabla de resultados por código, titular, dirección, manzana o lote. */
  filtroResultados = '';

  tiposDocumento: TipoDocIdent[] = [];
  tipoDocumentoElegido: string | null = null;
  /** Calles de la sucursal: primero se elige la calle y luego se buscan sus clientes. */
  private callesSucursal: Calles[] = [];
  private codsucCalles: string | null = null;
  callesSugeridas: Calles[] = [];
  calleElegida: Calles | null = null;
  searchNroCalle: string = '';
  listaSucursales: any[] = [];
  selectedSucursal: any = null;
  filtrosVisible = false;
  
  lecturaSeleccionada: any = null;
  datosClientePopup: any = null;
  imagenesPopup: any[] = [];
  cargandoImagenes = false;
  indiceFotoAbierta = -1;
  ref: DynamicDialogRef | null | undefined;
  listaEstadosLectura: any[] = [];

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    if (this.gis.usuariosDesdeFichasGeoserver) {
      this.capasAlAbrir = CAPAS_DE_BUSQUEDA;
      this.commercialLayers.forEach((capa) => (capa.active = this.capasAlAbrir.includes(capa.id)));
    }
    this.cargarSucursales();
    this.cargarTiposDocumento();

    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((parametros) => {
      const codigo = String(parametros['codcliente'] ?? '').trim();
      if (!codigo) return;
      this.codigoPendiente = codigo;
      this.buscarCodigoPendiente();
    });
  }

  private cargarSucursales(): void {
    this.sucursalesService.obtener_x_estareg().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (sucursales) => {
        // En otra ciudad (Requena) la lista de sucursales del usuario es la de la ciudad principal:
        // se trabaja con la sucursal de esa ciudad en su propia base comercial.
        const otraCiudad = this.gis.otraCiudadActiva;
        this.listaSucursales = otraCiudad ? [otraCiudad.sucursal] : sucursales || [];
        this.selectedSucursal = this.listaSucursales[0] ?? null;
        this.sucursalesListas = true;
        this.cargarDatosIniciales();
      },
      error: () => {
        this.sucursalesListas = true;
        this.avisar("error", "Sucursales", "No se pudieron cargar las sucursales; se busca en todas.");
        this.cargarDatosIniciales();
      },
    });
  }

  /**
   * El mapa abre limpio, con las capas apagadas: no se cargan los usuarios de la sucursal.
   * Solo si se llega desde Consulta de Usuario con un código, se busca y se muestra ese cliente.
   */
  private cargarDatosIniciales(): void {
    if (!this.map || !this.sucursalesListas) return;
    this.buscarCodigoPendiente();
  }

  private buscarCodigoPendiente(): void {
    if (!this.codigoPendiente || !this.map || !this.sucursalesListas) return;
    this.searchSuministro = this.codigoPendiente;
    this.codigoPendiente = null;
    this.buscarPorOpcion(1);
  }

  ngAfterViewInit(): void {
    this.crearMapa();
    this.capasSidebar?.conectarMapa(this.map!);

    this.controladorGis = new ControladorMapaGis(this.map!, {
      consulta: this.consultaCapasGis,
      gis: this.gis,
      capasComerciales: () => this.capasComercialesConsultables(),
      capasTecnicas: () => this.capasSidebar?.capasTecnicasConsultables() ?? [],
      avisar: (detalle) => this.avisar('info', 'Aviso', detalle),
      alConsultarElemento: (elementos) => {
        const elementoLote = elementos.find((e) => e.rol === "lotes");
        const fichas = this.codigosClienteDeFichas(elementos);
        if (fichas.length > 1 && this.coordenadaUltimoClic) {
          // Varios clientes en el mismo lote: se elige cuál abrir.
          void this.elegirClienteDelLote(fichas, this.coordenadaUltimoClic, elementoLote ?? null);
          return;
        }
        const codigoDeFicha = fichas[0]?.codigo ?? null;
        if (!codigoDeFicha) this.avisarFichasSinCliente(elementos);
        if (codigoDeFicha) {
          // Se conservan las capas que el usuario tenía encendidas: solo hizo clic en una ficha.
          const capasEncendidas = this.commercialLayers.filter((capa) => capa.active).map((capa) => capa.id);
          this.buscarClientePorCodigo(codigoDeFicha, [...CAPAS_DE_BUSQUEDA, ...capasEncendidas], this.avisoFichaSinCliente(codigoDeFicha));
          this.loteSeleccionadoGis = elementoLote ?? null;
          this.pestanaActivaPopup = "cliente";
        } else if (elementoLote) {
          this.loteSeleccionadoGis = elementoLote;
          this.pestanaActivaPopup = "lote";
          const codcliente = this.extraerCodigoClienteDeLote(elementoLote);
          if (codcliente) {
            if (!this.lecturaSeleccionada || String(this.lecturaSeleccionada.codcliente) !== codcliente) {
              this.buscarClientePorCodigo(codcliente);
            }
          }
        } else {
          this.loteSeleccionadoGis = null;
        }
      },
      accionesExtraDibujo: (dibujo) => {
        if (dibujo instanceof CircleGeom) {
          return [
            {
              etiqueta: "Detectar comercios OSM",
              icono: "pi pi-search-plus",
              ejecutar: () => this.ejecutarDeteccionOsmEnCirculo(dibujo),
            },
          ];
        }
        return [];
      },
      listado: {
        columnas: COLUMNAS_LISTADO_AREA,
        tituloReporte: "GEORREFERENCIA",
        nombreArchivo: "georreferencia_area_",
        origen: ORIGENES_COORDENADA.usuario,
        registros: () => (this.resultadoBusquedaJson ?? []) as unknown as Record<string, unknown>[],
        aFila: (registro) => ({ ...registro, direccion: direccionDe(registro) }),
        subcabecera: () => [`Sucursal: ${this.selectedSucursal?.nombre ?? "-"}`],
        excelService: this.excelService,
      },
    });

    this.initClick();

    this.detenerObservadorMapa = observarTamanoMapa(
      this.map!,
      this.mapaEl.nativeElement,
    );

    // En el siguiente ciclo: cambiar `cargando` dentro de ngAfterViewInit da NG0100.
    setTimeout(() => this.cargarDatosIniciales());
  }

  ngOnDestroy(): void {
    this.detenerObservadorMapa?.();
    this.controladorGis?.destruir();
    this.map?.setTarget(undefined);
  }

  private crearMapa(): void {
    this.osmLayer = crearCapaOsm(this.baseActive === "osm");
    this.satelitalLayer = crearCapaSatelital(this.baseActive === "satelital");

    this.lotesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("lotes"), true);
    this.lotesLayer.set(PROPIEDAD_ROLES_POR_CAPA, {
      [this.sinWorkspace(this.gis.capa("lotes"))]: "lotes",
      ...(this.gis.tieneCapa("centroideFicha") ? { [this.sinWorkspace(this.gis.capa("centroideFicha"))]: "centroideFicha" } : {}),
    });
    this.sectoresComercialesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("sectoresComerciales"), false);
    this.callesLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("calles"), false);
    this.manzanasLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("manzanas"), false);
    this.rutaLecturaLayer = crearCapaWms(this.gis.urlWms(), this.gis.capa("rutaLectura"), false);
    this.fichaAguaWmsLayer = this.gis.tieneCapa("fichaAgua")
      ? crearCapaWms(this.gis.urlWms(), this.gis.capa("fichaAgua"), false)
      : undefined;
    this.fichaAlcantarilladoWmsLayer = this.gis.tieneCapa("fichaAlcantarillado")
      ? crearCapaWms(this.gis.urlWms(), this.gis.capa("fichaAlcantarillado"), false)
      : undefined;
    this.usuariosWmsLayer = this.gis.usuariosDesdeFichasGeoserver
      ? crearCapaWms(this.gis.urlWms(), this.gis.capa("centroideFicha"), true, 1, this.gis.sldCapa("centroideFicha"))
      : undefined;

    this.lecturasLayer = this.crearCapaPuntos(
      { forma: "circulo", radios: RADIOS_LECTURA, visible: false },
      (punto) => colorPorEstadoLectura(punto.get("estadolectura")),
    );
    this.cajaAguaLayer = this.crearCapaPuntos(
      { forma: "rombo", radios: RADIOS_FICHA, visible: false },
      () => COLOR_FICHA_AGUA,
    );
    this.fichaAlcLayer = this.crearCapaPuntos(
      { forma: "rombo", radios: RADIOS_FICHA, visible: false },
      () => COLOR_FICHA_ALCANTARILLADO,
    );
    this.acomAguaLayer = this.crearCapaAcometida(COLOR_FICHA_AGUA);
    this.acomDesagueLayer = this.crearCapaAcometida(COLOR_FICHA_ALCANTARILLADO);
    this.circuloDeteccionLayer = new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      zIndex: 50,
    });
    this.circuloDeteccionLayer.set('noHitDetection', true);

    this.capasVector = [
      this.lecturasLayer,
      this.circuloDeteccionLayer,
      this.cajaAguaLayer,
      this.fichaAlcLayer,
      this.acomAguaLayer,
      this.acomDesagueLayer,
    ];

    this.registroCapas = {
      usuarios: this.lecturasLayer,
      lotes: this.lotesLayer,
      caja_agua: this.cajaAguaLayer,
      acometida: this.acomAguaLayer,
      ficha_alc: this.fichaAlcLayer,
      acc_alc: this.acomDesagueLayer,
      sectores: this.sectoresComercialesLayer,
      calles: this.callesLayer,
      manzanas: this.manzanasLayer,
      rutaLectura: this.rutaLecturaLayer,
    };
    this.capasWmsDelInterruptor = {
      usuarios: this.usuariosWmsLayer,
      caja_agua: this.fichaAguaWmsLayer,
      ficha_alc: this.fichaAlcantarilladoWmsLayer,
    };
    this.juntarLotesYFichas();

    this.map = new OlMap({
      target: this.mapaEl.nativeElement,
      layers: [
        new LayerGroup({ layers: [this.osmLayer, this.satelitalLayer] }),
        this.sectoresComercialesLayer,
        this.manzanasLayer,
        this.callesLayer,
        this.lotesLayer,
        this.rutaLecturaLayer,
        ...[this.fichaAlcantarilladoWmsLayer, this.fichaAguaWmsLayer, this.usuariosWmsLayer].filter((capa) => !!capa),
        this.acomAguaLayer,
        this.acomDesagueLayer,
        this.fichaAlcLayer,
        this.cajaAguaLayer,
        this.lecturasLayer,
        this.circuloDeteccionLayer,
      ],
      view: new View({
        projection: this.gis.proyeccionMapa,
        center: this.gis.vista.centro,
        zoom: this.gis.vista.zoom,
      }),
    });
  }

  private crearCapaPuntos(
    opciones: {
      forma: FormaPunto;
      radios: typeof RADIOS_LECTURA;
      visible: boolean;
    },
    colorDe: (punto: FeatureLike) => string | null,
  ): VectorImageLayer<VectorSource> {
    return new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      visible: opciones.visible,
      style: (punto) => {
        const color = colorDe(punto);
        if (!color) return null as any;
        const esSeleccionado = punto === this.featureSeleccionado;
        const sinMedidor = this.esClienteSinMedidor(
          punto.getProperties(),
          esSeleccionado ? this.datosClientePopup : undefined,
        );
        return this.estilos.punto({
          forma: opciones.forma,
          color: color,
          zoom: this.map?.getView().getZoom() ?? 14,
          seleccionado: esSeleccionado,
          sinMedidor: esSeleccionado && sinMedidor,
          etiqueta: punto.get("codcliente") || punto.get("nroSuministro"),
          ...opciones.radios,
        });
      },
    });
  }

  private crearCapaAcometida(color: string): VectorImageLayer<VectorSource> {
    return new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      visible: false,
      style: (linea, resolucion) =>
        this.estilos.lineaAcometida(
          color,
          linea === this.featureSeleccionado,
          resolucion,
        ),
    });
  }

  activarModoDeteccionOsm(): void {
    this.modoDeteccionOsm = true;
    this.avisar(
      "info",
      "Detección de Comercios",
      "Haga clic en cualquier punto del mapa para analizar los comercios a su alrededor.",
    );
  }

  cancelarModoDeteccionOsm(): void {
    this.modoDeteccionOsm = false;
  }

  abrirTablaComercios(filtro: "TODOS" | EstadoCruceComercial = "TODOS"): void {
    this.filtroEstadoComercios = filtro;
    this.mostrarDialogoOsm = true;
  }

  toggleTablaComercios(): void {
    this.mostrarDialogoOsm = !this.mostrarDialogoOsm;
  }

  limpiarDeteccionOsm(): void {
    this.resumenOsm = null;
    this.mostrarDialogoOsm = false;
    this.circuloDeteccionLayer?.getSource()?.clear();
  }

  setRadioDeteccion(radio: number): void {
    this.radioDeteccionSeleccionado = radio;
  }

  ejecutarDeteccionDirectaEnPunto(coordenadaMapa: Coordinate, radioMetros: number): void {
    this.modoDeteccionOsm = false;

    const coordWgs84 = normalizarCoordenadaWgs84(
      coordenadaMapa,
      this.gis.proyeccionMapa,
      this.gis.proyeccionUtm,
    );
    const [lon, lat] = coordWgs84;

    console.log("[DETECCIÓN OSM] Coordenada mapa:", coordenadaMapa, "-> WGS84:", coordWgs84, "Radio:", radioMetros);

    // Dibujar el círculo en el mapa con la geometría geodésica exacta
    const circuloGeom = circular([lon, lat], radioMetros, 72);
    circuloGeom.transform(WGS84, this.gis.proyeccionMapa);

    const srcCirculo = this.circuloDeteccionLayer?.getSource();
    if (srcCirculo) {
      srcCirculo.clear();
      const featureCirculo = new Feature({ geometry: circuloGeom });
      featureCirculo.set('esCirculoDeteccion', true);
      featureCirculo.setStyle(
        new Style({
          stroke: new Stroke({ color: "#0284c7", width: 2, lineDash: [8, 8] }),
          fill: new Fill({ color: "rgba(2, 132, 199, 0.08)" }),
        }),
      );

      const featureCentro = new Feature({
        geometry: new Point(coordenadaMapa),
      });
      featureCentro.set('esCirculoDeteccion', true);
      featureCentro.setStyle(
        new Style({
          image: new CircleStyle({
            radius: 5,
            fill: new Fill({ color: "#0284c7" }),
            stroke: new Stroke({ color: "#ffffff", width: 2 }),
          }),
          text: new Text({
            text: `Radio: ${radioMetros} m`,
            font: "bold 12px Arial",
            fill: new Fill({ color: "#0369a1" }),
            stroke: new Stroke({ color: "#ffffff", width: 3 }),
            offsetY: -15,
          }),
        }),
      );

      srcCirculo.addFeatures([featureCirculo, featureCentro]);
    }

    this.consultarOverpassYProcesar(lat, lon, radioMetros, coordWgs84);
  }

  ejecutarDeteccionOsmEnCirculo(circulo: CircleGeom): void {
    const center = circulo.getCenter();
    const mapRadius = circulo.getRadius();
    const proj = this.map?.getView().getProjection();
    const pointRes = getPointResolution(proj!, 1, center, "m");
    const radioMetros = Math.max(30, Math.min(300, Math.round(mapRadius * pointRes)));

    const coordWgs84 = normalizarCoordenadaWgs84(
      center,
      this.gis.proyeccionMapa,
      this.gis.proyeccionUtm,
    );
    const [lon, lat] = coordWgs84;

    this.consultarOverpassYProcesar(lat, lon, radioMetros, coordWgs84);
  }

  private consultarOverpassYProcesar(
    lat: number,
    lon: number,
    radioMetros: number,
    centroWgs84: [number, number],
  ): void {
    this.cargando = true;
    this.mensajeCarga = `Detectando comercios y consultando clientes en radio (${radioMetros} m)...`;

    const codsuc = this.selectedSucursal?.codsuc || "ALL";

    forkJoin({
      comercios: this.osmComerciosService.consultarComercios(lat, lon, radioMetros),
      clientesDb: this.clientesRadioService.buscarClientesPorRadio({
        codsuc,
        lat,
        lon,
        radioMetros,
      }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ comercios, clientesDb }) => {
          this.cargando = false;
          if (!comercios || comercios.length === 0) {
            this.avisar(
              "info",
              "OpenStreetMap",
              `No se encontraron comercios registrados en OpenStreetMap en un radio de ${radioMetros} m. Pruebe seleccionando otra zona comercial o ampliando el radio a 300 m.`,
            );
            return;
          }

          // Combinar clientes encontrados en la DB por radio con los que estén en memoria si fuese necesario
          let clientesSysco: Record<string, unknown>[] = (clientesDb || []) as unknown as Record<string, unknown>[];

          if (clientesSysco.length === 0) {
            if (this.resultadoBusquedaJson && this.resultadoBusquedaJson.length > 0) {
              clientesSysco = this.resultadoBusquedaJson as unknown as Record<string, unknown>[];
            } else if (this.lecturasLayer) {
              const features = this.lecturasLayer.getSource()?.getFeatures() || [];
              if (features.length > 0) {
                clientesSysco = features.map((f) => f.getProperties() as Record<string, unknown>);
              } else if (this.resultadosTab && this.resultadosTab.length > 0) {
                clientesSysco = this.resultadosTab as unknown as Record<string, unknown>[];
              }
            }
          }

          console.log(
            `[DETECCION-COMERCIOS] Comercios detectados: ${comercios.length}. Clientes DB en radio: ${clientesDb?.length || 0}.`,
          );

          this.resumenOsm = this.osmComerciosService.cruzarComerciosConClientes(
            comercios,
            clientesSysco,
            this.gis.proyeccionUtm,
            centroWgs84,
            radioMetros,
          );
          // La tabla ya no se abre inmediatamente encima del mapa.
          // En su lugar, se muestran las cantidades como cards flotantes en el mapa (estilo control digitación)
          // y el usuario abre la tabla aparte haciendo clic en "Ver Tabla" o en cualquiera de las cards.
          this.mostrarDialogoOsm = true;
          this.avisar(
            "success",
            "Detección completada",
            `Se detectaron ${comercios.length} comercios: ${this.resumenOsm.coincidentes} formalizados, ${this.resumenOsm.cambioDeUso} cambio de uso y ${this.resumenOsm.noRegistrados} sin cliente.`,
          );
        },
        error: (err) => {
          this.cargando = false;
          console.error("Error al detectar comercios OSM:", err);
          const detalle =
            err?.message ||
            "No se pudo consultar el servicio de OpenStreetMap. Verifique su conexión a internet.";
          this.avisar("error", "Error OSM", detalle);
        },
      });
  }

  centrarComercioOsmEnMapa(comercio: ComercioOsm): void {
    // Ocultar la tabla flotante para que el usuario pueda ver el predio y mapa despejados
    this.mostrarDialogoOsm = false;

    if (comercio.clienteCercano?.codcliente) {
      const codigo = String(comercio.clienteCercano.codcliente).trim();
      this.searchSuministro = codigo;

      // Realiza exactamente la misma búsqueda que el buscador del main:
      // Activa capas de búsqueda (usuarios y lotes), consulta al backend, agrega
      // el punto a la capa de lecturas, agrega las acometidas, encuadra el mapa,
      // resalta el predio catastral y abre la ficha con fotos, medidor y deuda.
      this.buscarClientes(
        { codcliente: codigo },
        `Buscando suministro ${codigo} (${comercio.nombre})...`,
        `No se encontró el suministro ${codigo} en el sistema.`,
        CAPAS_DE_BUSQUEDA,
      );

      this.avisar(
        "info",
        comercio.nombre,
        `${comercio.rubroLegible} | Suministro identificado: ${codigo}`,
      );
    } else {
      // Comercio sin cliente vinculado en Sysco:
      // Centramos en la coordenada del comercio y consultamos el predio catastral en GeoServer
      const coordMapa = transform(comercio.coordenada, WGS84, this.gis.proyeccionMapa);
      this.map?.getView().animate({ center: coordMapa, zoom: 19, duration: 600 });

      // Asegurar que la capa de lotes esté activa y visible
      this.activarCapaPorId("lotes");

      // Consultar el predio en GeoServer para que salga la ficha del lote
      this.controladorGis?.consultarPunto(coordMapa);

      this.avisar(
        "warn",
        comercio.nombre,
        `${comercio.rubroLegible} | Sin cliente registrado. Se consultó el predio catastral en la ubicación.`,
      );
    }
  }

  abrirResumenComerciosOsm(): void {
    if (this.resumenOsm) {
      this.mostrarDialogoOsm = true;
    } else {
      this.avisar(
        "info",
        "Detección de Comercios",
        "Haga clic en el botón «Detectar Comercios» en la parte superior derecha para iniciar.",
      );
    }
  }

  private tipoPopupDeCapa(capa: BaseLayer | null): TipoPopup {
    if (capa === this.cajaAguaLayer || capa === this.acomAguaLayer)
      return "agua";
    if (capa === this.fichaAlcLayer || capa === this.acomDesagueLayer)
      return "alcantarillado";
    return "lectura";
  }

  private initClick(): void {
    this.map?.on("singleclick", async (evt) => {
      if (this.modoDeteccionOsm) {
        this.ejecutarDeteccionDirectaEnPunto(evt.coordinate, this.radioDeteccionSeleccionado);
        return;
      }
      if (estaUsandoHerramientas(this.map!)) return;

      this.coordenadaUltimoClic = evt.coordinate;
      const encontrado = await elegirElementoEnPixel(
        this.map!,
        evt.pixel,
        (capa) =>
          capa !== this.circuloDeteccionLayer &&
          !capa.get("noHitDetection") &&
          !capa.get("isDrawLayer") &&
          (!capa.get(MARCA_CAPA_RESALTADO) || capa.get("esCapaPredioBuscado")),
        6,
      );
      // Varios puntos encimados (clientes de un mismo lote) y se cerró la lista sin elegir: no se hace nada.
      if (encontrado === null) return;
      const feature = encontrado?.elemento;
      const clickedLayer = encontrado?.capa ?? null;

      if (feature) {
        if (feature.get("esPredioBuscado")) {
          const codcliente = String(feature.get("codcliente") || "");
          this.controladorGis?.consultarPunto(evt.coordinate);
          if (codcliente && (!this.lecturaSeleccionada || String(this.lecturaSeleccionada.codcliente) !== codcliente)) {
            this.buscarClientePorCodigo(codcliente);
          }
          this.pestanaActivaPopup = "cliente";
          return;
        }

        this.seleccionarFeature(feature, this.tipoPopupDeCapa(clickedLayer));
      } else {
        this.controladorGis?.consultarPunto(evt.coordinate);
      }
    });
  }

  private seleccionarFeature(feature: Feature, tipo: TipoPopup): void {
    this.controladorGis?.cerrarPopupGis();
    this.sinUbicacion = false;
    this.tipoPopup = tipo;
    this.featureSeleccionado = feature;
    this.refrescarCapasVector();
    this.lecturaSeleccionada = feature.getProperties() as RegistroLectura;
    this.cargarDatosPopup(this.lecturaSeleccionada);

    const codigo = this.codigoDe(this.lecturaSeleccionada);
    const geom = feature.getGeometry();
    const coordenada = geom instanceof Point ? geom.getCoordinates() : undefined;
    const sinMedidor = this.esClienteSinMedidor(this.lecturaSeleccionada);
    this.controladorGis?.marcarPredio(codigo, coordenada, sinMedidor);

    if (this.mostrarSearchPanel) {
      this.buscadorEstabaAbierto = true;
      this.mostrarSearchPanel = false;
    }
  }

  setBaseLayer(id: string): void {
    this.baseActive = id;
    this.osmLayer?.setVisible(id === "osm");
    this.satelitalLayer?.setVisible(id === "satelital");
  }

  toggleLayer(layer: { id: string; active: boolean }): void {
    layer.active = !layer.active;
    this.mostrarCapa(layer.id, layer.active);
    if (layer.id === "usuarios" && layer.active && !this.usuariosWmsLayer) {
      const total = this.lecturasLayer?.getSource()?.getFeatures().length ?? 0;
      if (total === 0) {
        this.avisar(
          "info",
          "Capa Usuarios activada",
          "Realice una búsqueda (por suministro, calle o sector) para visualizar clientes en el mapa.",
        );
      }
    }
  }

  private mostrarCapa(id: string, visible: boolean): void {
    this.registroCapas[id]?.setVisible(visible);
    this.capasWmsDelInterruptor[id]?.setVisible(visible);
    if (id === "lotes" || id === "usuarios") this.juntarLotesYFichas();
  }

  /**
   * Con lotes y fichas encendidos, una sola tesela trae las dos capas: cada petición a un servidor lejano
   * (Iquitos) tarda ~0,5 s en ir y volver, y pedirlas por separado duplicaba la espera del mapa.
   * Con estilo propio para las fichas (EMAPA) van por separado: ese estilo solo nombra a su capa.
   */
  private sinWorkspace(nombreCapa: string): string {
    return nombreCapa.split(":").pop()!;
  }

  private juntarLotesYFichas(): void {
    if (!this.usuariosWmsLayer || !this.lotesLayer || this.gis.sldCapa("centroideFicha")) return;
    const lotes = this.gis.capa("lotes");
    const fichas = this.gis.capa("centroideFicha");
    const juntas = this.lotesLayer.getVisible() && this.isCapaUsuariosActiva();
    const capasPedidas = juntas ? `${lotes},${fichas}` : lotes;
    if (this.lotesLayer.getSource()!.getParams()["LAYERS"] !== capasPedidas) {
      this.lotesLayer.getSource()!.updateParams({ LAYERS: capasPedidas });
    }
    this.usuariosWmsLayer.setVisible(!juntas && this.isCapaUsuariosActiva());
  }

  isCapaUsuariosActiva(): boolean {
    const layer = this.commercialLayers?.find((l) => l.id === "usuarios");
    return !!(layer && layer.active);
  }

  onSucursalChange(): void {
    this.codsucCalles = null;
    if (this.tabActivaBuscador === 'calles') this.cargarCallesSucursal();
    this.reiniciarBusqueda();
  }

  private pedirClientes(filtro: BusquedaAvanzadaClientesRequest): Observable<RegistroLectura[]> {
    return this.busquedaAvanzadaService.buscarClientesAvanzada(filtro).pipe(
      timeout(MS_ESPERA_SERVIDOR),
      map((respuesta) => (respuesta?.data || []) as unknown as RegistroLectura[]),
    );
  }

  /** Cancela la petición anterior del mapa, muestra la carga y la quita siempre al terminar, con o sin error. */
  private ejecutarPeticionMapa(
    peticion: Observable<RegistroLectura[]>,
    mensaje: string,
    alResponder: (registros: RegistroLectura[]) => void,
    mensajeError: string,
  ): void {
    this.peticionMapa?.unsubscribe();
    this.mensajeCarga = mensaje;
    this.cargando = true;
    this.peticionMapa = peticion
      .pipe(
        finalize(() => (this.cargando = false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: alResponder,
        error: (error) => this.avisarErrorPeticion(error, mensajeError),
      });
  }

  private avisarErrorPeticion(error: any, mensajeError: string): void {
    if (error instanceof TimeoutError) {
      this.avisar("error", "Sin respuesta", "El servidor tardó demasiado en responder. Intente de nuevo.");
    } else if (error?.status === 401 || error?.status === 403) {
      this.avisar("error", "Acceso denegado", "No tiene permisos para consultar los clientes.");
    } else if (error?.status === 404) {
      this.avisar("error", "No encontrado", "El servicio de clientes no está disponible.");
    } else {
      this.avisar("error", "Error", mensajeError);
    }
  }

  private capasComercialesConsultables(): CapaConsultable[] {
    return [
      { rol: "rutaLectura", capa: this.rutaLecturaLayer },
      { rol: "lotes", capa: this.lotesLayer },
      { rol: "calles", capa: this.callesLayer },
      { rol: "manzanas", capa: this.manzanasLayer },
      { rol: "sectoresComerciales", capa: this.sectoresComercialesLayer },
      ...(this.fichaAguaWmsLayer ? [{ rol: "fichaAgua", capa: this.fichaAguaWmsLayer }] : []),
      ...(this.fichaAlcantarilladoWmsLayer ? [{ rol: "fichaAlcantarillado", capa: this.fichaAlcantarilladoWmsLayer }] : []),
      ...(this.usuariosWmsLayer ? [{ rol: "centroideFicha", capa: this.usuariosWmsLayer }] : []),
    ];
  }

  /** Deja encendidas solo las capas permitidas (por defecto usuarios y lotes) y apaga las técnicas. */
  desactivarCapasSecundarias(capasPermitidas: string[] = CAPAS_DE_BUSQUEDA): void {
    this.commercialLayers.forEach((c) => {
      const debeEstarActiva = capasPermitidas.includes(c.id);
      if (c.active !== debeEstarActiva) {
        c.active = debeEstarActiva;
        this.mostrarCapa(c.id, debeEstarActiva);
      }
    });
    this.capasSidebar?.apagarTecnicas();
  }

  /** Antes de cada búsqueda: sin ficha abierta, sin lote marcado y con las capas necesarias activas (sin apagar las que ya eligió el usuario). */
  private prepararNuevaBusqueda(capasVisibles: string[] = CAPAS_DE_BUSQUEDA): void {
    this.buscadorEstabaAbierto = false;
    // Al pasar de un cliente a otro del mismo lote el recuadro no se cierra: solo cambia su contenido (sin saltos).
    if (!this.eleccionEnLote) this.cerrarPopup();
    this.controladorGis?.cerrarPopupGis();
    if (!this.eleccionEnLote) this.controladorGis?.quitarPredio();
    this.controladorGis?.quitarCalle();
    capasVisibles.forEach((id) => this.activarCapaPorId(id));
  }

  private ubicarCliente(registro: RegistroLectura): void {
    const codigo = this.codigoDe(registro);
    this.searchSuministro = codigo;
    const eleccionEnLote = this.eleccionEnLote;
    this.eleccionEnLote = null;
    const punto = this.buscarPuntoPorCodigo(this.lecturasLayer, codigo);
    if (punto) {
      // El círculo del cliente queda pintado como elegido.
      this.seleccionarFeature(punto, "lectura");
      if (!eleccionEnLote) this.acercarAPunto(punto);
    } else {
      this.mostrarPopupSinPunto(registro);
    }
    if (eleccionEnLote) {
      // Elegido en la lista del lote: el mapa no se mueve y el lote marcado es el que el usuario clicó.
      const sinMedidorDelLote = this.esClienteSinMedidor(registro);
      if (eleccionEnLote.lote?.geometria) {
        this.controladorGis?.marcarLoteSinMover(eleccionEnLote.lote.geometria, codigo, sinMedidorDelLote);
      }
      if (!punto) this.controladorGis?.resaltarElementoGis(eleccionEnLote.ficha);
      this.loteSeleccionadoGis = eleccionEnLote.lote;
      this.pestanaActivaPopup = "cliente";
      return;
    }
    const geometriaPunto = punto?.getGeometry();
    const coordenada = geometriaPunto instanceof Point
      ? geometriaPunto.getCoordinates()
      : extraerCoordenada(registro, ORIGENES_COORDENADA.usuario)
        ?? extraerCoordenada(registro, ORIGENES_COORDENADA.agua)
        ?? extraerCoordenada(registro, ORIGENES_COORDENADA.predio);
    this.sinUbicacion = !coordenada;
    if (!coordenada) {
      // Si el mapa se quedara donde estaba, parecería que la ficha es de ese lugar.
      this.map?.getView().animate({ center: this.gis.vista.centro, zoom: this.gis.vista.zoom - 3, duration: 600 });
      this.avisar("warn", "Sin ubicación", `El cliente ${codigo} no tiene coordenadas registradas: solo se muestra su ficha.`);
    }
    const sinMedidor = this.esClienteSinMedidor(registro);
    this.controladorGis?.marcarPredio(codigo, coordenada ?? undefined, sinMedidor);
    if (coordenada) {
      this.consultaCapasGis.consultarPunto(this.capasComercialesConsultables(), coordenada, this.map!.getView())
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((elems) => {
          const lote = elems.find(e => e.rol === "lotes");
          if (lote) this.loteSeleccionadoGis = lote;
        });
    }
    this.pestanaActivaPopup = "cliente";
  }

  private actualizarCapasComerciales(fitBounds = true): void {
    this.estilos.limpiar();
    this.limpiarCapas();

    const registros = this.resultadoBusquedaJson || [];
    this.totalLecturas = registros.length;
    if (registros.length === 0) return;

    const puntos = (origen: keyof typeof ORIGENES_COORDENADA) => {
      const coords = new Set<string>();
      return registros
        .map((r) => crearFeaturePunto(r, ORIGENES_COORDENADA[origen]))
        .filter((f): f is Feature => {
          if (!f) return false;
          const geom = f.getGeometry();
          if (!geom || geom.getType() !== "Point") return false;
          const [lon, lat] = (geom as any).getCoordinates();
          const key = `${lon.toFixed(6)}_${lat.toFixed(6)}`;
          if (coords.has(key)) return false;
          coords.add(key);
          return true;
        });
    };

    const lineas = (
      origen: keyof typeof ORIGENES_COORDENADA,
      destino: keyof typeof ORIGENES_COORDENADA,
    ) =>
      registros
        .map((r) =>
          crearFeatureLinea(
            r,
            ORIGENES_COORDENADA[origen],
            ORIGENES_COORDENADA[destino],
            DISTANCIA_MAX_ACOMETIDA_M,
          ),
        )
        .filter((f): f is Feature => f !== null);

    const featuresUsr = puntos("usuario");
    this.lecturasLayer.getSource()!.addFeatures(featuresUsr);
    this.cajaAguaLayer.getSource()!.addFeatures(puntos("agua"));
    this.fichaAlcLayer.getSource()!.addFeatures(puntos("desague"));
    this.acomAguaLayer
      .getSource()!
      .addFeatures(lineas("agua", "acometidaAgua"));
    this.acomDesagueLayer
      .getSource()!
      .addFeatures(lineas("desague", "acometidaDesague"));

    this.totalSinCoordenadas = registros.length - featuresUsr.length;

    this.ajustarVista(fitBounds);
  }

  private ajustarVista(fitBounds: boolean): void {
    const srcUsuarios = this.lecturasLayer?.getSource();
    const srcCajaAgua = this.cajaAguaLayer?.getSource();
    if (!srcUsuarios || !srcCajaAgua) return;

    if (
      srcUsuarios.getFeatures().length === 0 &&
      srcCajaAgua.getFeatures().length === 0
    ) {
      return;
    }

    let extent: number[] | null = null;
    if (srcUsuarios.getFeatures().length > 0) extent = srcUsuarios.getExtent();
    if (srcCajaAgua.getFeatures().length > 0) {
      extent = extent
        ? extend(extent, srcCajaAgua.getExtent()!)
        : srcCajaAgua.getExtent();
    }

    if (extent && fitBounds) {
      this.map
        ?.getView()
        .fit(extent, { duration: 800, maxZoom: 18, padding: [60, 60, 60, 60] });
    }
  }

  private limpiarCapas(): void {
    this.capasVector.forEach((capa) => capa?.getSource()?.clear());
    this.controladorGis?.quitarPredio();
    this.peticionPopup?.unsubscribe();
    this.lecturaSeleccionada = null;
    this.loteSeleccionadoGis = null;
    this.featureSeleccionado = null;
    this.controladorGis?.cerrarPopupGis();
    this.datosClientePopup = null;
    this.totalLecturas = 0;
    this.totalSinCoordenadas = 0;
  }

  private refrescarCapasVector(): void {
    this.capasVector.forEach((capa) => capa?.changed());
  }

  private mostrarRegistros(registros: RegistroLectura[], encuadrar: boolean): void {
    this.resultadoBusquedaJson = registros;
    this.actualizarCapasComerciales(false);
    if (encuadrar) this.acercarARegistros(registros);
  }

  private mostrarPopupSinPunto(registro: RegistroLectura): void {
    this.controladorGis?.cerrarPopupGis();
    this.lecturaSeleccionada = registro;
    this.cargarDatosPopup(registro);
    this.centrarEnUsuario(registro);

    if (this.mostrarSearchPanel) {
      this.buscadorEstabaAbierto = true;
      this.mostrarSearchPanel = false;
    }
  }

  private buscarPuntoPorCodigo(
    capa: VectorImageLayer<VectorSource> | undefined,
    codigo: string,
  ): Feature | undefined {
    const buscado = codigo.trim().toLowerCase();
    return capa
      ?.getSource()
      ?.getFeatures()
      .find((f) => this.codigoDe(f.getProperties()).toLowerCase() === buscado);
  }

  private codigoDe(registro: any): string {
    if (!registro) return "";
    return String(
      registro["codcliente"] || registro["nroSuministro"] || "",
    ).trim();
  }

  private acercarAPunto(punto: Feature): void {
    const geometria = punto.getGeometry();
    if (!geometria) return;
    this.map?.getView().animate({
      center: getCenter(geometria.getExtent()),
      zoom: ZOOM_PREDIO,
      duration: 800,
    });
  }

  private centrarEnUsuario(registro: RegistroLectura): void {
    const coordenada = extraerCoordenada(registro, ORIGENES_COORDENADA.usuario)
                    ?? extraerCoordenada(registro, ORIGENES_COORDENADA.agua)
                    ?? extraerCoordenada(registro, ORIGENES_COORDENADA.predio);
    if (coordenada) {
      this.map
        ?.getView()
        .animate({ center: coordenada, zoom: 18, duration: 600 });
    }
  }

  private acercarARegistros(registros: any[]): void {
    if (!registros || registros.length === 0) return;

    // 1. Extraer coordenadas válidas de los registros
    const coords: [number, number][] = [];
    for (const r of registros) {
      const c = extraerCoordenada(r, ORIGENES_COORDENADA.usuario)
             ?? extraerCoordenada(r, ORIGENES_COORDENADA.agua)
             ?? extraerCoordenada(r, ORIGENES_COORDENADA.predio)
             ?? extraerCoordenada(r, ORIGENES_COORDENADA.desague);
      if (c && isFinite(c[0]) && isFinite(c[1]) && (c[0] !== 0 || c[1] !== 0)) {
        coords.push(c);
      }
    }

    let extent: number[] | null = null;
    if (coords.length > 0) {
      let minX = coords[0][0], minY = coords[0][1], maxX = coords[0][0], maxY = coords[0][1];
      for (const [x, y] of coords) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      extent = [minX, minY, maxX, maxY];
    } else {
      const srcUsr = this.lecturasLayer?.getSource();
      const srcCaja = this.cajaAguaLayer?.getSource();
      if (srcUsr && srcUsr.getFeatures().length > 0) extent = srcUsr.getExtent();
      if (srcCaja && srcCaja.getFeatures().length > 0) {
        extent = extent ? extend(extent, srcCaja.getExtent()!) : srcCaja.getExtent();
      }
    }

    if (!extent || !isFinite(extent[0])) return;

    const diffX = Math.abs(extent[2] - extent[0]);
    const diffY = Math.abs(extent[3] - extent[1]);
    if (diffX < 0.0001 && diffY < 0.0001) {
      this.map?.getView().animate({
        center: [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2],
        zoom: 18,
        duration: 800
      });
    } else if (this.controladorGis) {
      // Deja libres el panel de capas, la ficha y la tabla, y acerca hasta reconocer las manzanas.
      this.controladorGis.encuadrarEnZonaLibre(extent);
    } else {
      this.map?.getView().fit(extent, { duration: 800, maxZoom: 19, padding: [80, 80, 80, 80] });
    }
  }

  abrirBusqueda(): void {
    this.mostrarSearchPanel = true;
    this.tabActivaBuscador = 'usuario';
    this.searchSuministro = "";
    this.searchDniRuc = "";
    this.searchNombre = "";
    this.searchCatastral = "";
    this.refrescarCapasVector();
  }

  toggleBusqueda(): void {
    this.mostrarSearchPanel = !this.mostrarSearchPanel;
    if (this.mostrarSearchPanel) {
      this.cerrarPopup();
      this.buscadorEstabaAbierto = false;
      this.refrescarCapasVector();
    }
  }

  abrirBusquedaAvanzada(): void {
    this.mostrarBusquedaAvanzadaModal = true;
  }

  onClienteAvanzadoSeleccionado(cliente: any): void {
    this.mostrarBusquedaAvanzadaModal = false;
    this.mostrarSearchPanel = true;
    if (cliente?.codcliente) {
      this.searchSuministro = String(cliente.codcliente);
      this.buscarPorOpcion(1);
    }
  }

  setTabBuscador(tab: string): void {
    this.tabActivaBuscador = tab;
    this.resultadosTab = [];
    this.filtroResultados = '';
    if (tab === 'calles') this.cargarCallesSucursal();
  }

  /** Tabla de resultados filtrada con el texto que escribe el usuario; muestra todos, sin páginas. */
  get resultadosFiltrados(): RegistroLectura[] {
    const texto = this.filtroResultados.trim().toUpperCase();
    if (!texto) return this.resultadosTab;
    return this.resultadosTab.filter((registro: any) =>
      [registro.codcliente, registro.propietario, registro.descripcioncalle, registro.nrocalle, registro.codmza, registro.nrolote]
        .some((valor) => String(valor ?? '').toUpperCase().includes(texto)),
    );
  }

  private cargarTiposDocumento(): void {
    this.tipodocidentService.drop().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (tipos) => (this.tiposDocumento = tipos || []),
      error: () => (this.tiposDocumento = []),
    });
  }

  private cargarCallesSucursal(): void {
    const codsuc = this.selectedSucursal?.codsuc;
    if (!codsuc || codsuc === this.codsucCalles) return;
    this.callesService.drop_x_sucursales(codsuc).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (calles) => {
        this.callesSucursal = calles || [];
        this.codsucCalles = codsuc;
      },
      error: () => this.avisar("error", "Calles", "No se pudieron cargar las calles de la sucursal."),
    });
  }

  /** Sugiere calles cuyo nombre empieza o contiene el texto escrito (sin distinguir tildes). */
  sugerirCalles(evento: { query: string }): void {
    const texto = normalizarTexto(evento.query || '');
    if (!texto) {
      this.callesSugeridas = [...this.callesSucursal];
      return;
    }
    const empiezan: Calles[] = [];
    const contienen: Calles[] = [];
    for (const calle of this.callesSucursal) {
      const nombre = normalizarTexto(String(calle.descripcioncalle ?? ''));
      const completa = normalizarTexto(`${(calle as any).destipocalle ?? ''} ${calle.descripcioncalle ?? ''}`);
      if (nombre.startsWith(texto) || completa.startsWith(texto)) {
        empiezan.push(calle);
      } else if (nombre.includes(texto) || completa.includes(texto)) {
        contienen.push(calle);
      }
    }
    this.callesSugeridas = [...empiezan, ...contienen];
  }

  buscarPorCalle(): void {
    const calle = this.calleElegida?.descripcioncalle?.trim();
    if (!calle) {
      this.avisar("warn", "Calle", "Elija primero una calle de la lista.");
      return;
    }
    const nro = this.searchNroCalle.trim();
    const mensajeSinResultados = nro
      ? `No se encontraron clientes en "${calle}" con dirección "${nro}".`
      : `No se encontraron clientes en la calle "${calle}".`;

    this.buscarClientes(
      { codcalle: calle },
      nro ? `Buscando ${calle} ${nro}...` : 'Buscando clientes de la calle...',
      mensajeSinResultados,
      CAPAS_DE_BUSQUEDA,
      nro ? (clientes) => filtrarPorDireccionExacta(clientes, nro) : undefined,
      (todosLosClientes) => {
        const zona = this.extensionDeRegistros(todosLosClientes);
        if (zona) this.controladorGis?.marcarCalle(calle, undefined, false, zona);
      },
    );
  }

  buscarPorOpcion(op: number): void {
    if (op === 1) {
      const codigo = String(this.searchSuministro || '').trim();
      if (!codigo) return this.avisar("warn", "Campo vacío", "Ingrese el Nro. de Suministro.");
      this.buscarClientes({ codcliente: codigo }, 'Buscando el cliente...', "No se encontró ningún cliente con ese suministro.");
      return;
    }
    if (op === 2) {
      const numero = String(this.searchDniRuc || '').trim();
      if (!this.tipoDocumentoElegido) return this.avisar("warn", "Tipo de documento", "Elija primero el tipo de documento.");
      if (!numero) return this.avisar("warn", "Campo vacío", "Ingrese el número de documento.");
      this.buscarClientes(
        { tipodocident: this.tipoDocumentoElegido, nrodocumento: numero },
        'Buscando el documento...',
        "No se encontró ningún cliente con ese documento.",
      );
      return;
    }
    const nombre = String(this.searchNombre || '').trim().toUpperCase();
    if (!nombre) return this.avisar("warn", "Campo vacío", "Ingrese los apellidos y nombres.");
    this.buscarClientes({ propietario: nombre, letrainicio: 0 }, 'Buscando por nombre...', "No se encontró ningún cliente con ese nombre.");
  }

  /**
   * Todas las búsquedas llenan la tabla con todo lo que devuelve el servidor (sin páginas ni tope);
   * el mapa no se llena: solo muestra al cliente que el usuario elige. Con un único resultado se elige solo.
   */
  private buscarClientes(
    filtro: BusquedaAvanzadaClientesRequest,
    mensaje: string,
    mensajeSinResultados: string,
    capasVisibles: string[] = CAPAS_DE_BUSQUEDA,
    filtrarResultados?: (clientes: RegistroLectura[]) => RegistroLectura[],
    alCargar?: (todosLosClientes: RegistroLectura[]) => void,
    tituloSinResultados = "Sin resultados",
  ): void {
    this.prepararNuevaBusqueda(capasVisibles);
    this.resultadosTab = [];
    this.filtroResultados = '';
    this.ejecutarPeticionMapa(
      this.pedirClientes({ codsuc: this.selectedSucursal?.codsuc || 'ALL', inicio: 0, nropagina: SIN_TOPE_DE_REGISTROS, ...filtro }),
      mensaje,
      (clientes) => {
        const filtrados = filtrarResultados ? filtrarResultados(clientes) : clientes;
        this.resultadosTab = filtrados;
        alCargar?.(clientes);
        if (filtrados.length === 0) {
          this.eleccionEnLote = null;
          this.avisar("warn", tituloSinResultados, mensajeSinResultados);
        } else if (filtrados.length === 1) {
          this.elegirResultado(filtrados[0]);
        }
      },
      "Ocurrió un error al buscar los clientes.",
    );
  }

  private extensionDeRegistros(registros: RegistroLectura[]): Extent | undefined {
    const extension = createEmpty();
    for (const registro of registros) {
      const coord = extraerCoordenada(registro, ORIGENES_COORDENADA.usuario);
      if (coord) extend(extension, [coord[0], coord[1], coord[0], coord[1]]);
    }
    return isEmpty(extension) ? undefined : extension;
  }

  /** Como antes: pone en el mapa todos los clientes de la tabla (los filtrados, si hay filtro) y la tabla sigue abierta. */
  agregarTodoAlMapa(): void {
    const registros = this.resultadosFiltrados;
    if (registros.length === 0) return;
    this.cerrarPopup();
    this.controladorGis?.quitarPredio();
    this.isBusquedaActiva = true;
    const nombreCalle = this.tabActivaBuscador === 'calles' ? this.calleElegida?.descripcioncalle : undefined;
    if (nombreCalle) {
      // Pinta solo los tramos de la calle en la zona de los clientes de la sucursal y encuadra sobre ellos.
      const zona = this.extensionDeRegistros(registros);
      this.mostrarRegistros(registros, !!zona);
      this.controladorGis?.marcarCalle(nombreCalle, undefined, !zona, zona);
    } else {
      this.mostrarRegistros(registros, true);
    }
    this.avisar("success", "Mapa", `Se agregaron ${registros.length} clientes al mapa.`
      + (this.totalSinCoordenadas > 0 ? ` ${this.totalSinCoordenadas} no tienen coordenadas.` : ''));
  }

  /** El usuario eligió un cliente de la tabla: el mapa muestra solo ese, con su ficha y su lote marcado. */
  elegirResultado(registro: RegistroLectura): void {
    if (this.tabActivaBuscador !== 'calles') {
      this.controladorGis?.quitarCalle();
    }
    this.isBusquedaActiva = true;
    this.mostrarRegistros([registro], false);
    this.buscadorEstabaAbierto = this.resultadosTab.length > 1;
    this.mostrarSearchPanel = false;
    this.ubicarCliente(registro);
  }

  activarCapaPorId(id: string): void {
    const layer = this.commercialLayers.find((c) => c.id === id);
    if (layer && !layer.active) {
      layer.active = true;
      this.mostrarCapa(id, true);
    }
  }

  buscarPorManzana(): void {
    if (!this.searchSector && !this.searchManzana && !this.searchLote) {
      this.avisar("warn", "Campos vacíos", "Por favor ingrese al menos el Sector, Manzana o Lote.");
      return;
    }
    this.buscarClientes(
      {
        codsector: this.searchSector.trim() || 'ALL',
        codmza: this.searchManzana.trim() || 'ALL',
        nrolote: this.searchLote.trim() || 'ALL',
      },
      'Buscando la manzana...',
      "No se encontraron clientes en la manzana o lote indicado.",
    );
  }

  buscarPorCajaAgua(): void {
    const med = this.searchMedidor.trim();
    if (!med) {
      this.avisar("warn", "Campo vacío", "Por favor ingrese el número de medidor o ficha.");
      return;
    }
    this.buscarClientes(
      { nromedidor: med },
      'Buscando el medidor...',
      `No se encontraron clientes con medidor "${med}".`,
      [...CAPAS_DE_BUSQUEDA, 'caja_agua', 'ficha_alc'],
    );
  }

  /** Clic en una fila de la tabla del área dibujada. */
  ubicarFilaEnMapa(fila: FilaListado): void {
    this.ubicarCliente(fila as unknown as RegistroLectura);
  }


  cerrarBusqueda(): void {
    this.buscadorEstabaAbierto = false;
    this.mostrarSearchPanel = false;
    this.reiniciarBusqueda();
  }

  /** Vuelve al estado inicial: sin búsqueda ni ficha, con todas las capas apagadas. */
  reiniciarBusqueda(): void {
    this.buscadorEstabaAbierto = false;
    this.peticionMapa?.unsubscribe();
    this.searchSuministro = "";
    this.searchDniRuc = "";
    this.searchNombre = "";
    this.searchCatastral = "";
    this.calleElegida = null;
    this.searchNroCalle = "";
    this.tipoDocumentoElegido = null;
    this.filtroResultados = "";
    this.searchSector = "";
    this.searchManzana = "";
    this.searchLote = "";
    this.searchMedidor = "";
    this.resultadosTab = [];
    this.cerrarPopup();
    this.controladorGis?.cerrarPopupGis();
    this.controladorGis?.quitarPredio();
    this.controladorGis?.quitarCalle();
    // Vuelve a como abre la pantalla, sin pedir los usuarios de la sucursal.
    this.desactivarCapasSecundarias(this.capasAlAbrir);
    this.isBusquedaActiva = false;
    this.mostrarRegistros([], false);
    this.limpiarURL();
  }

  cerrarPopup(): void {
    this.peticionPopup?.unsubscribe();
    this.sinUbicacion = false;
    this.cargandoImagenes = false;
    this.lecturaSeleccionada = null;
    this.loteSeleccionadoGis = null;
    this.pestanaActivaPopup = 'cliente';
    this.featureSeleccionado = null;
    this.controladorGis?.cerrarPopupGis();
    this.controladorGis?.quitarPredio();
    this.refrescarCapasVector();
    this.datosClientePopup = null;
    this.imagenesPopup = [];
    this.limpiarURL();

    if (this.buscadorEstabaAbierto) {
      this.mostrarSearchPanel = true;
      this.buscadorEstabaAbierto = false;
    }
  }

  getDescripcionEstadoLectura(codigo: string): string {
    if (!codigo) return "-";
    return codigo;
  }

  private situacionMedidor(): string {
    return String(this.datosClientePopup?._medidor?.situacionmed ?? "").trim();
  }

  getEtiquetaMovimientoMedidor(): string {
    switch (this.situacionMedidor()) {
      case "2": return "F. Retiro";
      case "3": return "F. Reinstalación";
      default: return "F. Instalación";
    }
  }

  getFechaMovimientoMedidor(): string {
    const medidor: any = this.datosClientePopup?._medidor;
    switch (this.situacionMedidor()) {
      case "2": return formatoFechaCorta(medidor?.fecharetiro);
      case "3": return formatoFechaCorta(medidor?.fechareinst);
      default: return formatoFechaCorta(medidor?.fechainst || medidor?.fechainsmed);
    }
  }

  verMasInformacion(codcliente: string | undefined): void {
    if (!codcliente) return;
    abrirConsultaUsuario(
      this.dialogService,
      codcliente,
      // Primero la del propio cliente; la del filtro queda solo de respaldo.
      this.lecturaSeleccionada?.codsuc || this.datosClientePopup?.codsuc || this.selectedSucursal?.codsuc || "002"
    ).then((referencia) => (this.ref = referencia));
  }

  private cargarDatosPopup(lectura: RegistroLectura): void {
    // Si se elige otro cliente antes de que responda el anterior, sus datos no deben llegar a la ficha nueva.
    this.peticionPopup?.unsubscribe();
    this.imagenesPopup = [];
    this.datosClientePopup = null;
    this.cargandoImagenes = true;
    const codsuc = lectura.codsuc || this.selectedSucursal?.codsuc || "002";
    const codcliente = lectura.codcliente;

    if (!this.catastroService.urlAdministracion || this.catastroService.urlAdministracion.includes('undefined')) {
      this.catastroService.urlAdministracion = 'https://167.88.36.54:8889/vektors/backend/api-georeferencia/v1/vektors-catastro/';
    }

    this.peticionPopup = forkJoin({
      imagenes: this.controlImgService
        .read_x_tipolistar({
          codsuc,
          codcliente,
          ...rangoFotosRecientes(),
          tipoarchivo: "IMG",
          tiporecepcion: TIPOS_RECEPCION_FOTOS_LECTURA,
        })
        .pipe(catchError(() => of({ mensaje: "ERROR", data: [] }))),
      cliente: this.clientesService
        .obtener_datos_ficha_catastral(codsuc, codcliente)
        .pipe(catchError(() => of(null))),
      catastro: this.catastroService
        .buscarClienteCatastro({
          codsuc: codsuc,
          codcliente: Number(codcliente),
        })
        .pipe(catchError(() => of({ data: [] } as any))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ imagenes, cliente, catastro }) => {
          this.cargandoImagenes = false;
          if (!this.lecturaSeleccionada) return;

          let catastroData: any = null;
          if (catastro?.data) {
            catastroData = Array.isArray(catastro.data) ? catastro.data[0] : catastro.data;
          }

          if (cliente) {
            this.datosClientePopup = {
              ...(cliente.clie || {}),
              ...(catastroData || {}),
              _predio: cliente.pred || {},
              _medidor: cliente.medidor_cliente || {},
              _conexionAgua: cliente.conx_agua || {},
              _conexionDesague: cliente.conx_desague || {},
              _calidad: cliente.calidad || {},
            };
          } else if (catastroData) {
            this.datosClientePopup = {
              ...catastroData,
              _predio: {},
              _medidor: {},
              _conexionAgua: {},
              _conexionDesague: {},
              _calidad: {},
            };
          }

          if (catastroData) {
            const lonVal = catastroData.longitud || catastroData.lon || this.lecturaSeleccionada.longitud || this.lecturaSeleccionada.lon || this.lecturaSeleccionada.lonpredio;
            const latVal = catastroData.latitud || catastroData.lat || this.lecturaSeleccionada.latitud || this.lecturaSeleccionada.lat || this.lecturaSeleccionada.latpredio;
            this.lecturaSeleccionada = {
              ...catastroData,
              ...this.lecturaSeleccionada,
              longitud: lonVal,
              latitud: latVal,
              lon: lonVal,
              lat: latVal,
              mesesdeuda: catastroData.mesesdeuda ?? this.lecturaSeleccionada.mesesdeuda,
              impmestotal: catastroData.impmestotal ?? this.lecturaSeleccionada.impmestotal,
              impdeudatotal: catastroData.impdeudatotal ?? this.lecturaSeleccionada.impdeudatotal,
              impintereses: catastroData.impintereses ?? this.lecturaSeleccionada.impintereses,
              impsaldorefin: catastroData.impsaldorefin ?? this.lecturaSeleccionada.impsaldorefin,
              telefono: catastroData.telefono || this.lecturaSeleccionada.telefono,
              email: catastroData.email || this.lecturaSeleccionada.email,
              inquilino: catastroData.inquilino || this.lecturaSeleccionada.inquilino,
              ruc: catastroData.ruc || this.lecturaSeleccionada.ruc,
              desdiametro_a: catastroData.desdiametro_a || this.lecturaSeleccionada.desdiametro_a,
              desdiametro_d: catastroData.desdiametro_d || this.lecturaSeleccionada.desdiametro_d,
              estadovma: catastroData.estadovma ?? this.lecturaSeleccionada.estadovma,
              unidaddom: catastroData.unidaddom ?? this.lecturaSeleccionada.unidaddom,
              unidadcom: catastroData.unidadcom ?? this.lecturaSeleccionada.unidadcom,
              unidadind: catastroData.unidadind ?? this.lecturaSeleccionada.unidadind,
              fechacontrato: catastroData.fechacontrato || this.lecturaSeleccionada.fechacontrato,
            };
          }

          this.imagenesPopup =
            imagenes?.mensaje === "EXITO" && imagenes?.data?.length > 0
              ? imagenes.data
                  .filter((e: any) => !e.tiporecepcionimages?.includes("FIRMA"))
                  .map((e: any) => ({
                    ...e,
                    src: e.img64?.startsWith("data:")
                      ? e.img64
                      : "data:image/jpeg;base64," + e.img64,
                    fechareg: e?.fechareg,
                  }))
              : [];

          const sinMedidor = this.esClienteSinMedidor(this.lecturaSeleccionada, this.datosClientePopup);
          this.controladorGis?.actualizarPredioSinMedidor(sinMedidor);
          this.refrescarCapasVector();
        },
        error: () => {
          this.cargandoImagenes = false;
        },
      });
  }

  esClienteSinMedidor(registro?: any, datosPopup?: any): boolean {
    const r = registro || this.lecturaSeleccionada;
    const dp = datosPopup || this.datosClientePopup;
    if (!r && !dp) return false;

    const medidorVal = (
      dp?._medidor?.nromed ||
      dp?._medidor?.nromedidor ||
      dp?.nromed ||
      dp?.nromedidor ||
      r?.nromed ||
      r?.nromedidor ||
      ""
    )
      .toString()
      .trim()
      .toUpperCase();

    if (
      !medidorVal ||
      medidorVal === "SIN MEDIDOR" ||
      medidorVal === "-" ||
      medidorVal === "0" ||
      medidorVal === "S/M" ||
      medidorVal === "SN"
    ) {
      return true;
    }

    const estado = (r?.estadomedidor || dp?._medidor?.estadomedidor || "")
      .toString()
      .trim()
      .toUpperCase();
    if (estado === "SIN MEDIDOR" || estado === "S/M") {
      return true;
    }

    return false;
  }

  abrirStreetView(x?: unknown, y?: unknown): void {
    let finalX: any = x;
    let finalY: any = y;

    const esValido = (v: any) => v != null && v !== "" && !isNaN(Number(v)) && Number(v) !== 0;

    // 1. Si no se recibieron valores válidos, buscar en lecturaSeleccionada y datosClientePopup
    if (!esValido(finalX) || !esValido(finalY)) {
      const ls: any = this.lecturaSeleccionada || {};
      const dp: any = this.datosClientePopup || {};
      const pred: any = dp._predio || {};

      finalX = [ls.lon, ls.longitud, ls.lonpredio, ls.coord_x, ls.x,
                dp.lon, dp.longitud, dp.lonpredio, dp.coord_x, dp.x,
                pred.lonpredio, pred.lon, pred.coord_x, pred.x].find(esValido);

      finalY = [ls.lat, ls.latitud, ls.latpredio, ls.coord_y, ls.y,
                dp.lat, dp.latitud, dp.latpredio, dp.coord_y, dp.y,
                pred.latpredio, pred.lat, pred.coord_y, pred.y].find(esValido);
    }

    // 2. Extraer mediante utilitario de coordenadas
    if ((!esValido(finalX) || !esValido(finalY)) && this.lecturaSeleccionada) {
      const coordExtraida = extraerCoordenada(this.lecturaSeleccionada as any, ORIGENES_COORDENADA.usuario)
        ?? extraerCoordenada(this.lecturaSeleccionada as any, ORIGENES_COORDENADA.predio);
      if (coordExtraida) {
        finalX = coordExtraida[0];
        finalY = coordExtraida[1];
      }
    }

    // 3. Extraer desde datosClientePopup
    if ((!esValido(finalX) || !esValido(finalY)) && this.datosClientePopup) {
      const coordExtraida = extraerCoordenada(this.datosClientePopup as any, ORIGENES_COORDENADA.usuario)
        ?? extraerCoordenada(this.datosClientePopup as any, ORIGENES_COORDENADA.predio);
      if (coordExtraida) {
        finalX = coordExtraida[0];
        finalY = coordExtraida[1];
      }
    }

    // 4. Buscar geometría desde featureSeleccionado
    if ((!esValido(finalX) || !esValido(finalY)) && this.featureSeleccionado) {
      const geom = this.featureSeleccionado.getGeometry();
      if (geom && typeof (geom as any).getCoordinates === 'function') {
        const coords = (geom as any).getCoordinates();
        if (Array.isArray(coords) && coords.length >= 2) {
          finalX = coords[0];
          finalY = coords[1];
        }
      }
    }

    // 5. Buscar feature en la capa lecturas por código de cliente
    if ((!esValido(finalX) || !esValido(finalY)) && this.lecturaSeleccionada) {
      const cod = this.codigoDe(this.lecturaSeleccionada);
      if (cod) {
        const punto = this.buscarPuntoPorCodigo(this.lecturasLayer, cod);
        if (punto) {
          const geom = punto.getGeometry();
          if (geom && typeof (geom as any).getCoordinates === 'function') {
            const coords = (geom as any).getCoordinates();
            if (Array.isArray(coords) && coords.length >= 2) {
              finalX = coords[0];
              finalY = coords[1];
            }
          }
        }
      }
    }

    if (!esValido(finalX) || !esValido(finalY)) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }

    let lonLat: [number, number] | null = null;
    const numX = Number(finalX);
    const numY = Number(finalY);

    // Si viene en Web Mercator (EPSG:3857, valores absolutos > 2,000,000)
    if (Math.abs(numX) > 2000000 || Math.abs(numY) > 2000000) {
      lonLat = transform([numX, numY], 'EPSG:3857', WGS84) as [number, number];
    } else {
      lonLat = coordenadaLonLat(numX, numY, this.gis.proyeccionUtm);
    }

    if (!lonLat) {
      this.avisar("warn", "Aviso", "No hay coordenadas válidas para abrir Street View.");
      return;
    }

    // Inversión salvaguarda: si viene latitud en X y longitud en Y para Perú
    // En Perú: Latitud aprox [-19, 0], Longitud aprox [-82, -68]
    if (Math.abs(lonLat[0]) <= 25 && Math.abs(lonLat[1]) > 60) {
      lonLat = [lonLat[1], lonLat[0]];
    }

    abrirGoogleStreetView(lonLat);
  }

  private avisar(severity: "success" | "info" | "warn" | "error", summary: string, detail: string): void {
    // Un aviso largo (por qué una ficha no tiene cliente) necesita tiempo para leerse.
    this.messageService.add({ severity, summary, detail, life: Math.max(4000, detail.length * 60) });
  }

  private limpiarURL(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { codcliente: null },
      queryParamsHandling: 'merge'
    });
  }

  extraerCodigoClienteDeLote(elemento: ElementoGis): string | null {
    if (elemento.rol !== "lotes") return null;
    for (const atr of elemento.atributos) {
      const key = (atr.etiqueta || "").toLowerCase().replace(/[\s_\-.]/g, "");
      if (
        key.includes("codcliente") ||
        key.includes("nroinscrip") ||
        key.includes("suministro") ||
        key.includes("codsum") ||
        key.includes("codclie") ||
        key.includes("cliente") ||
        key === "codigo" ||
        key === "inscrip" ||
        key === "nrosuministro"
      ) {
        const val = String(atr.valor ?? "").trim();
        if (/^\d+$/.test(val) && Number(val) > 0) {
          return val;
        }
      }
    }
    return null;
  }

  /** Código de cliente de la ficha de predio de GeoServer que quedó bajo el clic; sin ficha o sin código, null. */
  /** Códigos de cliente de las fichas de predio que quedaron bajo el clic (todas las del lote), sin repetir. */
  private codigosClienteDeFichas(elementos: ElementoGis[]): { codigo: string; elemento: ElementoGis }[] {
    if (!this.usuariosWmsLayer) return [];
    const { campoCliente, atributos, campoCiudad } = this.gis.consultaCapa("centroideFicha");
    const etiqueta = campoCliente ? atributos?.[campoCliente] : undefined;
    if (!etiqueta) return [];
    const etiquetaCiudad = campoCiudad ? atributos?.[campoCiudad] : undefined;
    const fichas: { codigo: string; elemento: ElementoGis }[] = [];
    for (const elemento of elementos) {
      if (elemento.rol !== "centroideFicha") continue;
      if (etiquetaCiudad && !this.esDeLaCiudadDeTrabajo(elemento, etiquetaCiudad)) continue;
      const codigo = (elemento.atributos.find((atributo) => atributo.etiqueta === etiqueta)?.valor ?? "").trim();
      if (/^\d+$/.test(codigo) && Number(codigo) > 0 && !fichas.some((ficha) => ficha.codigo === codigo)) {
        fichas.push({ codigo, elemento });
      }
    }
    return fichas;
  }

  /**
   * Hay fichas catastrales bajo el clic pero ninguna lleva a un cliente: se explica por qué, para que el usuario
   * sepa que ve solo datos de catastro y no piense que el cliente no existe.
   */
  private avisarFichasSinCliente(elementos: ElementoGis[]): void {
    const fichas = elementos.filter((elemento) => elemento.rol === "centroideFicha");
    if (fichas.length === 0) return;
    const { campoCiudad, atributos } = this.gis.consultaCapa("centroideFicha");
    const etiquetaCiudad = campoCiudad ? atributos?.[campoCiudad] : undefined;
    const deOtraCiudad = etiquetaCiudad
      ? fichas.find((ficha) => !this.esDeLaCiudadDeTrabajo(ficha, etiquetaCiudad))
      : undefined;
    if (deOtraCiudad) {
      const ciudad = deOtraCiudad.atributos.find((atributo) => atributo.etiqueta === etiquetaCiudad)?.valor ?? "otra ciudad";
      const otra = this.gis.otrasCiudades.find((item) => item.ciudad === String(ciudad).trim().toUpperCase());
      this.avisar(
        "info",
        `Ficha de ${ciudad}`,
        otra
          ? `Esta ficha es de ${ciudad}, que tiene su propia base comercial. Para ver su cliente entre por la tarjeta ${otra.sistema}.`
          : `Esta ficha es de ${ciudad}. Para ver su cliente entre por la tarjeta Vektors.`,
      );
      return;
    }
    this.avisar(
      "info",
      "Ficha sin suministro",
      "Esta ficha catastral no tiene número de suministro (predio factible, sin conexión o por asignar). Se muestran solo sus datos de catastro.",
    );
  }

  private elegirClienteDelLote(
    fichas: { codigo: string; elemento: ElementoGis }[],
    coordenada: Coordinate,
    elementoLote: ElementoGis | null,
  ): void {
    const detalleDe = (elemento: ElementoGis) =>
      elemento.atributos
        .filter((atributo) => /v[ií]a|municipal|estado|condici/i.test(atributo.etiqueta))
        .map((atributo) => atributo.valor)
        .slice(0, 3)
        .join(" · ");
    this.loteSeleccionadoGis = elementoLote;
    const distancia = (ficha: { elemento: ElementoGis }) => {
      const punto = ficha.elemento.geometria?.getClosestPoint(coordenada);
      return punto ? (punto[0] - coordenada[0]) ** 2 + (punto[1] - coordenada[1]) ** 2 : Infinity;
    };
    const ordenadas = [...fichas].sort((una, otra) => distancia(una) - distancia(otra));
    mostrarListaEnMapa(
      this.map!,
      coordenada,
      `${ordenadas.length} clientes en este lote`,
      ordenadas.map((ficha) => ({ principal: `Suministro ${ficha.codigo}`, detalle: detalleDe(ficha.elemento), valor: ficha })),
      (ficha) => {
        this.eleccionEnLote = { lote: elementoLote, ficha: ficha.elemento };
        const capasEncendidas = this.commercialLayers.filter((capa) => capa.active).map((capa) => capa.id);
        this.buscarClientePorCodigo(ficha.codigo, [...CAPAS_DE_BUSQUEDA, ...capasEncendidas], this.avisoFichaSinCliente(ficha.codigo));
      },
      undefined,
      0,
    );
  }

  /**
   * La ficha es de la ciudad en que se trabaja (la base comercial del sistema elegido): en la otra ciudad,
   * o en la principal si se entró por la otra, su código de cliente sería de otro cliente.
   */
  private esDeLaCiudadDeTrabajo(elemento: ElementoGis, etiquetaCiudad: string): boolean {
    const ciudad = String(elemento.atributos.find((atributo) => atributo.etiqueta === etiquetaCiudad)?.valor ?? '')
      .trim().toUpperCase();
    const otraCiudad = this.gis.otraCiudadActiva;
    if (otraCiudad) return ciudad === otraCiudad.ciudad;
    return !this.gis.otrasCiudades.some((otra) => otra.ciudad === ciudad);
  }

  buscarClientePorCodigo(
    codigo: string,
    capasVisibles: string[] = CAPAS_DE_BUSQUEDA,
    sinResultados?: { titulo: string; mensaje: string },
  ): void {
    const cod = String(codigo || "").trim();
    if (!cod) return;
    this.searchSuministro = cod;
    this.buscarClientes(
      { codcliente: cod },
      `Buscando suministro ${cod}...`,
      sinResultados?.mensaje ?? `No se encontró el suministro ${cod} en el sistema.`,
      capasVisibles,
      undefined,
      undefined,
      sinResultados?.titulo,
    );
  }

  /** Aviso cuando el suministro de una ficha catastral no existe en el sistema comercial: el dato a corregir está en la ficha. */
  private avisoFichaSinCliente(codigo: string): { titulo: string; mensaje: string } {
    return {
      titulo: "Ficha sin cliente en el comercial",
      mensaje:
        `La ficha catastral tiene el suministro ${codigo}, pero ese número no existe en el sistema comercial. ` +
        "Lo que se muestra son solo los datos y fotos de la ficha de catastro. Pida a catastro que revise el suministro de la ficha.",
    };
  }

  /** Imprime el reporte ficha individual del cliente abierto en el popup. */
  imprimirFichaCliente(): void {
    const registro = this.lecturaSeleccionada ?? this.datosClientePopup;
    if (!registro) return;
    const geom = this.featureSeleccionado?.getGeometry();
    const coord =
      (geom instanceof Point ? geom.getCoordinates() : undefined) ??
      extraerCoordenada(registro, ORIGENES_COORDENADA.usuario) ??
      extraerCoordenada(registro, ORIGENES_COORDENADA.agua) ??
      extraerCoordenada(registro, ORIGENES_COORDENADA.predio) ??
      this.coordenadaUltimoClic ??
      undefined;
    void this.controladorGis?.descargarPdfCliente(
      { ...(this.datosClientePopup ?? {}), ...(this.lecturaSeleccionada ?? {}) } as Record<string, unknown>,
      coord,
    );
  }

}

function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function normalizarNumeroDireccion(texto: string): string {
  return normalizarTexto(texto).replace(/^0+(?=\d)/, "").replace(/\s+/g, " ");
}

/** Prioriza coincidencia exacta en `nrocalle`; si no hay, busca coincidencia parcial en la dirección completa. */
function filtrarPorDireccionExacta(clientes: RegistroLectura[], direccionBuscada: string): RegistroLectura[] {
  const nroBuscado = normalizarNumeroDireccion(direccionBuscada);
  const textoBuscado = normalizarTexto(direccionBuscada);
  if (!textoBuscado) return clientes;

  const exactos = clientes.filter((registro: any) => {
    const nro = normalizarNumeroDireccion(String(registro.nrocalle ?? ""));
    return nro !== "" && nro === nroBuscado;
  });
  if (exactos.length > 0) return exactos;

  return clientes.filter((registro: any) => {
    const completa = normalizarTexto(
      `${registro.descripcioncorta ?? ""} ${registro.descripcioncalle ?? ""} ${registro.nrocalle ?? ""} ${registro.referencia ?? ""}`,
    );
    return completa.includes(textoBuscado);
  });
}
