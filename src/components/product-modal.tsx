import { useState, useEffect } from "react";
import { Loader2, X, Sparkles, Tag, Layers, DollarSign, Hash } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  PRODUCT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_NAME_MAX_LENGTH,
} from "@/lib/utils/catalogLimits";

interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  initialData?: any;
  onProductCreated?: (product: any) => void;
}

const COMMON_UNITS = [
  { value: "un", label: "Unidade (un)" },
  { value: "hora", label: "Hora (h)" },
  { value: "dia", label: "Dia" },
  { value: "mes", label: "Mês" },
  { value: "projeto", label: "Projeto" },
  { value: "servico", label: "Serviço" },
  { value: "pacote", label: "Pacote" },
  { value: "kg", label: "Quilograma (kg)" },
  { value: "metro", label: "Metro (m)" },
  { value: "litro", label: "Litro (L)" },
  { value: "outro", label: "Outro..." },
];

export function ProductModal({ isOpen, onClose, companyId, initialData, onProductCreated }: ProductModalProps) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    type: "servico", // default to servico or produto
    unit_of_measure: "un",
    custom_unit: "",
    price: "",
    cost_price: "",
    min_stock_level: "0",
    default_quantity: "1",
    sku: "",
  });

  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        const uom = initialData.unit_of_measure || "un";
        const isCommonUnit = COMMON_UNITS.some(u => u.value === uom);
        setFormData({
          name: initialData.name || "",
          description: initialData.description || "",
          type: initialData.type || "produto",
          unit_of_measure: isCommonUnit ? uom : "outro",
          custom_unit: isCommonUnit ? "" : uom,
          price: initialData.product_variants?.[0]?.price?.toString() || "",
          cost_price: initialData.product_variants?.[0]?.cost_price?.toString() || "",
          min_stock_level: initialData.product_variants?.[0]?.min_stock_level?.toString() || "0",
          default_quantity: initialData.default_quantity?.toString() || "1",
          sku: initialData.product_variants?.[0]?.sku || "",
        });
      } else {
        setFormData({
          name: "",
          description: "",
          type: "servico",
          unit_of_measure: "un",
          custom_unit: "",
          price: "",
          cost_price: "",
          min_stock_level: "0",
          default_quantity: "1",
          sku: "",
        });
      }
    }
  }, [isOpen, initialData]);

  const saveProduct = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("ID da empresa não informado");
      if (!formData.name.trim()) throw new Error("O nome do artigo ou serviço é obrigatório");
      if (formData.name.trim().length > PRODUCT_NAME_MAX_LENGTH) {
        throw new Error(`O nome deve ter no máximo ${PRODUCT_NAME_MAX_LENGTH} caracteres.`);
      }
      if (formData.description.trim().length > PRODUCT_DESCRIPTION_MAX_LENGTH) {
        throw new Error(
          `A descrição detalhada deve ter no máximo ${PRODUCT_DESCRIPTION_MAX_LENGTH} caracteres para não desformatar os documentos.`,
        );
      }
      if (!formData.price.trim() || isNaN(parseFloat(formData.price))) {
        throw new Error("O preço unitário é obrigatório");
      }

      const finalUnit = formData.unit_of_measure === "outro"
        ? (formData.custom_unit.trim() || "un")
        : formData.unit_of_measure;

      let finalSku = formData.sku.trim();
      if (!finalSku) {
        const prefix = formData.type === "servico" ? "SRV" : "ART";
        finalSku = `${prefix}-${Math.floor(10000 + Math.random() * 90000)}`;
      }

      const defaultQty = parseFloat(formData.default_quantity) || 1;
      const unitPrice = parseFloat(formData.price);

      let productId = initialData?.id;
      let createdVariant: any = null;

      if (initialData) {
        // Atualizar produto existente
        const updatePayload: any = {
          name: formData.name.trim(),
          description: formData.description.trim() || null,
          type: formData.type,
          unit_of_measure: finalUnit,
        };

        const { error: prodErr } = await supabase
          .from("products")
          .update({ ...updatePayload, default_quantity: defaultQty })
          .eq("id", initialData.id);

        if (prodErr && prodErr.message?.includes("default_quantity")) {
          const retry = await supabase.from("products").update(updatePayload).eq("id", initialData.id);
          if (retry.error) throw retry.error;
        } else if (prodErr) {
          throw prodErr;
        }

        // Atualizar variante de preço
        const variantId = initialData.product_variants?.[0]?.id;
        if (variantId) {
          const parsedCost = parseFloat(formData.cost_price);
          const parsedMinStock = parseInt(formData.min_stock_level, 10);
          const { data: updatedVariant, error: varErr } = await supabase
            .from("product_variants")
            .update({
              sku: finalSku,
              price: unitPrice,
              cost_price: formData.type === "produto" && Number.isFinite(parsedCost) ? parsedCost : null,
              min_stock_level: formData.type === "produto" && Number.isFinite(parsedMinStock) ? Math.max(0, parsedMinStock) : 0,
            })
            .eq("id", variantId)
            .select("*, products(name, type, unit_of_measure, description)")
            .single();

          if (varErr) throw varErr;
          createdVariant = updatedVariant;
        }
      } else {
        // Inserir novo produto
        const insertPayload: any = {
          company_id: companyId,
          name: formData.name.trim(),
          description: formData.description.trim() || null,
          type: formData.type,
          unit_of_measure: finalUnit,
          has_variants: false,
        };

        let newProd: any;
        const { data: createdData, error: prodErr } = await supabase
          .from("products")
          .insert([{ ...insertPayload, default_quantity: defaultQty }])
          .select()
          .single();

        if (prodErr && prodErr.message?.includes("default_quantity")) {
          const retry = await supabase
            .from("products")
            .insert([insertPayload])
            .select()
            .single();
          if (retry.error) throw retry.error;
          newProd = retry.data;
        } else if (prodErr) {
          throw prodErr;
        } else {
          newProd = createdData;
        }

        productId = newProd.id;

        // Inserir variante padrão de preço
        const parsedCost = parseFloat(formData.cost_price);
        const parsedMinStock = parseInt(formData.min_stock_level, 10);
        const { data: newVariant, error: varErr } = await supabase
          .from("product_variants")
          .insert([{
            product_id: productId,
            sku: finalSku,
            price: unitPrice,
            cost_price: formData.type === "produto" && Number.isFinite(parsedCost) ? parsedCost : null,
            min_stock_level: formData.type === "produto" && Number.isFinite(parsedMinStock) ? Math.max(0, parsedMinStock) : 0,
          }])
          .select("*, products(name, type, unit_of_measure, description)")
          .single();

        if (varErr) throw varErr;
        createdVariant = newVariant;
      }

      return { productId, variant: createdVariant };
    },
    onSuccess: (data) => {
      toast.success(initialData ? "Atualizado com sucesso!" : "Artigo/Serviço adicionado com sucesso!");
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["variants_with_stock"] });
      queryClient.invalidateQueries({ queryKey: ["all_items_catalog"] });
      queryClient.invalidateQueries({ queryKey: ["stock_product_variants"] });
      
      if (onProductCreated && data.variant) {
        onProductCreated(data.variant);
      }
      onClose();
    },
    onError: (error: Error) => {
      toast.error(error.message || "Erro ao gravar artigo/serviço");
    }
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg rounded-3xl bg-card border border-border p-6 sm:p-8 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {initialData ? "Editar Artigo ou Serviço" : "Novo Artigo ou Serviço"}
              </h2>
              <p className="text-xs text-muted-foreground">
                Registe o que vende ou presta para faturar rapidamente
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            className="rounded-full p-2 hover:bg-muted text-muted-foreground transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="space-y-4 overflow-y-auto py-5 pr-1">
          
          {/* Categoria / Tipo Toggle */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
              Categoria / Tipo *
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-muted/40 rounded-2xl border border-border">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, type: "servico" })}
                className={`py-2 text-xs font-bold rounded-xl transition ${
                  formData.type === "servico"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Serviço (ex: Criação de Web, Consultoria)
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, type: "produto" })}
                className={`py-2 text-xs font-bold rounded-xl transition ${
                  formData.type === "produto"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Produto (ex: Equipamento, Material)
              </button>
            </div>
          </div>

          {/* Nome */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Nome do Artigo ou Serviço *
              </label>
              <span
                className={`text-[11px] font-semibold tabular ${
                  formData.name.length > PRODUCT_NAME_MAX_LENGTH
                    ? "text-destructive"
                    : formData.name.length >= Math.floor(PRODUCT_NAME_MAX_LENGTH * 0.85)
                      ? "text-amber-600"
                      : "text-muted-foreground"
                }`}
              >
                {formData.name.length}/{PRODUCT_NAME_MAX_LENGTH}
              </span>
            </div>
            <input 
              type="text" 
              required
              maxLength={PRODUCT_NAME_MAX_LENGTH}
              placeholder={formData.type === "servico" ? "Ex: Manutenção de Computadores, Criação de Website..." : "Ex: Computador Portátil, Ar-condicionado 12.000 BTU..."}
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value.slice(0, PRODUCT_NAME_MAX_LENGTH) })}
              className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" 
            />
          </div>
          
          {/* Descrição */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Descrição Detalhada (Opcional)
              </label>
              <span
                className={`text-[11px] font-semibold tabular ${
                  formData.description.length > PRODUCT_DESCRIPTION_MAX_LENGTH
                    ? "text-destructive"
                    : formData.description.length >= Math.floor(PRODUCT_DESCRIPTION_MAX_LENGTH * 0.85)
                      ? "text-amber-600"
                      : "text-muted-foreground"
                }`}
              >
                {formData.description.length}/{PRODUCT_DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea 
              rows={3}
              maxLength={PRODUCT_DESCRIPTION_MAX_LENGTH}
              placeholder="Descreva brevemente detalhes que aparecem na fatura ou cotação..."
              value={formData.description}
              onChange={e =>
                setFormData({
                  ...formData,
                  description: e.target.value.slice(0, PRODUCT_DESCRIPTION_MAX_LENGTH),
                })
              }
              className={`w-full rounded-xl border bg-background p-3 text-sm focus:outline-none focus:ring-2 resize-none ${
                formData.description.length > PRODUCT_DESCRIPTION_MAX_LENGTH
                  ? "border-destructive focus:border-destructive focus:ring-destructive/20"
                  : "border-border focus:border-primary focus:ring-primary/20"
              }`}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {formData.description.length > PRODUCT_DESCRIPTION_MAX_LENGTH ? (
                <span className="font-semibold text-destructive">
                  Excede o limite de {PRODUCT_DESCRIPTION_MAX_LENGTH} caracteres. Reduza o texto para guardar.
                </span>
              ) : (
                <>Limite de {PRODUCT_DESCRIPTION_MAX_LENGTH} caracteres para manter o layout da fatura e PDF sempre limpo.</>
              )}
            </p>
          </div>

          {/* Grid: Preço & Unidade */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Preço Unitário (MZN) *
              </label>
              <div className="relative">
                <input 
                  type="number" 
                  step="0.01"
                  min="0"
                  required
                  placeholder="0.00"
                  value={formData.price}
                  onChange={e => setFormData({ ...formData, price: e.target.value })}
                  className="h-11 w-full rounded-xl border border-border bg-background px-3.5 pr-12 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" 
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground pointer-events-none">
                  MT
                </span>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Unidade de Medida
              </label>
              <select
                value={formData.unit_of_measure}
                onChange={e => setFormData({ ...formData, unit_of_measure: e.target.value })}
                className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {COMMON_UNITS.map(u => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Se escolher "Outro" na unidade */}
          {formData.unit_of_measure === "outro" && (
            <div className="animate-in fade-in duration-150">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Especifique a Unidade Personalizada
              </label>
              <input 
                type="text" 
                placeholder="Ex: consulta, sessão, palete, viagem..."
                value={formData.custom_unit}
                onChange={e => setFormData({ ...formData, custom_unit: e.target.value })}
                className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" 
              />
            </div>
          )}

          {/* Grid: Quantidade Padrão & Código / SKU */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Quantidade Padrão (Opcional)
              </label>
              <input 
                type="number"
                step="0.01"
                min="0.01"
                placeholder="1"
                value={formData.default_quantity}
                onChange={e => setFormData({ ...formData, default_quantity: e.target.value })}
                className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" 
              />
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Código / Ref. Interna (Opcional)
              </label>
              <input 
                type="text" 
                placeholder="Ex: SRV-001, PRD-102..."
                value={formData.sku}
                onChange={e => setFormData({ ...formData, sku: e.target.value })}
                className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" 
              />
            </div>
          </div>

          {/* Campos de Gestão de Stock (apenas para Produtos físicos, nunca Serviços) */}
          {formData.type === "produto" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-border/70 bg-muted/25 p-3.5">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                  Preço de Custo (MZN · Opcional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={formData.cost_price}
                  onChange={e => setFormData({ ...formData, cost_price: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                  Stock Mínimo (Alerta)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  placeholder="Ex: 5"
                  value={formData.min_stock_level}
                  onChange={e => setFormData({ ...formData, min_stock_level: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-border flex justify-end gap-3 shrink-0">
          <button 
            type="button"
            onClick={onClose}
            className="rounded-full px-5 py-2.5 text-sm font-semibold hover:bg-muted text-muted-foreground transition"
          >
            Cancelar
          </button>
          <button 
            type="button"
            disabled={saveProduct.isPending}
            onClick={() => saveProduct.mutate()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-soft transition hover:opacity-95 disabled:opacity-50"
          >
            {saveProduct.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> A guardar...</>
            ) : (
              <>{initialData ? "Atualizar" : "Gravar Artigo/Serviço"}</>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}
