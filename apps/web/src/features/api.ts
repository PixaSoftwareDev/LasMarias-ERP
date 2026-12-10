// API client centralizado por dominio. Las pantallas importan desde acá.

import type {
  CloseProductionInput,
  Client,
  ClientPriceItem,
  CreateClientInput,
  UpsertClientPricesInput,
  CreateProductInput,
  CreateRecipeInput,
  UpdateRecipeInput,
  CreateRecipeVersionInput,
  CreateSalesOrderInput,
  UpdateSalesOrderDateInput,
  UpdateSalesOrderPricesInput,
  UpdateSalesOrderTransportInput,
  UpdateClientInput,
  UpdateProductInput,
  InventoryMovement,
  Product,
  ProductionOrder,
  ProductionRecalcPreview,
  Recipe,
  RecipeSimulationResult,
  RecipeVersion,
  SalesOrder,
  SimulateRecipeInput,
  StockSummary,
  Warehouse,
  CreateWarehouseInput,
  UpdateWarehouseInput,
  SilosOverview,
  SiloTransferInput,
  SiloTransferResult,
  MilkBatchDto,
  StockEntryInput,
  ProductBatch,
  UpdateBatchInput,
  DiscardStockInput,
  CountAdjustInput,
  User,
  UpdateMeInput,
  ChangePasswordInput,
  TraceForward,
  TraceBackward,
  FefoSuggestion,
  ProductionReportRow,
  SalesByClientRow,
  SalesByPeriodRow,
  SalesByProductRow,
  YieldReportRow,
  ReportGranularity,
  ClientType,
  PriceListItem,
  UpsertPriceListInput,
  AccountBalance,
  AccountDetail,
  AccountMovement,
  RegisterPaymentInput,
  CreateReturnInput,
  CreditNote,
  CashMovement,
  CreateCashMovementInput,
  CashFlowReport,
  Account,
  CreateAccountInput,
  UpdateAccountInput,
  ExpenseCategory,
  CreateExpenseCategoryInput,
  Cheque,
  CreateChequeInput,
  UpdateChequeStatusInput,
  ProfitabilityRow,
  CostPerKgRow,
  HomeSummary,
  HomeCalendar,
  ProducerBalance,
  ProducerAccountDetail,
  ProducerPayment,
  RegisterProducerPaymentInput,
  UpdateProducerPaymentInput,
  SetTripPriceResult,
  AppSettings,
  BackupConfig,
  BackupRun,
  BackupsOverview,
  UpdateBackupConfigInput,
  CompanySettings,
  QualityLimits,
  UpdateCompanySettingsInput,
  UpdateQualityLimitsInput,
  ExchangeRate,
  UpsertExchangeRateInput,
  Supplier,
  CreateSupplierInput,
  UpdateSupplierInput,
  Payable,
  CreatePayableInput,
  SupplierPayment,
  RegisterSupplierPaymentInput,
  SupplierBalance,
  FixedCostsOverview,
  MilkMonthPrices,
  SaveMilkMonthPricesInput,
  SaveMilkMonthPricesResult,
  FixedCostType,
  FixedCostTypeInput,
  SaveFixedCostMonthInput,
} from '@lasmarias/shared-schemas';
import type { ProducerDto } from './receptions/types';
import { api, downloadFile } from '@/lib/api-client';

export const productsApi = {
  list: () => api<Product[]>('/api/products'),
  create: (input: CreateProductInput) => api<Product>('/api/products', { method: 'POST', body: input }),
  update: (id: string, input: UpdateProductInput) =>
    api<Product>(`/api/products/${id}`, { method: 'PATCH', body: input }),
};

export const clientsApi = {
  list: () => api<Client[]>('/api/clients'),
  create: (input: CreateClientInput) => api<Client>('/api/clients', { method: 'POST', body: input }),
  update: (id: string, input: UpdateClientInput) =>
    api<Client>(`/api/clients/${id}`, { method: 'PATCH', body: input }),
  // Precios particulares por cliente (override de la lista por tipo).
  prices: (id: string) => api<ClientPriceItem[]>(`/api/clients/${id}/prices`),
  upsertPrices: (id: string, input: UpsertClientPricesInput) =>
    api<ClientPriceItem[]>(`/api/clients/${id}/prices`, { method: 'PUT', body: input }),
};

