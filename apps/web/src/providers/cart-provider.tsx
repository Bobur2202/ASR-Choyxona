"use client";

import type { MenuUnit } from "@asr/shared";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export interface CartLine {
  key: string;
  itemId: number;
  variantId: number | null;
  name: string;
  variantLabel: string | null;
  unit: MenuUnit;
  unitPriceTiyin: number;
  quantity: number;
  requiresPreorder: boolean;
}

export function computeCartTotalTiyin(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => {
    // Integer math (scale decimal 0.5 kg cleanly via * 10 / 10)
    const scaledQty = Math.round(line.quantity * 10);
    return sum + Math.trunc((line.unitPriceTiyin * scaledQty) / 10);
  }, 0);
}

interface CartContextValue {
  lines: CartLine[];
  linkedBookingId: number | null;
  setLinkedBookingId: (id: number | null) => void;
  setItemQuantity: (item: Omit<CartLine, "key" | "quantity">, qty: number) => void;
  clearCart: () => void;
  totalTiyin: number;
  totalCount: number;
  hasPreorderOnlyItems: boolean;
}

const CartContext = createContext<CartContextValue>({
  lines: [],
  linkedBookingId: null,
  setLinkedBookingId: () => undefined,
  setItemQuantity: () => undefined,
  clearCart: () => undefined,
  totalTiyin: 0,
  totalCount: 0,
  hasPreorderOnlyItems: false,
});

export function makeCartKey(itemId: number, variantId: number | null): string {
  return `${itemId}:${variantId ?? "base"}`;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [linkedBookingId, setLinkedBookingId] = useState<number | null>(null);

  const setItemQuantity = useCallback(
    (item: Omit<CartLine, "key" | "quantity">, qty: number) => {
      const normalizedQty = Math.max(0, Math.round(qty * 100) / 100);
      const key = makeCartKey(item.itemId, item.variantId);
      setLines((prev) => {
        if (normalizedQty <= 0) {
          return prev.filter((line) => line.key !== key);
        }
        const exists = prev.some((line) => line.key === key);
        if (exists) {
          return prev.map((line) =>
            line.key === key ? { ...line, quantity: normalizedQty } : line,
          );
        }
        return [...prev, { ...item, key, quantity: normalizedQty }];
      });
    },
    [],
  );

  const clearCart = useCallback(() => {
    setLines([]);
  }, []);

  const totalTiyin = useMemo(() => computeCartTotalTiyin(lines), [lines]);
  const totalCount = useMemo(
    () => lines.reduce((acc, l) => acc + (l.unit === "kg" ? 1 : l.quantity), 0),
    [lines],
  );
  const hasPreorderOnlyItems = useMemo(
    () => lines.some((l) => l.requiresPreorder),
    [lines],
  );

  const value = useMemo(
    () => ({
      lines,
      linkedBookingId,
      setLinkedBookingId,
      setItemQuantity,
      clearCart,
      totalTiyin,
      totalCount,
      hasPreorderOnlyItems,
    }),
    [
      clearCart,
      hasPreorderOnlyItems,
      lines,
      linkedBookingId,
      setItemQuantity,
      totalCount,
      totalTiyin,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  return useContext(CartContext);
}
