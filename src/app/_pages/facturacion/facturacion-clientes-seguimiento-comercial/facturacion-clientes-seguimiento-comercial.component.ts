import {
  Component,
  ViewChild,
  OnInit,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
} from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { ButtonModule } from "primeng/button";
import { ToastModule } from "primeng/toast";
import { SelectModule } from "primeng/select";
import { MessageService } from "primeng/api";
import { ConsulGenericService } from "@host/_servicios/consultaGeneral/consul-generic.service";
import { SucursalesService } from "@host/_servicios/seguridad/sucursales.service";
import { SectoresCicloService } from "@host/_servicios/seguridad/sectores-ciclo.service";
import { TarifasService } from "@host/_servicios/catastro/tarifas.service";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { forkJoin, of, Subject } from "rxjs";
import { catchError, finalize, takeUntil } from "rxjs/operators";

import OlMap from "ol/Map";
import VectorImageLayer from "ol/layer/VectorImage";
import VectorSource from "ol/source/Vector";
import { Feature } from "ol";

import { MapaVisorComponent } from "../../../shared/components/mapa-visor/mapa-visor.component";
import { MapEstilosFactory, RADIOS_LECTURA } from "../../../shared/mapa/mapa-estilos";
import { ListadoMapaGis } from "../../../shared/mapa/controlador-mapa-gis";
import { ColumnaListado } from "../../../shared/utils/listado-excel";
import { crearFeaturePunto, extraerCoordenada } from "../../../shared/mapa/geo.utils";
import { FiltroFacturacionSeguimientoComercialRequest } from "@host/_models/vektors/Facturacion/FiltroFacturacionSeguimientoComercialRequest";
import { FacturacionService } from "@host/_servicios/vektors/facturacion.service";
import { ORIGENES_COORDENADA } from "../../../shared/constantes/coordenadas";
import { LISTA_MESES } from "../../../shared/constantes/lecturas";
import { abrirGoogleStreetView } from "../../../shared/mapa/street-view";

const COLUMNAS_TABLA_SEGUIMIENTO_COMERCIAL: ColumnaListado[] = [
  { campo: "codsuc", titulo: "SUC", anchoExcel: 8 },
  { campo: "sucursal", titulo: "Sucursal", anchoExcel: 20 },
  { campo: "codsector", titulo: "SEC", anchoExcel: 8 },
  { campo: "sector", titulo: "Sector", anchoExcel: 18 },
  { campo: "codrutadistribucion", titulo: "codrutadistribucion", anchoExcel: 16 },
  { campo: "nroordenrutadist", titulo: "nroordenrutadist", anchoExcel: 16 },
  { campo: "codcliente", titulo: "Código", anchoExcel: 12 },
  { campo: "propietario", titulo: "Propietario", anchoExcel: 35 },
  { campo: "direccion", titulo: "Dirección", anchoExcel: 35 },
  { campo: "desestadoservicio", titulo: "EST.serv.", anchoExcel: 16 },
  { campo: "tiposervicio", titulo: "TIPO SERV.", anchoExcel: 14 },
  { campo: "nomtar", titulo: "CATEGORÍA", anchoExcel: 18 },
  { campo: "tipopromedio", titulo: "TP", anchoExcel: 10 },
  { campo: "nummed", titulo: "NROMED", anchoExcel: 15 },
  { campo: "volumesp", titulo: "ASIGNACIÓN", anchoExcel: 14 },
  { campo: "lecturapromedio", titulo: "Lect.Prom", anchoExcel: 12 },
  { campo: "consumo", titulo: "consumo", anchoExcel: 10 },
  { campo: "consumofac", titulo: "consumofac", anchoExcel: 12 },
  { campo: "impmesagu", titulo: "imp.agua", anchoExcel: 12 },
  { campo: "impmesalc", titulo: "imp.desague", anchoExcel: 12 },
  { campo: "nrodoc", titulo: "nrodoc", anchoExcel: 12 },
  { campo: "actividad", titulo: "actividad", anchoExcel: 25 },
  { campo: "desdiametro", titulo: "DIÁMETRO", anchoExcel: 14 },
  { campo: "situacionmed", titulo: "Situación Med", anchoExcel: 16 },
  { campo: "horasabastec", titulo: "Horas Abastec.", anchoExcel: 14 },
];