export interface UpdateProducerInput {
  name?: string;
  taxId?: string;
  phone?: string;
  address?: string;
  city?: string;
  agreedPricePerLiter?: number;
  priceCurrency?: 'ARS' | 'USD' | 'EUR';
  priceIvaMode?: 'sin_iva' | 'con_iva';
  notes?: string;
  isActive?: boolean;
}

export const producersApi = {
  list: () => api<ProducerDto[]>('/api/producers'),
  create: (input: UpdateProducerInput & { name: string }) =>
    api<ProducerDto>('/api/producers', { method: 'POST', body: input }),
  update: (id: string, input: UpdateProducerInput) =>
    api<ProducerDto>(`/api/producers/${id}`, { method: 'PATCH', body: input }),
  // Cuentas por pagar a tambos (lo que se le debe + pagos).
  accounts: () => api<ProducerBalance[]>('/api/producers/accounts'),
  account: (id: string, month?: string) =>
    api<ProducerAccountDetail>(`/api/producers/${id}/account${month ? `?month=${encodeURIComponent(month)}` : ''}`),
  registerPayment: (input: RegisterProducerPaymentInput) =>
    api<ProducerPayment>('/api/producers/payments', { method: 'POST', body: input }),
  // Corregir o borrar un pago mal cargado.
  updatePayment: (id: string, input: UpdateProducerPaymentInput) =>
    api<ProducerPayment>(`/api/producers/payments/${id}`, { method: 'PATCH', body: input }),
  deletePayment: (id: string) => api<{ deleted: true }>(`/api/producers/payments/${id}`, { method: 'DELETE' }),
};

// Proveedores de insumos + cuentas por pagar (módulo separado de los tambos).
export const suppliersApi = {
  list: (includeInactive = false) =>
    api<Supplier[]>(`/api/suppliers${includeInactive ? '?includeInactive=true' : ''}`),
  create: (input: CreateSupplierInput) =>
    api<Supplier>('/api/suppliers', { method: 'POST', body: input }),
  update: (id: string, input: UpdateSupplierInput) =>
    api<Supplier>(`/api/suppliers/${id}`, { method: 'PATCH', body: input }),
  accounts: () => api<SupplierBalance[]>('/api/suppliers/accounts'),
  payables: (supplierId?: string) =>
    api<Payable[]>(`/api/suppliers/payables${supplierId ? `?supplierId=${supplierId}` : ''}`),
  createPayable: (input: CreatePayableInput) =>
    api<Payable>('/api/suppliers/payables', { method: 'POST', body: input }),
  registerPayment: (input: RegisterSupplierPaymentInput) =>
    api<SupplierPayment>('/api/suppliers/payments', { method: 'POST', body: input }),
};

// Configuración editable por el admin: datos de la empresa (remito) + límites de calidad.
export const settingsApi = {
  get: () => api<AppSettings>('/api/settings'),
  updateCompany: (input: UpdateCompanySettingsInput) =>
    api<CompanySettings>('/api/settings/company', { method: 'PATCH', body: input }),
  updateQualityLimits: (input: UpdateQualityLimitsInput) =>
    api<QualityLimits>('/api/settings/quality-limits', { method: 'PATCH', body: input }),
};

// Cotización del día (USD/EUR en pesos). Lectura: cualquiera; alta: admin/gerente.
// Copias de seguridad (solo admin). La descarga usa downloadFile (manda el token).
export const backupsApi = {
  overview: () => api<BackupsOverview>('/api/backups'),
  updateConfig: (input: UpdateBackupConfigInput) =>
    api<BackupConfig>('/api/backups/config', { method: 'PATCH', body: input }),
  runNow: () => api<BackupRun>('/api/backups/run', { method: 'POST' }),
  download: (run: BackupRun) =>
    downloadFile(`/api/backups/${run.id}/download`, run.fileName ?? 'copia.dump'),
};

export const exchangeRatesApi = {
  list: () => api<ExchangeRate[]>('/api/exchange-rates'),
  latest: () => api<ExchangeRate | null>('/api/exchange-rates/latest'),
  upsert: (input: UpsertExchangeRateInput) =>
    api<ExchangeRate>('/api/exchange-rates', { method: 'PATCH', body: input }),
};

