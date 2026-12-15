import type {
  AdminMenuCategory,
  AdminMenuItem,
  AdminSpace,
  AdminSpacePatchPayload,
  AdminVenuePatchPayload,
  ApiErrorResponse,
  AuditLogRead,
  BookingCreatePayload,
  BookingRead,
  BookingReschedulePayload,
  BookingStatus,
  EventRequestPatchPayload,
  EventRequestPayload,
  EventRequestRead,
  FeedbackCreatePayload,
  FeedbackRead,
  FloorPlanRead,
  FloorPlanUpsertPayload,
  HealthResponse,
  KitchenPreorder,
  MediaPresignPayload,
  MediaPresignResponse,
  MenuItemAdminPatchPayload,
  MenuVariantAdminPatchPayload,
  OrderCreatePayload,
  OrderPaymentPatchPayload,
  OrderRead,
  OrderStatus,
  OrderType,
  OtpRequestPayload,
  OtpRequestResponse,
  OtpVerifyPayload,
  ParkingArea,
  ParkingAreaPatchPayload,
  PhoneLinkPayload,
  PublicCategory,
  PublicSpace,
  QrOrderCreatePayload,
  SessionBillRead,
  SpaceAvailability,
  SpaceMedia,
  SpaceMediaCreatePayload,
  SpaceUnitCreatePayload,
  SpaceUnitRead,
  StaffOrder,
  StaffOrderCreatePayload,
  StaffPhoneBookingPayload,
  StaffTableSessionSummary,
  TableSessionRead,
  TmaAuthPayload,
  TokenResponse,
  UserRead,
  UserRole,
  VenueSettings,
  WaiterCallCreatePayload,
  WaiterCallDetail,
  WaiterCallRead,
  WaiterCallStatus,
  WalkInBookingPayload,
  WorkingHoursException,
  WorkingHoursExceptionPayload,
} from "@asr/shared";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string | null;
  public readonly details: unknown;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string | null;
    details?: unknown;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId ?? null;
    this.details = params.details ?? null;
  }
}

export function getApiBaseUrl(): string {
  if (typeof window === "undefined") {
    return (
      process.env.INTERNAL_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:8000"
    );
  }
  const configured = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const host = window.location.hostname;
  if (
    host !== "localhost" &&
    host !== "127.0.0.1" &&
    configured.includes("localhost")
  ) {
    return "";
  }
  return configured;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit & { token?: string | null },
): Promise<T> {
  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const { token, ...fetchInit } = init ?? {};

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    ...(fetchInit.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${baseUrl}/api/v1${normalizedPath}`, {
    ...fetchInit,
    credentials: fetchInit.credentials ?? "include",
    headers,
  });

  if (!response.ok) {
    let errorPayload: ApiErrorResponse | null = null;
    try {
      errorPayload = (await response.json()) as ApiErrorResponse;
    } catch {
      errorPayload = null;
    }

    if (errorPayload?.code) {
      throw new ApiClientError({
        status: response.status,
        code: errorPayload.code,
        message: errorPayload.message,
        requestId: response.headers.get("X-Request-ID"),
        details: errorPayload.details,
      });
    }

    throw new ApiClientError({
      status: response.status,
      code: `HTTP_${response.status}`,
      message: response.statusText || "Request failed",
    });
  }

  return (await response.json()) as T;
}

export async function fetchVenueSettings(): Promise<VenueSettings> {
  return apiFetch<VenueSettings>("/venue");
}

export async function fetchParkingAreas(): Promise<ParkingArea[]> {
  return apiFetch<ParkingArea[]>("/venue/parking");
}

export async function fetchSystemHealth(): Promise<HealthResponse> {
  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/api/v1/health`, {
    headers: { Accept: "application/json" },
  });
  if (response.status === 200 || response.status === 503) {
    return (await response.json()) as HealthResponse;
  }
  throw new ApiClientError({
    status: response.status,
    code: `HTTP_${response.status}`,
    message: response.statusText || "Health check failed",
  });
}

export async function fetchPublicSpaces(): Promise<PublicSpace[]> {
  return apiFetch<PublicSpace[]>("/spaces");
}

export interface SpacesAvailabilityQuery {
  date: string;
  time?: string;
  guests?: number;
  seating?: string;
  vip?: boolean;
  tv?: boolean;
  ac?: boolean;
}

