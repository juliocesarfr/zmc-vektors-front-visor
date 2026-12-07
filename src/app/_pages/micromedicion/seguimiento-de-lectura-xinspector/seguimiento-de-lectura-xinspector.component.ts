import {
  Component,
  AfterViewInit,
  OnInit,
  OnDestroy,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  NgZone,
  ViewChild,
  ElementRef,
  inject,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { CommonModule } from "@angular/common";
import { forkJoin, of, Subject } from "rxjs";
import { catchError, switchMap, tap, takeUntil } from "rxjs/operators";
import { DialogService, DynamicDialogRef } from "primeng/dynamicdialog";

import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorImageLayer from "ol/layer/VectorImage";
import LayerGroup from "ol/layer/Group";
import BaseLayer from "ol/layer/Base";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import VectorSource from "ol/source/Vector";
import TileWMS from "ol/source/TileWMS";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import LineString from "ol/geom/LineString";
import { getCenter } from "ol/extent";

import { MessageService } from "primeng/api";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { volverAlMainGeoreferencia } from "../../../shared/utils/navegacion.utils";
import { SelectModule } from "primeng/select";
import { MultiSelectModule } from "primeng/multiselect";
import { ButtonModule } from "primeng/button";
import { ToastModule } from "primeng/toast";
import { TableModule } from "primeng/table";
import { InputTextModule } from "primeng/inputtext";

import { AperturaMicromedicionService } from "@host/_servicios/micromedicion/apertura-micromedicion.service";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { SectoresCicloService } from "@host/_servicios/seguridad/sectores-ciclo.service";
import { MicromedicionService } from "@host/_servicios/vektors/micromedicion.service";
import { Filtroresumenxinspector } from "@host/_models/vektors/Filtroresumenxinspector";
import { Filtrodetalletomalectura_xinspector } from "@host/_models/vektors/Filtrodetalletomalectura_xinspector";

import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import { COLORES_SEGUIMIENTO_LECTURA } from "../../../shared/constantes/colores-mapa";
import { LISTA_MESES, SECTOR_TODOS } from "../../../shared/constantes/lecturas";
import { SectorCiclo } from "@host/_models/vektors/SectorCiclo";
import { ROTULO_ENVIVO_MS } from "../../../shared/mapa/destello-lecturas";
import { extraerCoordenada, crearFeaturePunto, crearFeatureLinea } from "../../../shared/mapa/geo.utils";
import {
  MapEstilosFactory,
  RADIOS_LECTURA,
  RADIOS_FICHA,
} from "../../../shared/mapa/mapa-estilos";
import { estaUsandoHerramientas } from "../../../shared/mapa/herramientas-medicion";
import { MARCA_CAPA_RESALTADO } from "../../../shared/mapa/interaccion-gis";
import { ControladorMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { PanelesMapaGisComponent } from "../../../shared/components/paneles-mapa-gis/paneles-mapa-gis.component";
import { ColumnaListado, FilaListado, direccionDe } from "../../../shared/utils/listado-excel";
import { ExcelService } from "@host/_servicios/reportes/excel.service";
import { DestelloLecturas } from "../../../shared/mapa/destello-lecturas";
import { CapaConsultable, ConsultaCapasGisService, GisConfigService } from "../../../core/gis";
import {
  LecturasEnVivoService,
} from "../../../core/tiempo-real";
import { ContextoTiempoReal, LecturaEnVivo } from "@host/_models/vektors/LecturaEnVivo";
import { observarTamanoMapa } from "../../../shared/mapa/observar-tamano-mapa";
import { CapasSidebarComponent } from "../../../shared/components/capas-sidebar/capas-sidebar.component";
import { crearCapaWms, crearCapaOsm, crearCapaSatelital, CAPAS_BASE_UI } from "../../../shared/mapa/capas";
import { coordenadaLonLat, abrirGoogleStreetView } from "../../../shared/mapa/street-view";
import { abrirConsultaUsuario } from "../../../shared/dialogos/consulta-usuario.dialog";
import {
  ORIGEN_TOMA_INSPECTOR,
  MINIMO_TOMAS_REPETIDAS,
  clasificarToma,
  clavePunto,
  comoLista,
  distanciaTomaM,
  esLecturaTomada,
} from "./seguimiento-lectura.reglas";
import { InspectorLectura } from "@host/_models/vektors/InspectorLectura";
import { ResumenTomaLecturaInspector } from "@host/_models/vektors/ResumenTomaLecturaInspector";
import { DetalleTomaLecturaInspector } from "@host/_models/vektors/DetalleTomaLecturaInspector";

import { FotosFichaClienteComponent } from "../../../shared/components/fotos-ficha-cliente/fotos-ficha-cliente.component";
import { elementoEnPixel } from "../../../shared/mapa/elemento-bajo-cursor";
import { elegirElementoEnPixel } from "../../../shared/mapa/elegir-elemento-en-pixel";
import { EstadosMedidorService } from "../../../core/gis/estados-medidor.service";
import { EstadoMedidor } from "@host/_models/vektors/EstadoMedidor";
const COLUMNAS_TABLA_SEGUIMIENTO: ColumnaListado[] = [
  { campo: "codcliente", titulo: "Cód. cliente", anchoExcel: 12 },
  { campo: "propietario", titulo: "Titular", anchoExcel: 35 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 35 },
  { campo: "codmza", titulo: "Mza", anchoExcel: 8 },
  { campo: "nrolote", titulo: "Lote", anchoExcel: 8 },
  { campo: "nromed", titulo: "Medidor", anchoExcel: 15 },
  { campo: "lecturaultima", titulo: "Lect. actual", anchoExcel: 12 },
  { campo: "consumo", titulo: "Consumo", anchoExcel: 10 },
  { campo: "estadomedidor", titulo: "Estado del medidor", anchoExcel: 28 },
  { campo: "situacionToma", titulo: "Lectura", anchoExcel: 12 },
  { campo: "distanciaToma", titulo: "Distancia de la toma", anchoExcel: 14 },
  { campo: "fechamovil", titulo: "Fecha de toma", anchoExcel: 20 },
  { campo: "inspector", titulo: "Inspector", anchoExcel: 30 },
];

@Component({
  selector: "app-seguimiento-de-lectura-xinspector",
  standalone: true,
  imports: [FotosFichaClienteComponent, 
    CapasSidebarComponent,
    PanelesMapaGisComponent,
    CommonModule,
    FormsModule,
    SelectModule,
    MultiSelectModule,
    ButtonModule,
    ToastModule,
    TableModule,
    InputTextModule,
  ],
  templateUrl: "./seguimiento-de-lectura-xinspector.component.html",
  styleUrl: "./seguimiento-de-lectura-xinspector.component.scss",
  providers: [
    MessageService,
    DialogService,
    // Al destruirse se da de baja del socket sin cerrarlo para las demás pantallas.
    LecturasEnVivoService,
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class SeguimientoDeLecturaXinspectorComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  private readonly destroyRef = inject(DestroyRef);

  // Al cambiar de opción en un combo se cancelan las cargas que siguen pendientes de la
  // opción anterior; si no, una respuesta que llega tarde llenaría los combos con datos viejos.
  private readonly cicloCambiado = new Subject<void>();
  private readonly sucursalCambiada = new Subject<void>();
  private readonly gis = inject(GisConfigService);
  private readonly consultaCapasGis = inject(ConsultaCapasGisService);
  private readonly estadosMedidorService = inject(EstadosMedidorService);
  private readonly excelService = inject(ExcelService);
  controladorGis?: ControladorMapaGis;
  /** Detalle del inspector pintado en el mapa; con él se arma el listado del área dibujada. */
  private registrosDetalle: DetalleTomaLecturaInspector[] = [];
  private readonly estilos = new MapEstilosFactory();
  private detenerObservadorMapa?: () => void;

  private readonly enVivo = inject(LecturasEnVivoService);
  private destellos?: DestelloLecturas;
  private readonly zone = inject(NgZone);
  private readonly router = inject(Router);

  volverAlMain(): void {
    volverAlMainGeoreferencia(this.router);
  }

  totalEnVivo = 0;
  ultimaEnVivo: { inspector: string; codcliente: string } | null = null;
  conectadoEnVivo = false;
  private timeoutRotulo?: number;

  readonly COLORES = COLORES_SEGUIMIENTO_LECTURA;

  @ViewChild(CapasSidebarComponent) private capasSidebar?: CapasSidebarComponent;
  @ViewChild("mapContainer", { static: true })
  private mapContainer!: ElementRef<HTMLDivElement>;

  map!: OlMap;
  usuariosLayer!: VectorImageLayer<VectorSource>;
  tomasLayer!: VectorImageLayer<VectorSource>;
  lineasLayer!: VectorImageLayer<VectorSource>;
  lotesLayer!: TileLayer<TileWMS>;
  sectoresComercialesLayer!: TileLayer<TileWMS>;
  callesLayer!: TileLayer<TileWMS>;
  manzanasLayer!: TileLayer<TileWMS>;
  osmLayer!: TileLayer<OSM>;
  satelitalLayer!: TileLayer<XYZ>;
  private capasVector: VectorImageLayer<VectorSource>[] = [];
  private registroCapas: Record<string, BaseLayer> = {};

  dataCiclos: any[] = [];
  fechaCiclos: any;
  listaSucursales: any[] = [];
  listaSectores: SectorCiclo[] = [];
  listaInspectores: InspectorLectura[] = [];

  selectedCiclo: any = null;
  selectedSucursal: any = null;
  selectedSector: SectorCiclo | null = null;
  selectedInspector: InspectorLectura | null = null;
  listaEstadosMedidor: EstadoMedidor[] = [];
  selectedEstadosMedidor: string[] = [];
  selectedAnio = "";
  selectedMes = "";

  readonly listaMeses = LISTA_MESES;
  readonly listaYear: { anio: string }[] = Array.from(
    { length: 6 },
    (_, i) => ({
      anio: String(new Date().getFullYear() - i),
    }),
  );

  resumenInspectores: ResumenTomaLecturaInspector[] = [];

  totalRegistros = 0;
  totalTomadas = 0;
  totalSinToma = 0;
  totalSospechosas = 0;
  totalLejos = 0;

  filtrosVisible = true;
  cargando = false;
  mostrarLeyenda = true;
  mostrarResumen = true;
  mostrarSearchPanel = false;
  searchCodCliente = "";
  registroSeleccionado: DetalleTomaLecturaInspector | null = null;
  featureSeleccionado: Feature | null = null;
  baseActive: string | null = "osm";
  ref: DynamicDialogRef | null | undefined;

  readonly baseLayers = CAPAS_BASE_UI;

  commercialLayers = [
    { id: "usuarios", label: "Usuarios", active: true },
    { id: "tomas", label: "Puntos de Toma", active: true },
    { id: "lineas", label: "Líneas Usuario → Toma", active: true },
    { id: "lotes", label: "Lotes", active: true },
    { id: "sectores", label: "Sectores Comerciales", active: false },
    { id: "manzanas", label: "Manzanas", active: false },
    { id: "calles", label: "Calles", active: false },
  ];

  constructor(
    private aperturaService: AperturaMicromedicionService,
    private sucursalesService: SucursalesService,
    private sectoresService: SectoresCicloService,
    private micromedicionService: MicromedicionService,
    private messageService: MessageService,
    private dialogService: DialogService,
  ) {}

  ngOnInit(): void {
    this.commercialLayers = this.gis.soloCapasPublicadas(this.commercialLayers);
    this.estadosMedidorService
      .listar()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((estados) => (this.listaEstadosMedidor = estados));

    this.aperturaService
      .getCiclos()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((response) => {
        if (response.status === "SUCCESS" && response.data?.length > 0) {
          this.dataCiclos = response.data;
          this.selectedCiclo = this.dataCiclos[0];
          this.onCicloChange(true);
        }
      });

    this.iniciarTiempoReal();
  }

  ngAfterViewInit(): void {
    this.crearMapa();
    this.capasSidebar?.conectarMapa(this.map);
    this.initClick();

    requestAnimationFrame(() => {
      this.map.setTarget(this.mapContainer.nativeElement);
      this.map.updateSize();
      this.controladorGis = new ControladorMapaGis(this.map, {
        consulta: this.consultaCapasGis,
        gis: this.gis,
        capasComerciales: () => this.capasComercialesConsultables(),
        capasTecnicas: () => this.capasSidebar?.capasTecnicasConsultables() ?? [],
        avisar: (detalle) => this.avisar("info", "Aviso", detalle),
        listado: {
          columnas: COLUMNAS_TABLA_SEGUIMIENTO,
          tituloReporte: "SEGUIMIENTO DE LECTURA POR INSPECTOR",
          nombreArchivo: "seguimiento_inspector_area_",
          origen: ORIGENES_COORDENADA.usuario,
          registros: () => this.registrosDetalle,
          aFila: (registro) => this.aFilaTabla(registro),
          subcabecera: () => [
            `Ciclo: ${this.selectedCiclo?.descripcion ?? "-"}`,
            `Sucursal: ${this.selectedSucursal?.nombre ?? "-"}`,
            `Sector: ${this.selectedSector?.descripcion ?? "-"}`,
            `Inspector: ${this.nombreInspector(this.selectedInspector?.codinspector)}`,
            `Periodo: ${this.selectedMes}/${this.selectedAnio}`,
            `Estado del medidor: ${this.nombresEstadosMedidor()}`,
          ],
          excelService: this.excelService,
        },
      });
      this.detenerObservadorMapa = observarTamanoMapa(
        this.map,
        this.mapContainer.nativeElement,
      );

      this.destellos = new DestelloLecturas(this.map, this.zone);
    });
  }

  ngOnDestroy(): void {
    this.detenerObservadorMapa?.();
    this.destellos?.limpiar();
    this.controladorGis?.destruir();
    clearTimeout(this.timeoutRotulo);
    this.map?.setTarget(undefined);
    this.ref?.close();
  }

  // ============================================================
  // TIEMPO REAL
  // ============================================================

  private iniciarTiempoReal(): void {
    this.enVivo.lecturas$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((lectura) => this.aplicarLecturaEnVivo(lectura));

    this.enVivo.conectado$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((activo) => (this.conectadoEnVivo = activo));

    this.enVivo.conectar(this.contextoTiempoReal());
  }

  private contextoTiempoReal(): ContextoTiempoReal {
    return {
      codsuc: this.selectedSucursal?.codsuc ?? null,
      codciclo: this.selectedCiclo?.codciclo ?? null,
      anio: this.selectedAnio ?? null,
      mes: this.selectedMes ?? null,
    };
  }

  private aplicarLecturaEnVivo(lectura: LecturaEnVivo): void {
    const feature = this.usuariosLayer
      ?.getSource()
      ?.getFeatures()
      .find(
        (f) => String(f.get("codcliente") ?? "").trim() === lectura.codcliente,
      );

    if (!feature) return;

    // Solo la primera vez: una corrección de la misma lectura no vuelve a sumar.
    const yaEstabaTomada = feature.get("_tomada") === true;

    if (lectura.tomada && !yaEstabaTomada) {
      feature.set("_tomada", true);
      this.totalTomadas++;
      this.totalSinToma = Math.max(0, this.totalSinToma - 1);
      this.actualizarAvanceResumen(lectura.codinspector);
    }

    if (lectura.estadolectura) {
      feature.set("estadolectura", lectura.estadolectura);
    }
    if (lectura.codinspector) {
      feature.set("_codinspector", lectura.codinspector);
    }

    this.totalEnVivo++;
    this.mostrarRotulo(lectura);

    const coordToma = this.agregarPuntoTomaEnVivo(lectura, feature);

    // El destello va sobre el punto GPS real si lo hay; si no, sobre el predio.
    const coordenada = coordToma ?? this.coordenadaDe(feature);

    if (coordenada) {
      this.destellos?.mostrar(lectura.codcliente, coordenada, {
        color: lectura.tomada ? this.COLORES.tomada : this.COLORES.sinToma,
        inspector: lectura.codinspector,
        detalle: lectura.inspector || lectura.codcliente,
      });
    }
  }

  private mostrarRotulo(lectura: LecturaEnVivo): void {
    this.ultimaEnVivo = {
      inspector: lectura.inspector || lectura.codinspector || "—",
      codcliente: lectura.codcliente,
    };

    clearTimeout(this.timeoutRotulo);
    this.timeoutRotulo = window.setTimeout(() => {
      this.ultimaEnVivo = null;
    }, ROTULO_ENVIVO_MS);
  }

  private agregarPuntoTomaEnVivo(
    lectura: LecturaEnVivo,
    featureUsuario: Feature,
  ): number[] | null {
    if (!lectura.latitud || !lectura.longitud) return null;

    const coordToma = extraerCoordenada(
      { latitud: lectura.latitud, longitud: lectura.longitud },
      ORIGEN_TOMA_INSPECTOR,
    );
    if (!coordToma) return null;

    const coordUsuario = this.coordenadaDe(featureUsuario);
    const distancia = distanciaTomaM(coordUsuario, coordToma);
    const { sospechosa, lejos } = clasificarToma(distancia);

    this.totalLejos = Math.max(
      0,
      this.totalLejos - (featureUsuario.get("_lejos") === true ? 1 : 0) + (lejos ? 1 : 0),
    );
    this.totalSospechosas = Math.max(
      0,
      this.totalSospechosas -
        (featureUsuario.get("_sospechosa") === true ? 1 : 0) +
        (sospechosa ? 1 : 0),
    );

    const props = {
      codcliente: lectura.codcliente,
      _codinspector: lectura.codinspector,
      _tomada: lectura.tomada,
      _distanciaM: distancia,
      _lejos: lejos,
      _sospechosa: sospechosa,
    };

    featureUsuario.set("_lejos", lejos);
    featureUsuario.set("_sospechosa", sospechosa);
    featureUsuario.set("_distanciaM", distancia);

    this.quitarPorCliente(this.tomasLayer, lectura.codcliente);
    this.quitarPorCliente(this.lineasLayer, lectura.codcliente);

    if (sospechosa) return null;

    const fToma = new Feature({ geometry: new Point(coordToma) });
    fToma.setProperties({ ...props, _esToma: true });
    this.tomasLayer.getSource()!.addFeature(fToma);

    if (coordUsuario) {
      const fLinea = new Feature({
        geometry: new LineString([coordUsuario, coordToma]),
      });
      fLinea.setProperties(props);
      this.lineasLayer.getSource()!.addFeature(fLinea);
    }

    return coordToma;
  }

  private quitarPorCliente(
    capa: VectorImageLayer<VectorSource>,
    codcliente: string,
  ): void {
    const source = capa?.getSource();
    if (!source) return;

    source
      .getFeatures()
      .filter((f) => String(f.get("codcliente") ?? "").trim() === codcliente)
      .forEach((f) => source.removeFeature(f));
  }

  private actualizarAvanceResumen(codinspector?: string): void {
    if (!codinspector) return;
    const fila = this.resumenInspectores.find(
      (r) => String(r.codinspector).trim() === codinspector.trim(),
    );
    if (!fila) return;

    fila.enviados = (fila.enviados ?? 0) + 1;
    fila.pendientes = Math.max(0, (fila.pendientes ?? 0) - 1);
    fila.avance = fila.asignados
      ? Math.round((fila.enviados / fila.asignados) * 100)
      : 0;
  }

  // ============================================================
  // FILTROS
  // ============================================================

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  onCicloChange(autoLoad = false): void {
    this.cicloCambiado.next();
    this.sucursalCambiada.next();
    this.selectedSucursal = null;
    this.selectedSector = null;
    this.selectedInspector = null;
    this.listaInspectores = [];
    this.limpiarResultados();
    if (!this.selectedCiclo) return;

    this.aperturaService
      .getfechaCiclos(this.selectedCiclo.codciclo)
      .pipe(
        tap((response) => {
          this.fechaCiclos = response.data;
          const hoy = new Date();
          const anio = String(hoy.getFullYear());
          if (!this.listaYear.find(y => y.anio === anio)) {
            this.listaYear.unshift({ anio: anio });
          }
          this.selectedAnio = anio;
          this.selectedMes = String(hoy.getMonth() + 1).padStart(2, '0');
        }),
        switchMap(() =>
          this.sucursalesService.drop_sucursales_x_ciclo(
            this.selectedCiclo.codciclo,
          ),
        ),
        takeUntil(this.cicloCambiado), takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((data) => {
        this.listaSucursales = data;
        if (autoLoad && data?.length > 0) {
          this.selectedSucursal = data[0];
          this.onSucursalChange();
        }
      });
  }

  onSucursalChange(): void {
    this.sucursalCambiada.next();
    this.selectedSector = null;
    this.selectedInspector = null;
    this.listaInspectores = [];
    if (!this.selectedSucursal) return;

    forkJoin({
      sectores: this.sectoresService
        .drop_sectores_x_ciclo(
          this.selectedSucursal.codsuc,
          this.selectedCiclo.codciclo,
        )
        .pipe(catchError(() => of([]))),
      inspectores: this.aperturaService
        .getInspectores(this.selectedSucursal.codsuc)
        .pipe(catchError(() => of({ data: [] }))),
    })
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ sectores, inspectores }) => {
        this.listaSectores = [SECTOR_TODOS, ...sectores];
        this.selectedSector = this.listaSectores[0];
        this.listaInspectores = inspectores?.data || [];
      });
  }

  private filtrosBasicosValidos(): boolean {
    if (
      !this.selectedCiclo ||
      !this.selectedSucursal ||
      !this.selectedAnio ||
      !this.selectedMes
    ) {
      this.avisar(
        "warn",
        "Aviso de usuario",
        "Debe seleccionar Ciclo, Sucursal, Año y Mes",
      );
      return false;
    }
    return true;
  }

  private filtroBase(): Filtroresumenxinspector {
    return {
      codciclo: this.selectedCiclo.codciclo,
      codsuc: this.selectedSucursal.codsuc,
      codsector: this.selectedSector?.codsector || "%",
      anio: this.selectedAnio,
      mes: this.selectedMes,
      estadomedidor: (this.selectedEstadosMedidor || []).join(","),
    };
  }

  private nombresEstadosMedidor(): string {
    if (!this.selectedEstadosMedidor?.length) return "TODOS";
    return this.listaEstadosMedidor
      .filter((estado) => this.selectedEstadosMedidor.includes(estado.codigo))
      .map((estado) => estado.descripcion)
      .join(", ");
  }

  // ============================================================
  // BÚSQUEDA: resumen (todos los inspectores) + detalle (uno)
  // ============================================================

  procesar(): void {
    if (!this.filtrosBasicosValidos()) return;
    if (!this.selectedInspector) {
      this.avisar("warn", "Aviso de usuario", "Seleccione un inspector");
      return;
    }

    this.cargando = true;
    this.limpiarResultados();

    this.enVivo.actualizarContexto(this.contextoTiempoReal());

    const base = this.filtroBase();
    const filtroDetalle: Filtrodetalletomalectura_xinspector = {
      ...base,
      codinspector: this.selectedInspector.codinspector,
    };

    forkJoin({
      resumen: this.micromedicionService
        .resumentomalectura_xinspectore(base)
        .pipe(catchError(() => of({ data: [] }))),
      detalle: this.micromedicionService
        .detalletomalectura_xinspector(filtroDetalle)
        .pipe(catchError(() => of({ data: [] }))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ resumen, detalle }) => {
          this.cargando = false;
          this.filtrosVisible = false;

          this.resumenInspectores = comoLista<ResumenTomaLecturaInspector>(resumen?.data);
          this.pintarDetalle(comoLista<DetalleTomaLecturaInspector>(detalle?.data));
        },
        error: () => {
          this.cargando = false;
          this.avisar(
            "error",
            "Aviso de usuario",
            "Ocurrió un error al cargar el seguimiento",
          );
        },
      });
  }

  seleccionarInspectorDesdeResumen(fila: ResumenTomaLecturaInspector): void {
    const inspector = this.listaInspectores.find(
      (i) => i.codinspector === fila.codinspector,
    );
    if (!inspector) {
      this.avisar(
        "warn",
        "Aviso",
        "El inspector no está disponible en la lista actual",
      );
      return;
    }
    this.selectedInspector = inspector;
    this.procesar();
  }

  private pintarDetalle(registros: DetalleTomaLecturaInspector[]): void {
    this.registrosDetalle = registros;
    const srcUsuarios = this.usuariosLayer.getSource()!;
    const srcTomas = this.tomasLayer.getSource()!;
    const srcLineas = this.lineasLayer.getSource()!;

    // Cuántas tomas caen en cada punto, para detectar GPS que no se movió.
    const frecuencia = new Map<string, number>();
    for (const r of registros) {
      const c = extraerCoordenada(r, ORIGEN_TOMA_INSPECTOR);
      if (!c) continue;
      const clave = clavePunto(c);
      frecuencia.set(clave, (frecuencia.get(clave) ?? 0) + 1);
    }

    for (const registro of registros) {
      this.agregarRegistroAlMapa(
        registro,
        srcUsuarios,
        srcTomas,
        srcLineas,
        frecuencia,
      );
    }
    if (this.totalRegistros === 0) {
      this.avisar(
        "info",
        "Aviso",
        "No se encontraron lecturas para el inspector seleccionado",
      );
      return;
    }

    const extent =
      srcUsuarios.getFeatures().length > 0
        ? srcUsuarios.getExtent()
        : srcTomas.getFeatures().length > 0
          ? srcTomas.getExtent()
          : null;

    if (extent) {
      this.map
        .getView()
        .fit(extent, { duration: 800, maxZoom: 18, padding: [60, 60, 60, 60] });
    }
    this.avisar(
      "success",
      "Proceso completado",
      "Seguimiento cargado en el mapa",
    );
  }

  private agregarRegistroAlMapa(
    registro: DetalleTomaLecturaInspector,
    srcUsuarios: VectorSource,
    srcTomas: VectorSource,
    srcLineas: VectorSource,
    frecuencia: Map<string, number>,
  ): void {
    const coordUsuario = extraerCoordenada(
      registro,
      ORIGENES_COORDENADA.usuario,
    );
    const coordToma = extraerCoordenada(registro, ORIGEN_TOMA_INSPECTOR);

    const tomada = esLecturaTomada(registro);
    const distancia = distanciaTomaM(coordUsuario, coordToma);
    const repetida = coordToma
      ? (frecuencia.get(clavePunto(coordToma)) ?? 0) >= MINIMO_TOMAS_REPETIDAS
      : false;
    const { sospechosa, lejos } = clasificarToma(distancia, repetida);

    const props = {
      _codinspector: this.selectedInspector?.codinspector,
      _tomada: tomada,
      _distanciaM: distancia,
      _lejos: lejos,
      _sospechosa: sospechosa,
    };

    this.totalRegistros++;
    if (tomada) this.totalTomadas++;
    else this.totalSinToma++;
    if (sospechosa) this.totalSospechosas++;
    else if (lejos) this.totalLejos++;

    const fUsuario = crearFeaturePunto(registro, ORIGENES_COORDENADA.usuario);
    if (fUsuario) {
      fUsuario.setProperties({ ...props, _esToma: false });
      srcUsuarios.addFeature(fUsuario);
    }

    if (!sospechosa) {
      const fToma = crearFeaturePunto(registro, ORIGEN_TOMA_INSPECTOR);
      if (fToma) {
        fToma.setProperties({ ...props, _esToma: true });
        srcTomas.addFeature(fToma);
      }

      // Tope alto a propósito: las líneas largas se marcan en rojo; la basura ya se descartó arriba.
      const fLinea = crearFeatureLinea(
        registro,
        ORIGENES_COORDENADA.usuario,
        ORIGEN_TOMA_INSPECTOR,
        Number.MAX_SAFE_INTEGER,
      );
      if (fLinea) {
        fLinea.setProperties(props);
        srcLineas.addFeature(fLinea);
      }
    }
  }

  limpiarResultados(): void {
    this.estilos.limpiar();
    this.capasVector.forEach((capa) => capa?.getSource()?.clear());
    this.destellos?.limpiar();
    this.registrosDetalle = [];
    this.controladorGis?.descartarListado();
    this.controladorGis?.quitarPredio();
    this.resumenInspectores = [];
    this.totalRegistros = 0;
    this.totalTomadas = 0;
    this.totalSinToma = 0;
    this.totalSospechosas = 0;
    this.totalLejos = 0;
    this.totalEnVivo = 0;
    this.ultimaEnVivo = null;
    clearTimeout(this.timeoutRotulo);
    this.registroSeleccionado = null;
    this.featureSeleccionado = null;
  }

  // ============================================================
  // MAPA
  // ============================================================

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

    this.usuariosLayer = new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      style: (f) =>
        this.estilos.punto({
          forma: "circulo",
          color: f.get("_tomada") ? this.COLORES.tomada : this.COLORES.sinToma,
          zoom: zoomActual(),
          seleccionado: f === this.featureSeleccionado,
          etiqueta: f.get("codcliente"),
          ...RADIOS_LECTURA,
        }),
    });

    this.tomasLayer = new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      style: (f) =>
        this.estilos.punto({
          forma: "rombo",
          color: this.COLORES.puntoToma,
          zoom: zoomActual(),
          seleccionado: f === this.featureSeleccionado,
          etiqueta: undefined,
          ...RADIOS_FICHA,
        }),
    });

    this.lineasLayer = new VectorImageLayer({
      imageRatio: 1.5,
      source: new VectorSource(),
      style: (f, resolution) =>
        this.estilos.lineaAcometida(
          f.get("_lejos") ? this.COLORES.lineaLejos : this.COLORES.lineaOk,
          f === this.featureSeleccionado,
          resolution,
        ),
    });

    this.capasVector = [this.usuariosLayer, this.tomasLayer, this.lineasLayer];

    this.registroCapas = {
      usuarios: this.usuariosLayer,
      tomas: this.tomasLayer,
      lineas: this.lineasLayer,
      lotes: this.lotesLayer,
      sectores: this.sectoresComercialesLayer,
      calles: this.callesLayer,
      manzanas: this.manzanasLayer,
    };

    this.map = new OlMap({
      // Sin target aquí: en el microfrontend el id "map" engancha otro div. Se asigna más abajo.
      layers: [
        new LayerGroup({ layers: [this.osmLayer, this.satelitalLayer] }),
        this.sectoresComercialesLayer,
        this.manzanasLayer,
        this.callesLayer,
        this.lotesLayer,
        this.lineasLayer,
        this.tomasLayer,
        this.usuariosLayer,
      ],
      view: new View({
        projection: this.gis.proyeccionMapa,
        center: this.gis.vista.centro,
        zoom: this.gis.vista.zoom,
      }),
    });
  }

  private initClick(): void {
    this.map.on("singleclick", async (evt) => {
      if (estaUsandoHerramientas(this.map)) return;
      const elegidoEnPunto = await elegirElementoEnPixel(this.map,
        evt.pixel,
        (capa) => !capa.get("isDrawLayer") && !capa.get(MARCA_CAPA_RESALTADO));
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

  private capasComercialesConsultables(): CapaConsultable[] {
    return [
      { rol: "lotes", capa: this.lotesLayer },
      { rol: "calles", capa: this.callesLayer },
      { rol: "manzanas", capa: this.manzanasLayer },
      { rol: "sectoresComerciales", capa: this.sectoresComercialesLayer },
    ];
  }

  private aFilaTabla(registro: Record<string, unknown>): FilaListado {
    const direccion = direccionDe(registro);
    const distancia = distanciaTomaM(
      extraerCoordenada(registro, ORIGENES_COORDENADA.usuario),
      extraerCoordenada(registro, ORIGEN_TOMA_INSPECTOR),
    );
    return {
      ...registro,
      direccion,
      situacionToma: esLecturaTomada(registro) ? "Enviada" : "Pendiente",
      distanciaToma: this.formatoDistancia(distancia),
    };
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
    this.registroSeleccionado = feature.getProperties() as DetalleTomaLecturaInspector;
    this.capasVector.forEach((capa) => capa.changed());
  }

  cerrarPopup(): void {
    this.registroSeleccionado = null;
    this.featureSeleccionado = null;
    this.capasVector.forEach((capa) => capa.changed());
  }

  abrirStreetView(x: unknown, y: unknown): void {
    const lonLat = coordenadaLonLat(x, y, this.gis.proyeccionUtm);
    if (!lonLat) {
      this.avisar("warn", "Aviso", "Coordenadas no disponibles para este predio");
      return;
    }
    abrirGoogleStreetView(lonLat);
  }

  // ============================================================
  // SIDEBAR DE CAPAS
  // ============================================================

  setBaseLayer(id: string): void {
    this.baseActive = this.baseActive === id ? null : id;
    this.osmLayer?.setVisible(this.baseActive === "osm");
    this.satelitalLayer?.setVisible(this.baseActive === "satelital");
  }

  toggleCommercialLayer(layer: { id: string; active: boolean }): void {
    layer.active = !layer.active;
    this.registroCapas[layer.id]?.setVisible(layer.active);
  }

  // ============================================================
  // BUSCADOR POR CÓDIGO DE CLIENTE (dentro de lo cargado en el mapa)
  // ============================================================

  abrirBusqueda(): void {
    this.mostrarSearchPanel = true;
    this.searchCodCliente = "";
    this.controladorGis?.quitarPredio();
  }

  buscarPorCodCliente(): void {
    const query = String(this.searchCodCliente || "").trim();
    if (!query) return;

    const feature = this.usuariosLayer
      ?.getSource()
      ?.getFeatures()
      .find((f) => String(f.get("codcliente") || "").trim() === query);

    if (!feature) {
      this.avisar(
        "warn",
        "Aviso",
        "No se encontró el usuario en el detalle cargado. Verifique el inspector y sector seleccionados.",
      );
      return;
    }

    this.seleccionarFeature(feature);
    this.acercarA(feature, 800);
    this.controladorGis?.marcarPredio(query);
    this.mostrarSearchPanel = false;
  }

  // ============================================================
  // CONSULTA GENERAL DE USUARIO
  // ============================================================

  verMasInformacion(codcliente: string | undefined): void {
    if (!codcliente) return;
    abrirConsultaUsuario(
      this.dialogService,
      codcliente,
      // Con "Todas" las sucursales el código de la sucursal sale del propio registro.
      this.registroSeleccionado?.codsuc || this.selectedSucursal?.codsuc,
    ).then((referencia) => (this.ref = referencia));
  }

  // ============================================================
  // HELPERS DE VISTA
  // ============================================================

  nombreInspector(codinspector: string | undefined): string {
    if (!codinspector) return "-";
    const insp = this.listaInspectores.find(
      (i) => i.codinspector === codinspector,
    );
    return insp ? `(${insp.codinspector}) ${insp.names}` : codinspector;
  }

  formatoDistancia(metros: number | null | undefined): string {
    if (metros == null) return "-";
    return metros >= 1000
      ? `${(metros / 1000).toFixed(2)} km`
      : `${metros.toFixed(0)} m`;
  }

  centrarEnSeleccion(): void {
    if (this.featureSeleccionado) this.acercarA(this.featureSeleccionado, 600);
  }

  private acercarA(punto: Feature, duracionMs: number): void {
    const geometria = punto.getGeometry();
    if (!geometria) return;
    this.map.getView().animate({ center: getCenter(geometria.getExtent()), zoom: 20, duration: duracionMs });
  }

  /** Coordenada de un punto del mapa; `null` si no es un punto. */
  private coordenadaDe(punto: Feature): number[] | null {
    const geometria = punto.getGeometry();
    return geometria instanceof Point ? geometria.getCoordinates() : null;
  }

  /** Clic en la tarjeta "Lecturas": Excel de todos los registros cargados. */
  async descargarClientes(): Promise<void> {
    if (this.totalRegistros === 0) return;
    const cantidad = await (this.controladorGis?.descargarTodos() ?? Promise.resolve(0));
    if (cantidad > 0) {
      this.avisar("success", "Excel descargado", `${cantidad} registros exportados.`);
    }
  }

  private avisar(
    severity: "success" | "info" | "warn" | "error",
    summary: string,
    detail: string,
  ): void {
    this.messageService.add({ severity, summary, detail });
  }
}