export const recipesApi = {
  list: () => api<Recipe[]>('/api/recipes'),
  get: (id: string) => api<Recipe>(`/api/recipes/${id}`),
  create: (input: CreateRecipeInput) => api<Recipe>('/api/recipes', { method: 'POST', body: input }),
  update: (id: string, input: UpdateRecipeInput) => api<Recipe>(`/api/recipes/${id}`, { method: 'PATCH', body: input }),
  createVersion: (id: string, input: CreateRecipeVersionInput) =>
    api<RecipeVersion>(`/api/recipes/${id}/versions`, { method: 'POST', body: input }),
  simulate: (input: SimulateRecipeInput) =>
    api<RecipeSimulationResult>('/api/recipes/simulate', { method: 'POST', body: input }),
};

export const productionApi = {
  list: () => api<ProductionOrder[]>('/api/production-orders'),
  get: (id: string) => api<ProductionOrder>(`/api/production-orders/${id}`),
  // Masas del día indicado (YYYY-MM-DD) y del anterior: de cuál suero salió la ricota.
  wheySources: (fecha: string) =>
    api<{ id: string; code: string; recipeName: string; startedAt: string; status: string }[]>(
      `/api/production-orders/whey-sources?fecha=${encodeURIComponent(fecha)}`,
    ),
  open: (input: { recipeId: string; operatorId: string; startedAt: string; milkInputs: { batchId: string; liters: number }[]; wheyFromOrderId?: string | null; notes?: string; confirmDuplicate?: boolean }) =>
    api<ProductionOrder>('/api/production-orders/open', { method: 'POST', body: input }),
  // Editar. Para una orden ABIERTA alcanza con los campos de apertura. Para una CERRADA hay que
  // mandar además la producción real (actualOutputs/warehouseId/expectedYieldKgPerLiter): el
  // backend revierte el efecto anterior y la vuelve a cerrar recalculando el costo.
  update: (
    id: string,
    input: {
      recipeId: string;
      operatorId: string;
      startedAt: string;
      milkInputs: { batchId: string; liters: number }[];
      wheyFromOrderId?: string | null;
      notes?: string;
      actualOutputs?: { productId: string; quantity: number; bultos?: number; isPrincipal: boolean; isFormat?: boolean }[];
      warehouseId?: string;
      expectedYieldKgPerLiter?: number;
    },
  ) => api<ProductionOrder>(`/api/production-orders/${id}`, { method: 'PATCH', body: input }),
  // Guardar lo que ya salió (los subproductos del día) sin cerrar la orden: la crema se saca
  // hoy y la masa se pesa mañana. La orden queda "en curso" y al cerrar ya viene cargada.
  // Recalcular con la receta corregida: vista previa (no guarda) y aplicar (solo cambia el costo).
  recalcPreview: (id: string) => api<ProductionRecalcPreview>(`/api/production-orders/${id}/recalculate`),
  recalcApply: (id: string) => api<ProductionOrder>(`/api/production-orders/${id}/recalculate`, { method: 'POST' }),
  saveProgress: (id: string, input: { outputs: { productId: string; quantity: number; bultos?: number }[]; notes?: string }) =>
    api<ProductionOrder>(`/api/production-orders/${id}/progress`, { method: 'POST', body: input }),
  close: (id: string, input: CloseProductionInput) =>
    api<ProductionOrder>(`/api/production-orders/${id}/close`, { method: 'POST', body: input }),
  remove: (id: string) =>
    api<{ deleted: true; code: string }>(`/api/production-orders/${id}`, { method: 'DELETE' }),
};

export interface ConsumableBatch {
  id: string;
  code: string;
  productId: string;
  productName: string;
  category: string;
  remainingQuantity: number;
  unit: string;
  unitCost: number | null;
  expirationDate?: string;
  // A qué costo entra como origen de una orden (misma regla que el cierre).
  entryCost: { unitCost: number; source: 'lote' | 'precio_masa' | 'ficha' | 'ultimo_lote' | 'sin_costo'; fromLotCode?: string };
}