export async function fetchSpacesAvailability(
  query: SpacesAvailabilityQuery,
): Promise<SpaceAvailability[]> {
  const params = new URLSearchParams();
  params.set("date", query.date);
  if (query.time) params.set("time", query.time);
  if (query.guests) params.set("guests", String(query.guests));
  if (query.seating) params.set("seating", query.seating);
  if (query.vip) params.set("vip", "true");
  if (query.tv) params.set("tv", "true");
  if (query.ac) params.set("ac", "true");
  return apiFetch<SpaceAvailability[]>(`/spaces/availability?${params.toString()}`);
}

export async function fetchPublicMenu(): Promise<PublicCategory[]> {
  return apiFetch<PublicCategory[]>("/menu");
}

export async function authenticateTma(
  payload: TmaAuthPayload,
): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/tma", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function requestOtp(
  payload: OtpRequestPayload,
): Promise<OtpRequestResponse> {
  return apiFetch<OtpRequestResponse>("/auth/otp/request", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function verifyOtp(
  payload: OtpVerifyPayload,
): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/otp/verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function linkVerifiedPhone(
  payload: PhoneLinkPayload,
  token: string,
): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/phone/link", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function refreshAuthToken(): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/refresh", { method: "POST" });
}

export async function fetchCurrentUser(token: string): Promise<UserRead> {
  return apiFetch<UserRead>("/auth/me", { token });
}

export async function createBooking(
  payload: BookingCreatePayload,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>("/bookings", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchMyBookings(token: string): Promise<BookingRead[]> {
  return apiFetch<BookingRead[]>("/bookings/my", { token });
}

export async function cancelMyBooking(
  bookingId: number,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token,
  });
}

