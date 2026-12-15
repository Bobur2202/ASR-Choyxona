import type {
  ParkingArea,
  PublicCategory,
  PublicSpace,
  VenueSettings,
} from "@asr/shared";
import { getApiBaseUrl } from "./api-client";

async function safeServerFetch<T>(path: string, revalidateSeconds = 60): Promise<T | null> {
  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  try {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: revalidateSeconds },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getPublicVenueServer(): Promise<VenueSettings | null> {
  return safeServerFetch<VenueSettings>("/venue", 60);
}

export async function getPublicSpacesServer(): Promise<PublicSpace[]> {
  return (await safeServerFetch<PublicSpace[]>("/spaces", 60)) ?? [];
}

export async function getPublicMenuServer(): Promise<PublicCategory[]> {
  return (await safeServerFetch<PublicCategory[]>("/menu", 60)) ?? [];
}

export async function getParkingAreasServer(): Promise<ParkingArea[]> {
  return (await safeServerFetch<ParkingArea[]>("/venue/parking", 120)) ?? [];
}
