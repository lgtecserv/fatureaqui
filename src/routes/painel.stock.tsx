import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  Edit2,
  History,
  Loader2,
  MapPin,
  Package,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Warehouse,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Topbar } from "@/components/topbar";
import { useProPlan } from "@/hooks/use-pro-plan";
import { formatMzn } from "@/lib/plans";
import { MT } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/painel/stock")({
  component: StockWarehousesPage,
});

type StockTab = "inventory" | "warehouses" | "transfers" | "movements";
type StockStatusFilter = "all" | "low" | "out";

interface WarehouseRow {
  id: string;
  company_id: string;
  name: string;
  location: string | null;
  code?: string | null;
  manager_name?: string | null;
  phone?: string | null;
  type?: string | null;
  notes?: string | null;
  is_default: boolean;
  is_active: boolean;
}

interface ProductVariantRow {
  id: string;
  product_id: string;
  sku: string | null;
  price: number;
  cost_price: number | null;
  min_stock_level: number | null;
  products: {
    id: string;
    name: string;
    type: string;
    unit_of_measure: string | null;
    is_active: boolean;
  };
}

interface StockInventoryRow {
  id: string;
  warehouse_id: string;
  variant_id: string;
  quantity: number;
  last_updated_at: string;
}

interface StockMovementRow {
  id: string;
  variant_id: string;
  from_warehouse_id: string | null;
  to_warehouse_id: string | null;
  type: "IN" | "OUT" | "TRANSFER" | "ADJUSTMENT";
  quantity: number;
  reference_doc_type: string | null;
  reference_doc_id: string | null;
  notes: string | null;
  created_at: string;
}