export async function createEventRequest(
  payload: EventRequestPayload,
): Promise<EventRequestRead> {
  return apiFetch<EventRequestRead>("/event-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createOrder(
  payload: OrderCreatePayload,
  token: string,
): Promise<OrderRead> {
  return apiFetch<OrderRead>("/orders", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchMyOrders(token: string): Promise<OrderRead[]> {
  return apiFetch<OrderRead[]>("/orders/my", { token });
}

export async function scanQrToken(qrToken: string): Promise<TableSessionRead> {
  return apiFetch<TableSessionRead>("/qr/scan", {
    method: "POST",
    body: JSON.stringify({ qr_token: qrToken }),
  });
}

export async function createQrSessionOrder(
  sessionId: number,
  sessionToken: string,
  payload: QrOrderCreatePayload,
): Promise<OrderRead> {
  return apiFetch<OrderRead>(`/qr/sessions/${sessionId}/orders`, {
    method: "POST",
    headers: { "X-Session-Token": sessionToken },
    body: JSON.stringify(payload),
  });
}

export async function createQrWaiterCall(
  sessionId: number,
  sessionToken: string,
  payload: WaiterCallCreatePayload,
): Promise<WaiterCallRead> {
  return apiFetch<WaiterCallRead>(`/qr/sessions/${sessionId}/calls`, {
    method: "POST",
    headers: { "X-Session-Token": sessionToken },
    body: JSON.stringify(payload),
  });
}

export async function fetchQrSessionBill(
  sessionId: number,
  sessionToken: string,
): Promise<SessionBillRead> {
  return apiFetch<SessionBillRead>(`/qr/sessions/${sessionId}/bill`, {
    headers: { "X-Session-Token": sessionToken },
  });
}

// --- Staff & Admin endpoints (P9) ---

export async function fetchStaffBookings(
  params: {
    date?: string;
    status?: BookingStatus;
    spaceId?: number;
    search?: string;
  },
  token: string,
): Promise<BookingRead[]> {
  const qp = new URLSearchParams();
  if (params.date) qp.set("date", params.date);
  if (params.status) qp.set("status", params.status);
  if (params.spaceId) qp.set("space_id", String(params.spaceId));
  if (params.search?.trim()) qp.set("search", params.search.trim());
  const qs = qp.toString();
  return apiFetch<BookingRead[]>(`/staff/bookings${qs ? `?${qs}` : ""}`, { token });
}

export async function confirmBooking(
  bookingId: number,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/bookings/${bookingId}/confirm`, {
    method: "PATCH",
    token,
  });
}

export async function rejectBooking(
  bookingId: number,
  reason: string | null,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/bookings/${bookingId}/reject`, {
    method: "PATCH",
    token,
    body: reason ? JSON.stringify({ reason }) : undefined,
  });
}

export async function staffCreatePhoneBooking(
  payload: StaffPhoneBookingPayload,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>("/staff/bookings/phone", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function staffCreateWalkIn(
  payload: WalkInBookingPayload,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>("/staff/bookings/walk-in", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function staffRescheduleBooking(
  bookingId: number,
  payload: BookingReschedulePayload,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/staff/bookings/${bookingId}/reschedule`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function staffMarkNoShow(
  bookingId: number,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/staff/bookings/${bookingId}/no-show`, {
    method: "PATCH",
    token,
  });
}

export async function staffCompleteBooking(
  bookingId: number,
  token: string,
): Promise<BookingRead> {
  return apiFetch<BookingRead>(`/staff/bookings/${bookingId}/complete`, {
    method: "PATCH",
    token,
  });
}

export async function fetchAdminEventRequests(
  token: string,
): Promise<EventRequestRead[]> {
  return apiFetch<EventRequestRead[]>("/admin/event-requests", { token });
}

export async function updateAdminEventRequest(
  eventId: number,
  payload: EventRequestPatchPayload,
  token: string,
): Promise<EventRequestRead> {
  return apiFetch<EventRequestRead>(`/admin/event-requests/${eventId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchStaffOrders(
  params: { status?: OrderStatus; orderType?: OrderType },
  token: string,
): Promise<StaffOrder[]> {
  const qp = new URLSearchParams();
  if (params.status) qp.set("status", params.status);
  if (params.orderType) qp.set("order_type", params.orderType);
  const qs = qp.toString();
  return apiFetch<StaffOrder[]>(`/staff/orders${qs ? `?${qs}` : ""}`, { token });
}

export async function staffCreateOrder(
  payload: StaffOrderCreatePayload,
  token: string,
): Promise<OrderRead> {
  return apiFetch<OrderRead>("/staff/orders", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function updateStaffOrderStatus(
  orderId: number,
  status: OrderStatus,
  token: string,
): Promise<OrderRead> {
  return apiFetch<OrderRead>(`/staff/orders/${orderId}/status`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ status }),
  });
}

export async function updateStaffOrderPayment(
  orderId: number,
  payload: OrderPaymentPatchPayload,
  token: string,
): Promise<OrderRead> {
  return apiFetch<OrderRead>(`/staff/orders/${orderId}/payment`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchKitchenPreorders(
  token: string,
): Promise<KitchenPreorder[]> {
  return apiFetch<KitchenPreorder[]>("/kitchen/preorders", { token });
}

export async function fetchStaffSessions(
  token: string,
): Promise<StaffTableSessionSummary[]> {
  return apiFetch<StaffTableSessionSummary[]>("/staff/sessions", { token });
}

export async function closeStaffSession(
  sessionId: number,
  token: string,
): Promise<{ session_id: number; closed_at: string }> {
  return apiFetch<{ session_id: number; closed_at: string }>(
    `/staff/sessions/${sessionId}/close`,
    { method: "POST", token },
  );
}

export async function fetchStaffWaiterCalls(
  status: WaiterCallStatus | undefined,
  token: string,
): Promise<WaiterCallDetail[]> {
  const qs = status ? `?status=${status}` : "";
  return apiFetch<WaiterCallDetail[]>(`/staff/waiter-calls${qs}`, { token });
}

export async function updateStaffWaiterCall(
  callId: number,
  status: WaiterCallStatus,
  token: string,
): Promise<WaiterCallRead> {
  return apiFetch<WaiterCallRead>(`/staff/waiter-calls/${callId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ status }),
  });
}

export async function toggleMenuItemStock(
  itemId: number,
  inStock: boolean,
  token: string,
): Promise<AdminMenuItem> {
  return apiFetch<AdminMenuItem>(`/staff/menu/${itemId}/stock`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ in_stock: inStock }),
  });
}

export async function fetchAdminMenu(token: string): Promise<AdminMenuCategory[]> {
  return apiFetch<AdminMenuCategory[]>("/admin/menu", { token });
}