export const inventoryApi = {
  stock: () => api<StockSummary[]>('/api/inventory/stock'),
  movements: () => api<InventoryMovement[]>('/api/inventory/movements'),
  traceback: (batchId: string) => api(`/api/inventory/traceback/${batchId}`),
  // Trazabilidad bidireccional navegable (CLAUDE.md §4.4).
  traceForward: (batchId: string) => api<TraceForward>(`/api/inventory/trace-forward/${batchId}`),
  traceBackward: (batchId: string) => api<TraceBackward>(`/api/inventory/trace-backward/${batchId}`),
  // Sugerencia FEFO (solo lectura) para preview en despacho.
  fefoSuggestion: (productId: string, quantity: number) =>
    api<FefoSuggestion>(
      `/api/inventory/fefo-suggestion?productId=${encodeURIComponent(productId)}&quantity=${encodeURIComponent(quantity)}`,
    ),
  consumableBatches: (category?: string) =>
    api<ConsumableBatch[]>(`/api/inventory/batches${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  // Ingreso directo de stock (insumos/envases).
  addStockEntry: (input: StockEntryInput) =>
    api<InventoryMovement>('/api/inventory/stock-entry', { method: 'POST', body: input }),
  // Dar de baja stock por descarte/merma/vencimiento.
  discardStock: (input: DiscardStockInput) =>
    api<{ discarded: number }>('/api/inventory/discard', { method: 'POST', body: input }),
  // Ajuste por conteo físico.
  countAdjust: (input: CountAdjustInput) =>
    api<{ adjusted: number }>('/api/inventory/count-adjust', { method: 'POST', body: input }),
  // Todos los lotes de un producto (incluidos agotados), para verlos y corregirlos.
  batchesOfProduct: (productId: string) =>
    api<ProductBatch[]>(`/api/inventory/batches-of/${productId}`),
  // Corregir un lote cargado mal: kg (ajuste con rastro), bultos, costo, vencimiento, cámara.
  updateBatch: (batchId: string, input: UpdateBatchInput) =>
    api<ProductBatch>(`/api/inventory/batches/${batchId}`, { method: 'PATCH', body: input }),
  // Eliminar un ingreso de stock intacto (papelera). Borra el lote + su movimiento, sin dejar baja.
  deleteStockEntry: (batchId: string) =>
    api<{ deleted: true; code: string }>(`/api/inventory/stock-entry/${batchId}`, { method: 'DELETE' }),
  // Cámaras / sectores físicos de almacenamiento (CLAUDE.md §4.4).
  // includeInactive=true para la pantalla de gestión (poder reactivar las desactivadas).
  listWarehouses: (includeInactive = false) =>
    api<Warehouse[]>(`/api/inventory/warehouses${includeInactive ? '?all=true' : ''}`),
  createWarehouse: (input: CreateWarehouseInput) =>
    api<Warehouse>('/api/inventory/warehouses', { method: 'POST', body: input }),
  updateWarehouse: (id: string, input: UpdateWarehouseInput) =>
    api<Warehouse>(`/api/inventory/warehouses/${id}`, { method: 'PATCH', body: input }),
  // Silos de leche: nivel de cada silo + total de planta (CLAUDE.md §9). Solo lectura.
  silos: () => api<SilosOverview>('/api/inventory/silos'),
  // Pasar leche de un silo a otro (sale primero la más vieja).
  transferSilo: (input: SiloTransferInput) =>
    api<SiloTransferResult>('/api/inventory/silos/transfer', { method: 'POST', body: input }),
  // Lotes de leche cruda disponibles, opcionalmente de un silo (origen de elaboración).
  milkBatches: (warehouseId?: string) =>
    api<MilkBatchDto[]>(`/api/inventory/milk-batches${warehouseId ? `?warehouseId=${warehouseId}` : ''}`),
};

// "Mi cuenta": el usuario edita sus propios datos y cambia su contraseña.
export const authApi = {
  updateMe: (input: UpdateMeInput) => api<User>('/api/auth/me', { method: 'PATCH', body: input }),
  changePassword: (input: ChangePasswordInput) =>
    api<void>('/api/auth/me/password', { method: 'PATCH', body: input }),
};

// Reportes básicos (CLAUDE.md §4.9 / Fase 2). Solo lectura, roles admin/gerente.
// from/to como fecha ISO (YYYY-MM-DD).
function reportQs(params: Record<string, string>) {
  const usp = new URLSearchParams(params);
  return usp.toString();
}

function reportSales(from: string, to: string, by: 'client'): Promise<SalesByClientRow[]>;
function reportSales(from: string, to: string, by: 'product'): Promise<SalesByProductRow[]>;
function reportSales(from: string, to: string, by: 'client' | 'product') {
  return api<SalesByClientRow[] | SalesByProductRow[]>(`/api/reports/sales?${reportQs({ from, to, by })}`);
}

export const reportsApi = {
  production: (from: string, to: string, granularity: ReportGranularity) =>
    api<ProductionReportRow[]>(`/api/reports/production?${reportQs({ from, to, granularity })}`),
  sales: reportSales,
  // Ventas totales por período (día / semana / mes).
  salesByPeriod: (from: string, to: string, granularity: ReportGranularity) =>
    api<SalesByPeriodRow[]>(`/api/reports/sales-by-period?${reportQs({ from, to, granularity })}`),
  yield: (from: string, to: string) => api<YieldReportRow[]>(`/api/reports/yield?${reportQs({ from, to })}`),
  // Costo por kg de cada producto (promedio de los lotes cerrados del rango).
  costPerKg: (from: string, to: string) => api<CostPerKgRow[]>(`/api/reports/cost-per-kg?${reportQs({ from, to })}`),
  // Rentabilidad por cliente (ingresos − costo de lo despachado).
  profitability: (from: string, to: string) =>
    api<ProfitabilityRow[]>(`/api/reports/profitability?${reportQs({ from, to })}`),
  // Exportar ventas por cliente del rango (Excel).
  exportSalesXlsx: (from: string, to: string) =>
    downloadFile(`/api/reports/export/sales.xlsx?${reportQs({ from, to })}`, 'ventas-por-cliente.xlsx'),
  // Exportar todos los movimientos de un día (ingresos de leche, producción, ventas y caja).
  exportDailyMovementsXlsx: (date: string) =>
    downloadFile(`/api/reports/export/daily-movements.xlsx?date=${encodeURIComponent(date)}`, `movimientos-${date}.xlsx`),
};

// Fase comercial — Flujo de caja simple (ingresos = cobros, egresos = gastos).
// Roles admin/gerente. from/to como fecha ISO (YYYY-MM-DD).
export const financeApi = {
  cashMovements: (from: string, to: string, accountId?: string) =>
    api<CashMovement[]>(`/api/finance/cash-movements?${reportQs({ from, to })}${accountId ? `&accountId=${accountId}` : ''}`),
  createCashMovement: (input: CreateCashMovementInput) =>
    api<CashMovement>('/api/finance/cash-movements', { method: 'POST', body: input }),
  unreconciledMovements: (accountId: string) =>
    api<CashMovement[]>(`/api/finance/cash-movements/unreconciled?accountId=${accountId}`),
  reconcileMovement: (id: string, reconciled: boolean) =>
    api<CashMovement>(`/api/finance/cash-movements/${id}/reconcile`, { method: 'PATCH', body: { reconciled } }),
  cashFlow: (from: string, to: string, granularity: ReportGranularity) =>
    api<CashFlowReport>(`/api/finance/cash-flow?${reportQs({ from, to, granularity })}`),
  exportCashFlowXlsx: (from: string, to: string, granularity: ReportGranularity) =>
    downloadFile(`/api/finance/export/cash-flow.xlsx?${reportQs({ from, to, granularity })}`, 'flujo-de-caja.xlsx'),
  accounts: () => api<Account[]>('/api/finance/accounts'),
  createAccount: (input: CreateAccountInput) =>
    api<Account>('/api/finance/accounts', { method: 'POST', body: input }),
  updateAccount: (id: string, input: UpdateAccountInput) =>
    api<Account>(`/api/finance/accounts/${id}`, { method: 'PATCH', body: input }),
  categories: () => api<ExpenseCategory[]>('/api/finance/categories'),
  createCategory: (input: CreateExpenseCategoryInput) =>
    api<ExpenseCategory>('/api/finance/categories', { method: 'POST', body: input }),
  cheques: () => api<Cheque[]>('/api/finance/cheques'),
  createCheque: (input: CreateChequeInput) =>
    api<Cheque>('/api/finance/cheques', { method: 'POST', body: input }),
  updateChequeStatus: (id: string, input: UpdateChequeStatusInput) =>
    api<Cheque>(`/api/finance/cheques/${id}/status`, { method: 'PATCH', body: input }),
};

// Fase comercial — Home: resumen de KPIs + calendario mensual de eventos.
export const homeApi = {
  summary: () => api<HomeSummary>('/api/home/summary'),
  calendar: (month: string) => api<HomeCalendar>(`/api/home/calendar?month=${encodeURIComponent(month)}`),
};

// Fase comercial — Despacho directo (baja stock + cargo en cuenta), listas de
// precio por tipo de cliente, cuenta corriente, cobros y devoluciones.
export const salesApi = {
  listOrders: () => api<SalesOrder[]>('/api/sales/orders'),
  getOrder: (id: string) => api<SalesOrder>(`/api/sales/orders/${id}`),
  createOrder: (input: CreateSalesOrderInput) =>
    api<SalesOrder>('/api/sales/orders', { method: 'POST', body: input }),
  removeOrder: (id: string) =>
    api<{ deleted: true; code: string }>(`/api/sales/orders/${id}`, { method: 'DELETE' }),
  // Corregir la fecha de una venta ya cargada (mueve también su cargo/cobro en cuenta).
  updateOrderDate: (id: string, input: UpdateSalesOrderDateInput) =>
    api<SalesOrder>(`/api/sales/orders/${id}/date`, { method: 'PATCH', body: input }),
  // Cargar o corregir el transporte de una venta ya hecha (sale en el remito).
  updateOrderTransport: (id: string, input: UpdateSalesOrderTransportInput) =>
    api<SalesOrder>(`/api/sales/orders/${id}/transport`, { method: 'PATCH', body: input }),
  // Corregir los precios de una venta ya cargada (crema por % de grasa del análisis).
  updateOrderPrices: (id: string, input: UpdateSalesOrderPricesInput) =>
    api<SalesOrder>(`/api/sales/orders/${id}/prices`, { method: 'PATCH', body: input }),
  // Listas de precio por tipo de cliente (editable a mano).
  priceList: (clientType: ClientType) =>
    api<PriceListItem[]>(`/api/sales/price-list?clientType=${encodeURIComponent(clientType)}`),
  upsertPriceList: (input: UpsertPriceListInput) =>
    api<PriceListItem[]>('/api/sales/price-list', { method: 'PUT', body: input }),
  // Cuenta corriente.
  accounts: () => api<AccountBalance[]>('/api/sales/accounts'),
  accountDetail: (clientId: string) => api<AccountDetail>(`/api/sales/accounts/${clientId}`),
  registerPayment: (input: RegisterPaymentInput) =>
    api<AccountMovement>('/api/sales/payments', { method: 'POST', body: input }),
  // Devolución de un despacho → repone stock + nota de crédito en cuenta.
  createReturn: (orderId: string, input: CreateReturnInput) =>
    api<CreditNote>(`/api/sales/orders/${orderId}/returns`, { method: 'POST', body: input }),
  exportAccountsXlsx: () => downloadFile('/api/sales/export/accounts.xlsx', 'cuentas-corrientes.xlsx'),
  exportPriceListXlsx: () => downloadFile('/api/sales/export/price-list.xlsx', 'listas-de-precios.xlsx'),
};

export const milkPricesApi = {
  get: (month: string) => api<MilkMonthPrices>(`/api/milk-receptions/prices/${month}`),
  save: (month: string, input: SaveMilkMonthPricesInput) =>
    api<SaveMilkMonthPricesResult>(`/api/milk-receptions/prices/${month}`, { method: 'PUT', body: input }),
  // Precio de UN viaje de un tambo, escrito a mano (null = volver al precio del mes).
  setTripPrice: (receptionId: string, producerId: string, pricePerLiter: number | null) =>
    api<SetTripPriceResult>(`/api/milk-receptions/${receptionId}/lines/${producerId}/price`, {
      method: 'PATCH',
      body: { pricePerLiter },
    }),
};

export const fixedCostsApi = {
  overview: () => api<FixedCostsOverview>('/api/fixed-costs'),
  save: (month: string, input: SaveFixedCostMonthInput) =>
    api<FixedCostsOverview>(`/api/fixed-costs/${month}`, { method: 'PUT', body: input }),
  createType: (input: FixedCostTypeInput) =>
    api<FixedCostType>('/api/fixed-costs/types', { method: 'POST', body: input }),
  updateType: (id: string, input: FixedCostTypeInput) =>
    api<FixedCostType>(`/api/fixed-costs/types/${id}`, { method: 'PUT', body: input }),
  removeType: (id: string) => api<{ deleted: true }>(`/api/fixed-costs/types/${id}`, { method: 'DELETE' }),
  setLitrosNormales: (litros: number | null) =>
    api<FixedCostsOverview>('/api/fixed-costs/litros-normales', { method: 'PUT', body: { litros } }),
  setInflacion: (porcentaje: number) =>
    api<FixedCostsOverview>('/api/fixed-costs/inflacion', { method: 'PUT', body: { porcentaje } }),
  setListo: (month: string, listo: boolean) =>
    api<FixedCostsOverview>(`/api/fixed-costs/${month}/listo`, { method: 'PUT', body: { listo } }),
};
