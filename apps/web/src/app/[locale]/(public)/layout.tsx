import type { ReactNode } from "react";
import { PublicShell } from "@/components/public/public-shell";
import { getPublicVenueServer } from "@/lib/public-data";
import { AuthProvider } from "@/providers/auth-provider";
import { CartProvider } from "@/providers/cart-provider";

export default async function PublicLayout({
  children,
}: {
  children: ReactNode;
}) {
  const venue = await getPublicVenueServer();

  return (
    <AuthProvider>
      <CartProvider>
        <PublicShell venue={venue}>{children}</PublicShell>
      </CartProvider>
    </AuthProvider>
  );
}