export async function updateAdminMenuItem(
  itemId: number,
  payload: MenuItemAdminPatchPayload,
  token: string,
): Promise<AdminMenuItem> {
  return apiFetch<AdminMenuItem>(`/admin/menu/${itemId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function updateAdminMenuVariant(
  variantId: number,
  payload: MenuVariantAdminPatchPayload,
  token: string,
): Promise<{ id: number; item_id: number; label: string; price_tiyin: number }> {
  return apiFetch(`/admin/menu/variants/${variantId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminSpaces(token: string): Promise<AdminSpace[]> {
  return apiFetch<AdminSpace[]>("/admin/spaces", { token });
}

export async function updateAdminSpace(
  spaceId: number,
  payload: AdminSpacePatchPayload,
  token: string,
): Promise<AdminSpace> {
  return apiFetch<AdminSpace>(`/admin/spaces/${spaceId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function requestMediaPresign(
  payload: MediaPresignPayload,
  token: string,
): Promise<MediaPresignResponse> {
  return apiFetch<MediaPresignResponse>("/admin/media/presign", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function attachSpaceMedia(
  spaceId: number,
  payload: SpaceMediaCreatePayload,
  token: string,
): Promise<SpaceMedia> {
  return apiFetch<SpaceMedia>(`/admin/spaces/${spaceId}/media`, {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function deleteSpaceMedia(
  spaceId: number,
  mediaId: number,
  token: string,
): Promise<{ deleted: boolean; media_id: number }> {
  return apiFetch(`/admin/spaces/${spaceId}/media/${mediaId}`, {
    method: "DELETE",
    token,
  });
}

export async function updateAdminVenueSettings(
  payload: AdminVenuePatchPayload,
  token: string,
): Promise<VenueSettings> {
  return apiFetch<VenueSettings>("/admin/venue", {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchWorkingHoursExceptions(
  token: string,
): Promise<WorkingHoursException[]> {
  return apiFetch<WorkingHoursException[]>("/admin/working-hours-exceptions", {
    token,
  });
}

export async function createWorkingHoursException(
  payload: WorkingHoursExceptionPayload,
  token: string,
): Promise<WorkingHoursException> {
  return apiFetch<WorkingHoursException>("/admin/working-hours-exceptions", {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function deleteWorkingHoursException(
  exceptionId: number,
  token: string,
): Promise<{ deleted: boolean; id: number }> {
  return apiFetch(`/admin/working-hours-exceptions/${exceptionId}`, {
    method: "DELETE",
    token,
  });
}

export async function updateAdminParkingArea(
  areaId: number,
  payload: ParkingAreaPatchPayload,
  token: string,
): Promise<ParkingArea> {
  return apiFetch<ParkingArea>(`/admin/parking/${areaId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminUsers(token: string): Promise<UserRead[]> {
  return apiFetch<UserRead[]>("/admin/users", { token });
}

export async function updateAdminUserRole(
  userId: number,
  role: UserRole,
  token: string,
): Promise<UserRead> {
  return apiFetch<UserRead>(`/admin/users/${userId}/role`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ role }),
  });
}

export async function fetchAuditLogs(
  token: string,
  limit = 100,
): Promise<AuditLogRead[]> {
  return apiFetch<AuditLogRead[]>(`/admin/audit-logs?limit=${limit}`, { token });
}

export async function submitGuestFeedback(
  payload: FeedbackCreatePayload,
): Promise<FeedbackRead> {
  return apiFetch<FeedbackRead>("/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchFloorPlans(): Promise<FloorPlanRead[]> {
  return apiFetch<FloorPlanRead[]>("/floor-plans");
}

export async function upsertFloorPlan(
  floor: number,
  payload: FloorPlanUpsertPayload,
  token: string,
): Promise<FloorPlanRead> {
  return apiFetch<FloorPlanRead>(`/admin/floor-plans/${floor}`, {
    method: "PUT",
    token,
    body: JSON.stringify(payload),
  });
}

export async function fetchSpaceUnits(
  spaceId: number,
  token: string,
): Promise<SpaceUnitRead[]> {
  return apiFetch<SpaceUnitRead[]>(`/admin/spaces/${spaceId}/units`, { token });
}

export async function createSpaceUnit(
  spaceId: number,
  payload: SpaceUnitCreatePayload,
  token: string,
): Promise<SpaceUnitRead> {
  return apiFetch<SpaceUnitRead>(`/admin/spaces/${spaceId}/units`, {
    method: "POST",
    token,
    body: JSON.stringify(payload),
  });
}

export async function updateSpaceUnit(
  spaceId: number,
  unitId: number,
  payload: { label?: string; seats?: number; is_active?: boolean },
  token: string,
): Promise<SpaceUnitRead> {
  return apiFetch<SpaceUnitRead>(`/admin/spaces/${spaceId}/units/${unitId}`, {
    method: "PATCH",
    token,
    body: JSON.stringify(payload),
  });
}

export async function deleteSpaceUnit(
  spaceId: number,
  unitId: number,
  token: string,
): Promise<{ deleted: boolean; id: number }> {
  return apiFetch(`/admin/spaces/${spaceId}/units/${unitId}`, {
    method: "DELETE",
    token,
  });
}