@Component({
  selector: "app-facturacion-clientes-seguimiento-comercial",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    ToastModule,
    SelectModule,
    MapaVisorComponent,
  ],
  templateUrl: "./facturacion-clientes-seguimiento-comercial.component.html",
  styleUrl: "./facturacion-clientes-seguimiento-comercial.component.scss",
  providers: [MessageService],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class FacturacionClientesSeguimientoComercialComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  private readonly cicloCambiado = new Subject<void>();
  private readonly sucursalCambiada = new Subject<void>();
  private readonly estilos = new MapEstilosFactory();

  map?: OlMap;

  cargando = false;
  filtrosVisible = true;
  totalClientes = 0;
  totalSinCoordenadas = 0;
  resultadoBusquedaJson: any[] | null = null;
  featureSeleccionado: Feature | null = null;
  clienteSeleccionado: any = null;

  dataCiclos: any[] = [];
  listaSucursales: any[] = [];
  listaSectores: any[] = [];
  listaEstadoServicio: any[] = [];
  listaTipoServicio: any[] = [];
  listaTarifas: any[] = [];
  anios: any[] = [];
  readonly meses = LISTA_MESES;

  selectedCiclo: any = null;
  selectedSucursal: any = null;
  selectedSector: any = null;
  selectedEstadoServicio: any = null;
  selectedTipoServicio: any = null;
  selectedTarifa: any = null;
  selectedAnio: any = null;
  selectedMes: any = null;

  usuariosLayer = new VectorImageLayer({
    imageRatio: 1.5,
    source: new VectorSource(),
    style: (feature) => {
      const zoom = this.map?.getView().getZoom() ?? 15;
      return this.estilos.punto({
        forma: "circulo",
        color: "#0284c7", // Sysco Blue para Seguimiento Comercial
        zoom,
        seleccionado: feature === this.featureSeleccionado,
        etiqueta: (feature as Feature).get("codcliente"),
        ...RADIOS_LECTURA,
      });
    },
    zIndex: 10,
  });

  capasVector = [this.usuariosLayer];

  constructor(
    private facturacionService: FacturacionService,
    private consulGenericService: ConsulGenericService,
    private sucursalesService: SucursalesService,
    private sectoresCicloService: SectoresCicloService,
    private tarifasService: TarifasService,
    private messageService: MessageService,
  ) {}

  ngOnInit(): void {
    this.cargarCombosEstaticos();
    this.cargarCombosDinamicos();
  }

  @ViewChild(MapaVisorComponent) private visor?: MapaVisorComponent;

  readonly listadoMapa: Omit<ListadoMapaGis, "excelService"> = {
    columnas: COLUMNAS_TABLA_SEGUIMIENTO_COMERCIAL,
    tituloReporte: "FACTURACIÓN SEGUIMIENTO COMERCIAL",
    nombreArchivo: "seguimiento_comercial_area_",
    origen: ORIGENES_COORDENADA.usuario,
    registros: () => this.resultadoBusquedaJson ?? [],
    subcabecera: () => [
      `Ciclo: ${this.selectedCiclo?.descripcion ?? "-"}`,
      `Sucursal: ${this.selectedSucursal?.nombre ?? "-"}`,
      `Sector: ${this.selectedSector?.descripcion ?? "TODOS"}`,
      `Periodo: ${this.selectedMes}/${this.selectedAnio}`,
      `Estado Servicio: ${this.getDescEstadoServicio()}`,
      `Tipo Servicio: ${this.getDescTipoServicio()}`,
      `Categoría: ${this.getDescTarifa() || "TODOS"}`,
    ],
  };

  onMapReady(map: OlMap): void {
    this.map = map;
  }

  mostrarAvisoMapa(detalle: string): void {
    this.avisar("info", "Aviso", detalle);
  }

  toggleFiltros(): void {
    this.filtrosVisible = !this.filtrosVisible;
  }

  get estaGenerandoPdf(): boolean {
    return this.visor?.estaGenerandoPdf ?? false;
  }

  imprimirFichaCliente(): void {
    if (!this.clienteSeleccionado) return;
    void this.visor?.descargarPdfCliente(this.clienteSeleccionado);
  }

  async descargarClientes(): Promise<void> {
    if (this.totalClientes === 0) return;
    const cantidad = await (this.visor?.descargarTodos() ?? Promise.resolve(0));
    if (cantidad > 0) {
      this.avisar("success", "Excel descargado", `${cantidad} clientes exportados.`);
    }
  }

  async descargarSinCoordenadas(): Promise<void> {
    if (this.totalSinCoordenadas === 0) return;
    const cantidad = await (this.visor?.descargarSinCoordenadas() ?? Promise.resolve(0));
    if (cantidad === 0) {
      this.avisar("info", "Aviso", "Todos los registros cargados tienen coordenadas.");
    } else {
      this.avisar("success", "Excel descargado", `${cantidad} registros sin coordenadas.`);
    }
  }

  private avisar(
    severity: "success" | "info" | "warn" | "error",
    summary: string,
    detail: string,
  ): void {
    this.messageService.add({ severity, summary, detail, life: 3000 });
  }

  private cargarCombosEstaticos(): void {
    const currentYear = new Date().getFullYear();
    for (let i = currentYear + 1; i >= 2020; i--) {
      this.anios.push({ label: i.toString(), value: i.toString() });
    }

    this.selectedAnio = String(currentYear);
    this.selectedMes = String(new Date().getMonth() + 1).padStart(2, "0");
  }

  private cargarCombosDinamicos(): void {
    this.cargando = true;

    forkJoin({
      ciclos: this.consulGenericService
        .getconsultaService("CCO", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      estados: this.consulGenericService
        .getconsultaService("TES", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
      tiposServ: this.consulGenericService
        .getconsultaService("TSE", "ALL", "ALL", "ALL")
        .pipe(catchError(() => of<any[]>([]))),
    })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError((err) => {
          console.error("Error cargando combos principales", err);
          this.avisar("error", "Error", "No se pudieron cargar los filtros iniciales");
          return of(null);
        }),
        finalize(() => (this.cargando = false)),
      )
      .subscribe((res) => {
        if (!res) return;
        this.dataCiclos = res.ciclos || [];
        // Como en las demás ventanas: el primer ciclo queda elegido y con él se cargan sus sucursales.
        if (!this.selectedCiclo && this.dataCiclos.length > 0) {
          this.selectedCiclo = this.dataCiclos[0];
          this.onCicloChange();
        }
        this.listaEstadoServicio = [
          { codigo: "ALL", descripcion: "TODOS" },
          ...(res.estados || []),
        ];
        this.listaTipoServicio = [
          { codigo: "ALL", descripcion: "TODOS" },
          ...(res.tiposServ || []),
        ];

        this.selectedEstadoServicio = "ALL";
        this.selectedTipoServicio = "ALL";
      });
  }

  onCicloChange(): void {
    this.cicloCambiado.next();
    this.sucursalCambiada.next();
    this.selectedSucursal = null;
    this.selectedSector = null;
    this.selectedTarifa = null;
    this.listaSucursales = [];
    this.listaSectores = [];
    this.listaTarifas = [];
    if (!this.selectedCiclo) return;
    const codCiclo =
      this.selectedCiclo.codigo ||
      this.selectedCiclo.idcodigogeneral ||
      this.selectedCiclo.codciclo;

    this.sucursalesService
      .drop_sucursales_x_ciclo(codCiclo)
      .pipe(takeUntil(this.cicloCambiado), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.listaSucursales = data || [];
          this.selectedSucursal = this.listaSucursales[0] ?? null;
          if (this.selectedSucursal) this.onSucursalChange();
        },
        error: (err) => console.error("Error al cargar sucursales:", err),
      });
  }

    onSucursalChange(): void {
    this.sucursalCambiada.next();
    this.selectedSector = null;
    this.selectedTarifa = null;
    this.listaSectores = [];
    this.listaTarifas = [];

    if (!this.selectedSucursal) return;

    const sucursalCode =
      this.selectedSucursal.codsuc ||
      this.selectedSucursal.codigo ||
      (typeof this.selectedSucursal === "string" ? this.selectedSucursal : null);

    if (!sucursalCode) return;

    this.tarifasService
      .drop(sucursalCode)
      .pipe(takeUntil(this.sucursalCambiada), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data: any) => {
          const rawList = Array.isArray(data) ? data : (data?.data || data?.response || []);
          const uniqueData = rawList.filter(
            (item: any, index: number, self: any[]) =>
              index === self.findIndex((t) => (t.nomtar || t.descripcion) === (item.nomtar || item.descripcion)),
          );
          this.listaTarifas = [
            { catetar: "ALL", nomtar: "TODOS", codigo: "ALL" },
            ...uniqueData.map((t: any) => ({
              ...t,
              catetar: t.catetar || t.codigo,
              nomtar: t.nomtar || t.descripcion,
            })),
          ];
          this.selectedTarifa = "ALL";
        },
        error: (err) => {
          console.error("Error al cargar tarifas:", err);
          this.listaTarifas = [{ catetar: "ALL", nomtar: "TODOS", codigo: "ALL" }];
          this.selectedTarifa = "ALL";
        },
      });

    const codCiclo =
      this.selectedCiclo?.codigo ||
      this.selectedCiclo?.idcodigogeneral ||
      this.selectedCiclo?.codciclo;

    if (codCiclo) {
      this.sectoresCicloService
        .drop_sectores_x_ciclo(sucursalCode, codCiclo)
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
    }
  }
  getDescEstadoServicio(): string {
    return (
      this.listaEstadoServicio?.find(
        (e) =>
          e.codigo === this.selectedEstadoServicio ||
          e.idcodigogeneral === this.selectedEstadoServicio,
      )?.descripcion ?? "TODOS"
    );
  }

  getDescTipoServicio(): string {
    return (
      this.listaTipoServicio?.find(
        (e) =>
          e.codigo === this.selectedTipoServicio ||
          e.idcodigogeneral === this.selectedTipoServicio,
      )?.descripcion ?? "TODOS"
    );
  }

  getDescTarifa(): string {
    const tarifa = this.listaTarifas?.find((e) => e.catetar === this.selectedTarifa);
    return tarifa ? tarifa.nomtar : "";
  }

  procesar(): void {
    this.limpiarCapas();
    this.cerrarPopup();

    if (!this.selectedCiclo || !this.selectedSucursal) {
      this.avisar("warn", "Faltan filtros", "Seleccione ciclo y sucursal como mínimo.");
      return;
    }

    this.cargando = true;
    const toPercent = (val: any) => (!val || val === "ALL" || val === "" ? "%" : val);

    const codCiclo =
      this.selectedCiclo.codigo ||
      this.selectedCiclo.idcodigogeneral ||
      this.selectedCiclo.codciclo;

    const filtro: FiltroFacturacionSeguimientoComercialRequest = {
      codciclo: toPercent(codCiclo),
      codsuc: toPercent(this.selectedSucursal.codsuc),
      codsector: toPercent(this.selectedSector?.codsector),
      codest: toPercent(this.selectedEstadoServicio),
      anio: toPercent(this.selectedAnio),
      mes: toPercent(this.selectedMes),
      tipserv: toPercent(this.selectedTipoServicio),
      catet: toPercent(this.selectedTarifa),
    };

    this.facturacionService
      .listarFacturacionSeguimientoComercial(filtro)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.cargando = false;
          if (response?.success) {
            this.resultadoBusquedaJson = response.data;
            this.dibujarResultados(true);
            this.filtrosVisible = false;
          } else {
            this.avisar("error", "Error", response?.mensaje || "Ocurrió un error.");
          }
        },
        error: (err) => {
          this.cargando = false;
          console.error("Error consultando seguimiento comercial:", err);
          this.avisar("error", "Error", "Problemas de conexión con el servidor");
        },
      });
  }

  limpiar(): void {
    this.selectedSucursal = null;
    this.onCicloChange();
    this.limpiarCapas();
    this.cerrarPopup();
  }

  private dibujarResultados(fitBounds = true): void {
    this.estilos.limpiar();
    this.limpiarCapas();

    const registros = this.resultadoBusquedaJson || [];
    this.totalClientes = registros.length;
    if (registros.length === 0) {
      this.avisar("info", "Aviso", "No se encontraron resultados.");
      return;
    }

    registros.forEach((r: any) => {
      [
        "lon",
        "lat",
        "longitud",
        "latitud",
        "lonpredio",
        "latpredio",
        "coord_x",
        "coord_y",
      ].forEach((key) => {
        if (typeof r[key] === "string" && r[key].includes(",")) {
          r[key] = r[key].replace(",", ".");
        }
      });
    });

    const featuresUsr = registros
      .map((r: any) => crearFeaturePunto(r, ORIGENES_COORDENADA.usuario))
      .filter((f): f is Feature => f !== null);

    this.usuariosLayer.getSource()!.addFeatures(featuresUsr);

    this.totalSinCoordenadas = registros.length - featuresUsr.length;

    if (this.totalSinCoordenadas === this.totalClientes) {
      const sample = registros[0] || {};
      const keys = Object.keys(sample)
        .filter(
          (k) =>
            k.toLowerCase().includes("lon") ||
            k.toLowerCase().includes("lat") ||
            k.toLowerCase().includes("coord") ||
            k.toLowerCase().includes("x") ||
            k.toLowerCase().includes("y"),
        )
        .join(", ");
      this.avisar(
        "warn",
        "Sin Coordenadas",
        `Revisa la consola. Posibles campos: ${keys || "Ninguno encontrado"}`,
      );
    }

    this.ajustarVista(fitBounds);
  }

  private ajustarVista(fitBounds: boolean): void {
    const srcUsuarios = this.usuariosLayer.getSource()!;
    if (srcUsuarios.getFeatures().length === 0) {
      this.avisar("info", "Aviso", "No se encontraron coordenadas para los clientes");
      return;
    }
    if (fitBounds && this.map) {
      const extent = srcUsuarios.getExtent();
      this.map
        .getView()
        .fit(extent!, { duration: 800, maxZoom: 18, padding: [60, 60, 60, 60] });
    }
    this.avisar("success", "Proceso completado", "Clientes cargados en el mapa");
  }

  private limpiarCapas(): void {
    this.usuariosLayer.getSource()?.clear();
    this.visor?.descartarListado();
    this.totalClientes = 0;
    this.totalSinCoordenadas = 0;
  }

  onFeatureClick(feature: Feature): void {
    this.featureSeleccionado = feature;

    let props = feature.getProperties();
    if (props["actinac"]) {
      props["actinac_str"] = props["actinac"] === "A" ? "ACTIVO" : "INACTIVO";
    }

    this.clienteSeleccionado = props;
    this.refrescarCapasVector();
  }

  onMapClick(): void {
    this.cerrarPopup();
  }

  cerrarPopup(): void {
    this.clienteSeleccionado = null;
    this.featureSeleccionado = null;
    this.refrescarCapasVector();
  }

  private refrescarCapasVector(): void {
    this.usuariosLayer?.changed();
  }

  abrirStreetView(): void {
    if (!this.clienteSeleccionado) return;
    const coordObj = extraerCoordenada(this.clienteSeleccionado, ORIGENES_COORDENADA["usuario"]);
    if (coordObj) {
      abrirGoogleStreetView(coordObj);
    } else {
      this.avisar("warn", "Aviso", "El cliente no tiene coordenadas válidas.");
    }
  }

  buscarCliente(query: string): void {
    if (!this.selectedSucursal) {
      this.avisar("warn", "Sucursal requerida", "Seleccione una sucursal antes de buscar por código de cliente.");
      return;
    }

    this.cargando = true;
    this.facturacionService
      .buscarFacturacionSeguimientoComercial({
        codsuc: this.selectedSucursal.codsuc,
        anio: this.selectedAnio,
        mes: this.selectedMes,
        codcliente: Number(query),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.cargando = false;
          if (response?.success && response.data) {
            this.resultadoBusquedaJson = [response.data];
            this.dibujarResultados(true);

            const features = this.usuariosLayer.getSource()?.getFeatures();
            if (features && features.length > 0) {
              this.onFeatureClick(features[0]);
            }
            this.visor?.marcarPredio(query);

            this.avisar("success", "Encontrado", `Cliente ${query} encontrado.`);
          } else {
            this.avisar("error", "No encontrado", response?.mensaje || "No existe.");
          }
        },
        error: () => {
          this.cargando = false;
          this.avisar("error", "Error", "Problemas de conexión con el servidor");
        },
      });
  }

  limpiarBusquedaCliente(): void {
    this.resultadoBusquedaJson = null;
    this.limpiarCapas();
    this.cerrarPopup();
  }
}