function StockWarehousesPage() {
  const queryClient = useQueryClient();
  const {
    company,
    hasEnterpriseAccess,
    enterprisePrice,
    isLoading: isLoadingPlan,
  } = useProPlan();

  const [activeTab, setActiveTab] = useState<StockTab>("inventory");
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>("all");

  // Warehouse Modal State
  const [isWarehouseModalOpen, setIsWarehouseModalOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseRow | null>(null);
  const [whForm, setWhForm] = useState({
    name: "",
    code: "",
    location: "",
    type: "principal",
    manager_name: "",
    phone: "",
    notes: "",
    is_default: false,
  });

  // Movement Modal State (IN / OUT / ADJUSTMENT)
  const [movementModal, setMovementModal] = useState<{
    open: boolean;
    type: "IN" | "OUT" | "ADJUSTMENT";
    variantId: string;
    warehouseId: string;
    quantity: string;
    notes: string;
  }>({
    open: false,
    type: "IN",
    variantId: "",
    warehouseId: "",
    quantity: "",
    notes: "",
  });

  // Transfer Form State
  const [transferForm, setTransferForm] = useState({
    fromWarehouseId: "",
    toWarehouseId: "",
    variantId: "",
    quantity: "",
    notes: "",
  });

  // Queries
  const { data: warehouses = [], isLoading: loadingWarehouses } = useQuery({
    queryKey: ["warehouses", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("warehouses")
        .select("*")
        .eq("company_id", company.id)
        .order("is_default", { ascending: false })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data || []) as WarehouseRow[];
    },
    enabled: !!company?.id && hasEnterpriseAccess,
  });

  // Strictly fetch ONLY Products (`type = 'produto'`) — Services never have stock!
  const { data: productVariants = [], isLoading: loadingProducts } = useQuery({
    queryKey: ["stock_product_variants", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("product_variants")
        .select(`
          id,
          product_id,
          sku,
          price,
          cost_price,
          min_stock_level,
          products!inner (
            id,
            name,
            type,
            unit_of_measure,
            is_active
          )
        `)
        .eq("products.company_id", company.id)
        .eq("products.type", "produto")
        .order("id", { ascending: true });
      if (error) throw error;
      return ((data || []) as unknown as ProductVariantRow[]).map((row) => ({
        ...row,
        products: Array.isArray(row.products) ? row.products[0] : row.products,
      }));
    },
    enabled: !!company?.id && hasEnterpriseAccess,
  });

  const { data: inventory = [], isLoading: loadingInventory } = useQuery({
    queryKey: ["stock_inventory", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("stock_inventory")
        .select("id, warehouse_id, variant_id, quantity, last_updated_at")
        .eq("company_id", company.id);
      if (error) throw error;
      return (data || []) as StockInventoryRow[];
    },
    enabled: !!company?.id && hasEnterpriseAccess,
  });

  const { data: movements = [], isLoading: loadingMovements } = useQuery({
    queryKey: ["stock_movements", company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false })
        .limit(150);
      if (error) throw error;
      return (data || []) as StockMovementRow[];
    },
    enabled: !!company?.id && hasEnterpriseAccess,
  });

  const defaultWarehouse = useMemo(
    () => warehouses.find((w) => w.is_default && w.is_active) || warehouses.find((w) => w.is_active) || null,
    [warehouses],
  );

  // Maps for O(1) lookups
  const warehouseMap = useMemo(() => {
    const m = new Map<string, WarehouseRow>();
    for (const w of warehouses) m.set(w.id, w);
    return m;
  }, [warehouses]);

  const variantMap = useMemo(() => {
    const m = new Map<string, ProductVariantRow>();
    for (const v of productVariants) m.set(v.id, v);
    return m;
  }, [productVariants]);

  // Compute stock per variant (all warehouses or selected warehouse)
  const enrichedProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return productVariants
      .map((v) => {
        const rows = inventory.filter(
          (inv) =>
            inv.variant_id === v.id &&
            (selectedWarehouseId === "all" || inv.warehouse_id === selectedWarehouseId),
        );
        const qty = rows.reduce((acc, r) => acc + (Number(r.quantity) || 0), 0);
        const minLevel = Number(v.min_stock_level) || 0;
        const salePrice = Number(v.price) || 0;
        const costPrice = Number(v.cost_price) || 0;
        const isOut = qty <= 0;
        const isLow = !isOut && minLevel > 0 && qty <= minLevel;
        const byWarehouse = warehouses
          .filter((w) => w.is_active)
          .map((w) => ({
            warehouseId: w.id,
            warehouseName: w.name,
            qty: inventory
              .filter((inv) => inv.variant_id === v.id && inv.warehouse_id === w.id)
              .reduce((acc, r) => acc + (Number(r.quantity) || 0), 0),
          }))
          .filter((entry) => entry.qty !== 0);

        return {
          variant: v,
          qty,
          minLevel,
          salePrice,
          costPrice,
          stockSaleValue: Math.max(0, qty) * salePrice,
          stockCostValue: Math.max(0, qty) * costPrice,
          isOut,
          isLow,
          byWarehouse,
        };
      })
      .filter((row) => {
        if (statusFilter === "out" && !row.isOut) return false;
        if (statusFilter === "low" && !row.isLow && !row.isOut) return false;
        if (q) {
          const hay = `${row.variant.products?.name || ""} ${row.variant.sku || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [inventory, productVariants, searchQuery, selectedWarehouseId, statusFilter, warehouses]);

  const kpis = useMemo(() => {
    let totalUnits = 0;
    let totalSaleValue = 0;
    let totalCostValue = 0;
    let lowOrOutCount = 0;

    for (const v of productVariants) {
      const qty = inventory
        .filter((inv) => inv.variant_id === v.id)
        .reduce((acc, r) => acc + (Number(r.quantity) || 0), 0);
      const minLevel = Number(v.min_stock_level) || 0;
      totalUnits += Math.max(0, qty);
      totalSaleValue += Math.max(0, qty) * (Number(v.price) || 0);
      totalCostValue += Math.max(0, qty) * (Number(v.cost_price) || 0);
      if (qty <= 0 || (minLevel > 0 && qty <= minLevel)) {
        lowOrOutCount += 1;
      }
    }

    return {
      totalProducts: productVariants.length,
      totalUnits,
      totalSaleValue,
      totalCostValue,
      lowOrOutCount,
      activeWarehouses: warehouses.filter((w) => w.is_active).length,
    };
  }, [inventory, productVariants, warehouses]);

  // Mutations
  const toggleBlockWithoutStockMutation = useMutation({
    mutationFn: async (nextVal: boolean) => {
      if (!company?.id) return;
      const { error } = await supabase
        .from("companies")
        .update({ block_sale_without_stock: nextVal })
        .eq("id", company.id);
      if (error) throw error;
    },
    onSuccess: (_d, nextVal) => {
      queryClient.invalidateQueries({ queryKey: ["company"] });
      toast.success(
        nextVal
          ? "Bloqueio ativado: faturas com stock insuficiente serão impedidas."
          : "Modo flexível: o sistema avisará mas permitirá faturar com confirmação.",
      );
    },
    onError: () =>
      toast.error("Execute a migração 0050 no Supabase para guardar esta preferência."),
  });

  const saveWarehouseMutation = useMutation({
    mutationFn: async () => {
      if (!company?.id) throw new Error("Empresa não carregada.");
      if (!whForm.name.trim()) throw new Error("Indique o nome do armazém.");

      if (whForm.is_default) {
        await supabase
          .from("warehouses")
          .update({ is_default: false })
          .eq("company_id", company.id);
      }

      const fullPayload = {
        company_id: company.id,
        name: whForm.name.trim(),
        location: whForm.location.trim() || null,
        code: whForm.code.trim() || null,
        type: whForm.type || "principal",
        manager_name: whForm.manager_name.trim() || null,
        phone: whForm.phone.trim() || null,
        notes: whForm.notes.trim() || null,
        is_default: whForm.is_default || warehouses.length === 0,
        is_active: true,
      };
      const basePayload = {
        company_id: company.id,
        name: fullPayload.name,
        location: fullPayload.location,
        is_default: fullPayload.is_default,
        is_active: true,
      };

      const run = async (payload: Record<string, unknown>) =>
        editingWarehouse
          ? supabase.from("warehouses").update(payload).eq("id", editingWarehouse.id)
          : supabase.from("warehouses").insert([payload]);

      let { error } = await run(fullPayload);
      if (error && /code|manager_name|phone|type|notes/i.test(error.message || "")) {
        const retry = await run(basePayload);
        error = retry.error;
      }
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      toast.success(editingWarehouse ? "Armazém atualizado!" : "Armazém criado com sucesso!");
      setIsWarehouseModalOpen(false);
      setEditingWarehouse(null);
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : "Erro ao gravar armazém."),
  });

  const adjustStockMutation = useMutation({
    mutationFn: async () => {
      if (!company?.id) throw new Error("Empresa não carregada.");
      if (!movementModal.warehouseId) throw new Error("Selecione um armazém.");
      if (!movementModal.variantId) throw new Error("Selecione um produto.");
      const qty = parseFloat(movementModal.quantity);
      if (!Number.isFinite(qty) || (movementModal.type !== "ADJUSTMENT" && qty <= 0) || qty < 0) {
        throw new Error("Indique uma quantidade válida.");
      }

      const { error } = await supabase.rpc("adjust_warehouse_stock", {
        p_company_id: company.id,
        p_warehouse_id: movementModal.warehouseId,
        p_variant_id: movementModal.variantId,
        p_movement_type: movementModal.type,
        p_quantity: qty,
        p_notes: movementModal.notes.trim() || null,
      });

      if (error) {
        // Fallback if migration 0050 RPC hasn't been executed yet
        if (/adjust_warehouse_stock/i.test(error.message || "")) {
          const existing = inventory.find(
            (i) => i.warehouse_id === movementModal.warehouseId && i.variant_id === movementModal.variantId,
          );
          const currentQty = Number(existing?.quantity) || 0;
          const nextQty =
            movementModal.type === "IN"
              ? currentQty + qty
              : movementModal.type === "OUT"
                ? currentQty - qty
                : qty;

          if (existing) {
            const { error: uErr } = await supabase
              .from("stock_inventory")
              .update({ quantity: nextQty, last_updated_at: new Date().toISOString() })
              .eq("id", existing.id);
            if (uErr) throw uErr;
          } else {
            const { error: iErr } = await supabase.from("stock_inventory").insert([
              {
                company_id: company.id,
                warehouse_id: movementModal.warehouseId,
                variant_id: movementModal.variantId,
                quantity: nextQty,
              },
            ]);
            if (iErr) throw iErr;
          }

          await supabase.from("stock_movements").insert([
            {
              company_id: company.id,
              variant_id: movementModal.variantId,
              from_warehouse_id: movementModal.type === "OUT" ? movementModal.warehouseId : null,
              to_warehouse_id: movementModal.type !== "OUT" ? movementModal.warehouseId : null,
              type: movementModal.type,
              quantity: qty,
              reference_doc_type: "manual",
              notes: movementModal.notes.trim() || null,
            },
          ]);
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["stock_movements"] });
      toast.success("Movimento de stock registado com sucesso!");
      setMovementModal((prev) => ({ ...prev, open: false, quantity: "", notes: "" }));
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar stock."),
  });

  const transferStockMutation = useMutation({
    mutationFn: async () => {
      if (!company?.id) throw new Error("Empresa não carregada.");
      if (!transferForm.fromWarehouseId || !transferForm.toWarehouseId || !transferForm.variantId) {
        throw new Error("Preencha origem, destino e produto.");
      }
      if (transferForm.fromWarehouseId === transferForm.toWarehouseId) {
        throw new Error("O armazém de origem e destino devem ser diferentes.");
      }
      const qty = parseFloat(transferForm.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error("A quantidade deve ser superior a zero.");
      }

      const { error } = await supabase.rpc("transfer_warehouse_stock", {
        p_company_id: company.id,
        p_from_warehouse_id: transferForm.fromWarehouseId,
        p_to_warehouse_id: transferForm.toWarehouseId,
        p_variant_id: transferForm.variantId,
        p_quantity: qty,
        p_notes: transferForm.notes.trim() || null,
      });

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["stock_movements"] });
      toast.success("Transferência entre armazéns concluída!");
      setTransferForm((p) => ({ ...p, quantity: "", notes: "" }));
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : "Erro na transferência de stock."),
  });

  const openNewWarehouseModal = () => {
    setEditingWarehouse(null);
    setWhForm({
      name: "",
      code: `ARM-${String(warehouses.length + 1).padStart(2, "0")}`,
      location: "",
      type: warehouses.length === 0 ? "principal" : "filial",
      manager_name: "",
      phone: "",
      notes: "",
      is_default: warehouses.length === 0,
    });
    setIsWarehouseModalOpen(true);
  };

  const openEditWarehouseModal = (w: WarehouseRow) => {
    setEditingWarehouse(w);
    setWhForm({
      name: w.name,
      code: w.code || "",
      location: w.location || "",
      type: w.type || "principal",
      manager_name: w.manager_name || "",
      phone: w.phone || "",
      notes: w.notes || "",
      is_default: w.is_default,
    });
    setIsWarehouseModalOpen(true);
  };

  const openMovementModal = (type: "IN" | "OUT" | "ADJUSTMENT", variantId = "") => {
    const whId =
      selectedWarehouseId !== "all"
        ? selectedWarehouseId
        : defaultWarehouse?.id || warehouses[0]?.id || "";
    setMovementModal({
      open: true,
      type,
      variantId: variantId || productVariants[0]?.id || "",
      warehouseId: whId,
      quantity: "",
      notes: "",
    });
  };

  if (isLoadingPlan) {
    return (
      <div className="min-h-screen bg-background">
        <Topbar title="Stock & Armazéns" subtitle="A carregar gestão de inventário..." />
        <div className="flex items-center justify-center py-28">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  // Enterprise Plan Gate (5.000 MT/mês)
  if (!hasEnterpriseAccess) {
    return (
      <div className="min-h-screen bg-background pb-16">
        <Topbar
          title="Stock & Armazéns (Multi-Armazém)"
          subtitle="Módulo exclusivo do Plano Enterprise"
        />
        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
          <div className="rounded-3xl border-2 border-indigo-400/50 bg-card p-8 sm:p-10 shadow-soft text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              <Warehouse className="h-8 w-8" />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 mb-4">
              <Building2 className="h-3.5 w-3.5" />
              Exclusivo Plano Enterprise · {formatMzn(enterprisePrice)}/mês
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-foreground">
              Gestão Profissional de Stock & Múltiplos Armazéns
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-muted-foreground leading-relaxed">
              Controle entradas, saídas, ajustes, transferências entre vários armazéns, alertas de stock mínimo e{" "}
              <strong>abate automático de produtos ao faturar</strong> (com reposição automática ao anular faturas) — incluído no{" "}
              <strong>Plano Enterprise ({formatMzn(enterprisePrice)}/mês)</strong>.
            </p>

            <div className="mt-8 grid gap-4 text-left sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <Warehouse className="h-5 w-5 text-indigo-600 mb-2" />
                <h3 className="text-sm font-bold text-foreground">Multi-Armazém Real</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Gira lojas, depósitos e armazéns separados com transferências atómicas em segundos.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <TrendingUp className="h-5 w-5 text-indigo-600 mb-2" />
                <h3 className="text-sm font-bold text-foreground">Sincronizado com Faturas</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ao emitir Fatura ou VD de um produto, o stock abate automaticamente (serviços nunca são afetados).
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <History className="h-5 w-5 text-indigo-600 mb-2" />
                <h3 className="text-sm font-bold text-foreground">Kardex & Alertas</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Histórico auditável de cada unidade, valorização do inventário e alertas de rutura.
                </p>
              </div>
            </div>

            <div className="mt-8 flex justify-center">
              <Link
                to="/painel/assinatura"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-indigo-600 px-8 text-sm font-bold text-white shadow-soft hover:bg-indigo-700 transition"
              >
                <Building2 className="h-4 w-4" />
                Ativar Plano Enterprise ({formatMzn(enterprisePrice)}/mês)
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const blockWithoutStock = Boolean((company as { block_sale_without_stock?: boolean } | null)?.block_sale_without_stock);

  const sourceTransferQty =
    transferForm.fromWarehouseId && transferForm.variantId
      ? inventory
          .filter(
            (i) =>
              i.warehouse_id === transferForm.fromWarehouseId &&
              i.variant_id === transferForm.variantId,
          )
          .reduce((acc, r) => acc + (Number(r.quantity) || 0), 0)
      : 0;

  return (
    <div className="min-h-screen bg-background pb-24">
      <Topbar
        title="Stock & Armazéns"
        subtitle="Controlo profissional multi-armazém de produtos · Sincronizado com Faturação"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNewWarehouseModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-muted transition"
            >
              <Warehouse className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Novo Armazém</span>
            </button>
            <button
              type="button"
              onClick={() => openMovementModal("IN")}
              disabled={warehouses.length === 0 || productVariants.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-50 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Entrada de Stock</span>
            </button>
          </div>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <span>Unidades em Stock</span>
              <Package className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-black tabular text-foreground">
              {kpis.totalUnits.toLocaleString("pt-MZ")}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {kpis.totalProducts} {kpis.totalProducts === 1 ? "produto físico" : "produtos físicos"} (serviços excluídos)
            </p>
          </div>

          <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-4 shadow-soft">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-primary">
              <span>Valor do Inventário</span>
              <TrendingUp className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-black tabular text-foreground">
              {MT(kpis.totalSaleValue)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Custo estimado: {MT(kpis.totalCostValue)}
            </p>
          </div>

          <div
            className={cn(
              "rounded-2xl border p-4 shadow-soft",
              kpis.lowOrOutCount > 0 ? "border-amber-400/50 bg-amber-50/40" : "border-border bg-card",
            )}
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <span>Alertas de Stock</span>
              <AlertTriangle
                className={cn("h-4 w-4", kpis.lowOrOutCount > 0 ? "text-amber-600" : "text-muted-foreground")}
              />
            </div>
            <div className="mt-2 text-2xl font-black tabular text-foreground">
              {kpis.lowOrOutCount}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Produtos esgotados ou abaixo do mínimo
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <span>Armazéns Ativos</span>
              <Warehouse className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-2 text-2xl font-black tabular text-foreground">
              {kpis.activeWarehouses}
            </div>
            <p className="mt-1 text-xs text-muted-foreground truncate">
              Principal: {defaultWarehouse?.name || "Nenhum criado"}
            </p>
          </div>
        </div>

        {/* First-time setup banner if no warehouse exists */}
        {!loadingWarehouses && warehouses.length === 0 && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 p-5">
            <div className="flex items-start gap-3">
              <Warehouse className="h-6 w-6 text-primary shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-extrabold text-foreground">
                  Crie o seu primeiro Armazém para ativar o controlo de stock
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ex.: &ldquo;Armazém Central Maputo&rdquo; ou &ldquo;Loja Principal&rdquo;. Depois poderá criar vários armazéns e transferir mercadoria entre eles.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openNewWarehouseModal}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95"
            >
              <Plus className="h-4 w-4" /> Criar Primeiro Armazém
            </button>
          </div>
        )}

        {/* Tabs + Sale Stock Guard Setting */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-2xl border border-border bg-card p-1 gap-1 shadow-2xs">
            {(
              [
                { id: "inventory", label: "Inventário (Produtos)", icon: Package },
                { id: "warehouses", label: `Armazéns (${warehouses.length})`, icon: Warehouse },
                { id: "transfers", label: "Transferências", icon: ArrowRightLeft },
                { id: "movements", label: "Histórico (Kardex)", icon: History },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition",
                  activeTab === tab.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                <tab.icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground cursor-pointer shadow-2xs">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
            <span>Bloquear venda sem stock</span>
            <input
              type="checkbox"
              checked={blockWithoutStock}
              onChange={(e) => toggleBlockWithoutStockMutation.mutate(e.target.checked)}
              className="h-4 w-4 rounded accent-primary"
            />
          </label>
        </div>

        {/* TAB 1: INVENTORY */}
        {activeTab === "inventory" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar produto por nome ou SKU..."
                  className="h-10 w-full rounded-xl border border-border bg-card pl-10 pr-4 text-sm focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedWarehouseId}
                  onChange={(e) => setSelectedWarehouseId(e.target.value)}
                  className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground"
                >
                  <option value="all">Todos os Armazéns</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.is_default ? "(Principal)" : ""}
                    </option>
                  ))}
                </select>

                <div className="inline-flex rounded-xl border border-border bg-card p-1 gap-1">
                  {(
                    [
                      { id: "all", label: "Todos" },
                      { id: "low", label: "Stock Baixo" },
                      { id: "out", label: "Esgotados" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                        statusFilter === f.id
                          ? "bg-primary/15 text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
              {loadingProducts || loadingInventory ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              ) : enrichedProducts.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  Nenhum produto físico encontrado. Cadastre produtos em{" "}
                  <Link to="/painel/produtos" className="font-bold text-primary underline">
                    Artigos & Serviços
                  </Link>{" "}
                  (com tipo <strong>Produto</strong>).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/40 text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-4 py-3">Produto / SKU</th>
                        <th className="px-4 py-3">Distribuição por Armazém</th>
                        <th className="px-4 py-3 text-right">Stock Atual</th>
                        <th className="px-4 py-3 text-right">Mínimo</th>
                        <th className="px-4 py-3 text-right">Valor em Stock</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {enrichedProducts.map((row) => (
                        <tr key={row.variant.id} className="hover:bg-muted/25 transition">
                          <td className="px-4 py-3.5">
                            <div className="font-bold text-foreground">
                              {row.variant.products?.name}
                            </div>
                            <div className="text-xs text-muted-foreground font-mono">
                              {row.variant.sku || "Sem SKU"} · {MT(row.salePrice)}/{row.variant.products?.unit_of_measure || "un"}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            {row.byWarehouse.length === 0 ? (
                              <span className="text-xs text-muted-foreground">Sem saldo registado</span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {row.byWarehouse.map((bw) => (
                                  <span
                                    key={bw.warehouseId}
                                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium"
                                  >
                                    <span className="text-muted-foreground">{bw.warehouseName}:</span>
                                    <strong className={bw.qty <= 0 ? "text-destructive" : "text-foreground"}>
                                      {bw.qty}
                                    </strong>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular",
                                row.isOut
                                  ? "bg-destructive/15 text-destructive"
                                  : row.isLow
                                    ? "bg-amber-500/15 text-amber-800"
                                    : "bg-emerald-500/15 text-emerald-800",
                              )}
                            >
                              {row.qty} {row.variant.products?.unit_of_measure || "un"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right text-xs font-semibold tabular text-muted-foreground">
                            {row.minLevel > 0 ? row.minLevel : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold tabular text-foreground">
                            {MT(row.stockSaleValue)}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openMovementModal("IN", row.variant.id)}
                                disabled={warehouses.length === 0}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/12 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-600 hover:text-white transition disabled:opacity-40"
                                title="Registar entrada de stock"
                              >
                                <ArrowDownLeft className="h-3 w-3" /> Entrada
                              </button>
                              <button
                                type="button"
                                onClick={() => openMovementModal("OUT", row.variant.id)}
                                disabled={warehouses.length === 0}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600/12 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-600 hover:text-white transition disabled:opacity-40"
                                title="Registar saída manual"
                              >
                                <ArrowUpRight className="h-3 w-3" /> Saída
                              </button>
                              <button
                                type="button"
                                onClick={() => openMovementModal("ADJUSTMENT", row.variant.id)}
                                disabled={warehouses.length === 0}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground transition disabled:opacity-40"
                                title="Ajuste físico de inventário"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: WAREHOUSES */}
        {activeTab === "warehouses" && (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {warehouses.map((w) => {
              const whRows = inventory.filter((i) => i.warehouse_id === w.id);
              const totalQty = whRows.reduce((acc, r) => acc + Math.max(0, Number(r.quantity) || 0), 0);
              const totalVal = whRows.reduce((acc, r) => {
                const v = variantMap.get(r.variant_id);
                return acc + Math.max(0, Number(r.quantity) || 0) * (Number(v?.price) || 0);
              }, 0);

              return (
                <div
                  key={w.id}
                  className={cn(
                    "relative rounded-2xl border bg-card p-5 shadow-soft space-y-4",
                    w.is_default ? "border-primary ring-1 ring-primary/20" : "border-border",
                  )}
                >
                  {w.is_default && (
                    <span className="absolute -top-2.5 right-4 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold uppercase text-primary-foreground">
                      Principal
                    </span>
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                        <Warehouse className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-extrabold text-foreground">
                          {w.name}
                        </h3>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {w.location || "Sem endereço"}
                        </p>
                        {w.manager_name && (
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Responsável: <strong>{w.manager_name}</strong>
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditWarehouseModal(w)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title="Editar armazém"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/40 p-3 text-xs">
                    <div>
                      <span className="text-muted-foreground block">Unidades</span>
                      <strong className="text-sm font-black tabular text-foreground">
                        {totalQty.toLocaleString("pt-MZ")}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Valor Estimado</span>
                      <strong className="text-sm font-black tabular text-primary">
                        {MT(totalVal)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWarehouseId(w.id);
                        setActiveTab("inventory");
                      }}
                      className="text-xs font-bold text-primary hover:underline"
                    >
                      Ver stock deste armazém →
                    </button>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {w.code || w.type || "ARM"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: TRANSFERS */}
        {activeTab === "transfers" && (
          <div className="max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-soft space-y-5">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-foreground">
                  Transferir Produtos entre Armazéns
                </h3>
                <p className="text-xs text-muted-foreground">
                  Movimentação atómica: deduz da origem, credita no destino e regista no Kardex.
                </p>
              </div>
            </div>

            {warehouses.length < 2 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Precisa de pelo menos <strong>2 armazéns ativos</strong> para realizar transferências.{" "}
                <button
                  type="button"
                  onClick={openNewWarehouseModal}
                  className="font-bold text-primary underline"
                >
                  Criar novo armazém
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  transferStockMutation.mutate();
                }}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-muted-foreground">
                      Armazém de Origem *
                    </label>
                    <select
                      required
                      value={transferForm.fromWarehouseId}
                      onChange={(e) =>
                        setTransferForm((p) => ({ ...p, fromWarehouseId: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    >
                      <option value="">Selecionar origem...</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-muted-foreground">
                      Armazém de Destino *
                    </label>
                    <select
                      required
                      value={transferForm.toWarehouseId}
                      onChange={(e) =>
                        setTransferForm((p) => ({ ...p, toWarehouseId: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    >
                      <option value="">Selecionar destino...</option>
                      {warehouses
                        .filter((w) => w.id !== transferForm.fromWarehouseId)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold text-muted-foreground">
                      Produto *
                    </label>
                    <select
                      required
                      value={transferForm.variantId}
                      onChange={(e) =>
                        setTransferForm((p) => ({ ...p, variantId: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    >
                      <option value="">Selecionar produto...</option>
                      {productVariants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.products?.name} ({v.sku || "Sem SKU"})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-muted-foreground">
                      Quantidade * {transferForm.fromWarehouseId && transferForm.variantId ? `(Disp: ${sourceTransferQty})` : ""}
                    </label>
                    <input
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      value={transferForm.quantity}
                      onChange={(e) =>
                        setTransferForm((p) => ({ ...p, quantity: e.target.value }))
                      }
                      placeholder="0"
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-muted-foreground">
                    Observações / Guia Interna (opcional)
                  </label>
                  <input
                    type="text"
                    value={transferForm.notes}
                    onChange={(e) => setTransferForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Ex.: Reposição semanal loja da baixa"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={transferStockMutation.isPending}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-50"
                >
                  {transferStockMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowRightLeft className="h-4 w-4" />
                  )}
                  <span>Confirmar Transferência</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 4: MOVEMENTS (KARDEX) */}
        {activeTab === "movements" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "IN", label: "Entradas" },
                  { id: "OUT", label: "Saídas / Vendas" },
                  { id: "TRANSFER", label: "Transferências" },
                  { id: "ADJUSTMENT", label: "Ajustes" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMovementTypeFilter(f.id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-bold transition",
                    movementTypeFilter === f.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
              {loadingMovements ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              ) : movements.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  Ainda não existem movimentos de stock registados.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/40 text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-4 py-3">Data / Hora</th>
                        <th className="px-4 py-3">Tipo</th>
                        <th className="px-4 py-3">Produto</th>
                        <th className="px-4 py-3">Origem → Destino</th>
                        <th className="px-4 py-3 text-right">Qtd.</th>
                        <th className="px-4 py-3">Referência / Notas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {movements
                        .filter((m) => movementTypeFilter === "all" || m.type === movementTypeFilter)
                        .map((m) => {
                          const v = variantMap.get(m.variant_id);
                          const fromWh = m.from_warehouse_id
                            ? warehouseMap.get(m.from_warehouse_id)?.name || "Armazém"
                            : "—";
                          const toWh = m.to_warehouse_id
                            ? warehouseMap.get(m.to_warehouse_id)?.name || "Armazém"
                            : "—";

                          return (
                            <tr key={m.id} className="hover:bg-muted/25">
                              <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                                {new Date(m.created_at).toLocaleString("pt-PT")}
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={cn(
                                    "inline-flex rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold",
                                    m.type === "IN"
                                      ? "bg-emerald-500/15 text-emerald-800"
                                      : m.type === "OUT"
                                        ? "bg-rose-500/15 text-rose-800"
                                        : m.type === "TRANSFER"
                                          ? "bg-blue-500/15 text-blue-800"
                                          : "bg-amber-500/15 text-amber-800",
                                  )}
                                >
                                  {m.type === "IN"
                                    ? "ENTRADA"
                                    : m.type === "OUT"
                                      ? "SAÍDA"
                                      : m.type === "TRANSFER"
                                        ? "TRANSFERÊNCIA"
                                        : "AJUSTE"}
                                </span>
                              </td>
                              <td className="px-4 py-3 font-semibold text-foreground">
                                {v?.products?.name || "Produto"}
                              </td>
                              <td className="px-4 py-3 text-xs text-muted-foreground">
                                {fromWh} → {toWh}
                              </td>
                              <td className="px-4 py-3 text-right font-extrabold tabular text-foreground">
                                {m.type === "OUT" ? `−${m.quantity}` : m.type === "IN" ? `+${m.quantity}` : m.quantity}
                              </td>
                              <td className="px-4 py-3 text-xs text-muted-foreground">
                                {m.notes || m.reference_doc_type || "—"}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal: Create / Edit Warehouse */}
      {isWarehouseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-extrabold text-foreground">
                {editingWarehouse ? "Editar Armazém" : "Novo Armazém"}
              </h3>
              <button
                type="button"
                onClick={() => setIsWarehouseModalOpen(false)}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-bold text-muted-foreground">
                    Nome do Armazém *
                  </label>
                  <input
                    type="text"
                    value={whForm.name}
                    onChange={(e) => setWhForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: Armazém Central"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-muted-foreground">
                    Código
                  </label>
                  <input
                    type="text"
                    value={whForm.code}
                    onChange={(e) => setWhForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="ARM-01"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-muted-foreground">
                  Localização / Endereço
                </label>
                <input
                  type="text"
                  value={whForm.location}
                  onChange={(e) => setWhForm((p) => ({ ...p, location: e.target.value }))}
                  placeholder="Ex.: Maputo, Av. 24 de Julho"
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-muted-foreground">
                    Responsável
                  </label>
                  <input
                    type="text"
                    value={whForm.manager_name}
                    onChange={(e) => setWhForm((p) => ({ ...p, manager_name: e.target.value }))}
                    placeholder="Nome do fiel"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-muted-foreground">
                    Telefone
                  </label>
                  <input
                    type="text"
                    value={whForm.phone}
                    onChange={(e) => setWhForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+258 84..."
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={whForm.is_default}
                  onChange={(e) => setWhForm((p) => ({ ...p, is_default: e.target.checked }))}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Definir como Armazém Principal (padrão na faturação)</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setIsWarehouseModalOpen(false)}
                className="rounded-full px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => saveWarehouseMutation.mutate()}
                disabled={saveWarehouseMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground"
              >
                {saveWarehouseMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Guardar Armazém</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Stock Movement (IN / OUT / ADJUSTMENT) */}
      {movementModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-extrabold text-foreground">
                {movementModal.type === "IN"
                  ? "Registar Entrada de Stock"
                  : movementModal.type === "OUT"
                    ? "Registar Saída Manual de Stock"
                    : "Ajuste Físico de Inventário"}
              </h3>
              <button
                type="button"
                onClick={() => setMovementModal((p) => ({ ...p, open: false }))}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-muted-foreground">
                  Armazém *
                </label>
                <select
                  value={movementModal.warehouseId}
                  onChange={(e) =>
                    setMovementModal((p) => ({ ...p, warehouseId: e.target.value }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="">Selecionar armazém...</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.is_default ? "(Principal)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-muted-foreground">
                  Produto *
                </label>
                <select
                  value={movementModal.variantId}
                  onChange={(e) =>
                    setMovementModal((p) => ({ ...p, variantId: e.target.value }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                >
                  <option value="">Selecionar produto...</option>
                  {productVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.products?.name} ({v.sku || "Sem SKU"})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-muted-foreground">
                  {movementModal.type === "ADJUSTMENT"
                    ? "Novo Saldo Físico Contado *"
                    : "Quantidade *"}
                </label>
                <input
                  type="number"
                  min={movementModal.type === "ADJUSTMENT" ? "0" : "0.01"}
                  step="0.01"
                  value={movementModal.quantity}
                  onChange={(e) =>
                    setMovementModal((p) => ({ ...p, quantity: e.target.value }))
                  }
                  placeholder="Ex.: 25"
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-muted-foreground">
                  Motivo / Referência (opcional)
                </label>
                <input
                  type="text"
                  value={movementModal.notes}
                  onChange={(e) => setMovementModal((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Ex.: Compra fornecedor #104, quebra, contagem mensal..."
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setMovementModal((p) => ({ ...p, open: false }))}
                className="rounded-full px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => adjustStockMutation.mutate()}
                disabled={adjustStockMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground"
              >
                {adjustStockMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>Confirmar Movimento</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
