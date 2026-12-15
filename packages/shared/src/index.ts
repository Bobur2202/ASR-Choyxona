import type { components, operations, paths } from "./generated/api";

export type { components, operations, paths };
export * from "./constants";

export type ApiErrorResponse = components["schemas"]["ErrorResponse"];
export type HealthResponse = components["schemas"]["HealthResponse"];
export type LivenessResponse = components["schemas"]["LivenessResponse"];
export type VenueSettings = components["schemas"]["VenueSettingsRead"];
export type ParkingArea = components["schemas"]["ParkingAreaRead"];

export type SpaceType = components["schemas"]["SpaceType"];
export type BookingMode = components["schemas"]["BookingMode"];
export type BookingStatus = components["schemas"]["BookingStatus"];
export type BookingSource = components["schemas"]["BookingSource"];
export type BookingPurpose = components["schemas"]["BookingPurpose"];
export type EventRequestStatus = components["schemas"]["EventRequestStatus"];
export type MenuUnit = components["schemas"]["MenuUnit"];
export type OrderType = components["schemas"]["OrderType"];
export type OrderStatus = components["schemas"]["OrderStatus"];
export type WaiterCallType = components["schemas"]["WaiterCallType"];
export type WaiterCallStatus = components["schemas"]["WaiterCallStatus"];
export type UserRole = components["schemas"]["UserRole"];

export type PublicSpace = components["schemas"]["PublicSpaceRead"];
export type AvailabilitySlot = components["schemas"]["AvailabilitySlot"];
export type SpaceAvailability = components["schemas"]["SpaceAvailabilityRead"];
export type PublicMenuVariant = components["schemas"]["PublicMenuVariantRead"];
export type PublicMenuItem = components["schemas"]["PublicMenuItemRead"];
export type PublicCategory = components["schemas"]["PublicCategoryRead"];

export type BookingCreatePayload = components["schemas"]["BookingCreateRequest"];
export type BookingRead = components["schemas"]["BookingRead"];
export type EventRequestPayload = components["schemas"]["EventRequestCreate"];
export type EventRequestRead = components["schemas"]["EventRequestRead"];

export type UserRead = components["schemas"]["UserRead"];
export type TokenResponse = components["schemas"]["TokenResponse"];
export type TmaAuthPayload = components["schemas"]["TmaAuthRequest"];
export type OtpRequestPayload = components["schemas"]["OtpRequestPayload"];
export type OtpRequestResponse = components["schemas"]["OtpRequestResponse"];
export type OtpVerifyPayload = components["schemas"]["OtpVerifyRequest"];
export type PhoneLinkPayload = components["schemas"]["PhoneLinkRequest"];

export type OrderItemInput = components["schemas"]["OrderItemCreate"];
export type OrderCreatePayload = components["schemas"]["OrderCreateRequest"];
export type QrOrderCreatePayload = components["schemas"]["QrOrderCreateRequest"];
export type OrderRead = components["schemas"]["OrderRead"];
export type OrderItemRead = components["schemas"]["OrderItemRead"];

export type QrScanPayload = components["schemas"]["QrScanRequest"];
export type TableSessionRead = components["schemas"]["TableSessionRead"];
export type WaiterCallCreatePayload = components["schemas"]["WaiterCallCreateRequest"];
export type WaiterCallRead = components["schemas"]["WaiterCallRead"];
export type SessionBillRead = components["schemas"]["SessionBillRead"];

export type BookingConfirmationMode = components["schemas"]["BookingConfirmationMode"];
export type StaffPhoneBookingPayload = components["schemas"]["StaffPhoneBookingRequest"];
export type WalkInBookingPayload = components["schemas"]["WalkInBookingRequest"];
export type BookingReschedulePayload = components["schemas"]["BookingRescheduleRequest"];
export type EventRequestPatchPayload = components["schemas"]["EventRequestAdminPatchRequest"];

export type AdminSpace = components["schemas"]["AdminSpaceRead"];
export type AdminSpacePatchPayload = components["schemas"]["AdminSpacePatchRequest"];
export type SpaceMedia = components["schemas"]["SpaceMediaRead"];
export type SpaceMediaCreatePayload = components["schemas"]["SpaceMediaCreateRequest"];
export type MediaPresignPayload = components["schemas"]["MediaPresignRequest"];
export type MediaPresignResponse = components["schemas"]["MediaPresignResponse"];
export type WorkingHoursException = components["schemas"]["WorkingHoursExceptionRead"];
export type WorkingHoursExceptionPayload = components["schemas"]["WorkingHoursExceptionCreate"];
export type ParkingAreaPatchPayload = components["schemas"]["ParkingAreaPatchRequest"];
export type AdminVenuePatchPayload = components["schemas"]["AdminVenuePatchRequest"];
export type AuditLogRead = components["schemas"]["AuditLogRead"];

export type AdminMenuItem = components["schemas"]["AdminMenuItemRead"];
export type MenuItemAdminPatchPayload = components["schemas"]["MenuItemAdminPatch"];
export type MenuVariantAdminPatchPayload = components["schemas"]["MenuVariantAdminPatch"];
export type AdminMenuCategory = {
  id: number;
  code: string;
  name_uz: string;
  items: (AdminMenuItem & { variants: PublicMenuVariant[] })[];
};

export type StaffOrderCreatePayload = components["schemas"]["StaffOrderCreateRequest"];
export type StaffOrderItem = components["schemas"]["StaffOrderItemRead"];
export type StaffOrder = components["schemas"]["StaffOrderRead"];
export type KitchenPreorder = components["schemas"]["KitchenPreorderRead"];
export type StaffTableSessionSummary = components["schemas"]["StaffTableSessionSummary"];
export type WaiterCallDetail = components["schemas"]["WaiterCallDetailRead"];
export type OrderPaymentPatchPayload = components["schemas"]["OrderPaymentPatchRequest"];
export type FeedbackCreatePayload = components["schemas"]["FeedbackCreateRequest"];
export type FeedbackRead = components["schemas"]["FeedbackRead"];
export type FloorPlanRead = components["schemas"]["FloorPlanRead"];
export type FloorPlanUpsertPayload = components["schemas"]["FloorPlanUpsertRequest"];
export type SpaceUnitRead = components["schemas"]["SpaceUnitRead"];
export type SpaceUnitCreatePayload = components["schemas"]["SpaceUnitCreateRequest"];
