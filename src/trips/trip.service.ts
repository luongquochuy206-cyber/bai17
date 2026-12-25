import {
  DriverAvailability,
  Prisma,
  PrismaClient,
  TripStatus
} from "@prisma/client";
import { ApiError, DevIdentity } from "../auth";
import { publishTripStatusNotification } from "../realtime/trip-notifications";

const transitions: Record<TripStatus, TripStatus[]> = {
  Requested: [TripStatus.Matched, TripStatus.Cancelled],
  Matched: [TripStatus.InProgress, TripStatus.Cancelled],
  InProgress: [TripStatus.Completed],
  Completed: [],
  Cancelled: []
};

const tripSelection = {
  id: true,
  passengerId: true,
  driverId: true,
  pickupAddress: true,
  destinationAddress: true,
  createdAt: true,
  status: true,
  driver: {
    select: { id: true, fullName: true, phone: true, licenseNumber: true }
  },
  history: {
    orderBy: { changedAt: "asc" as const },
    select: { id: true, status: true, changedAt: true, changedBy: true }
  }
} satisfies Prisma.TripSelect;

export interface CreateTripInput {
  passengerId: string;
  pickupAddress: string;
  destinationAddress: string;
}

export interface UpdateTripInput {
  status: TripStatus;
  driverId?: string;
}

export async function createTrip(
  prisma: PrismaClient,
  input: CreateTripInput,
  identity: DevIdentity
) {
  if (!input || typeof input !== "object") {
    throw new ApiError(400, "INVALID_INPUT", "Body request phải là một object JSON");
  }

  validateId(input.passengerId, "passengerId");
  if (identity.role !== "passenger" || identity.id !== input.passengerId) {
    throw new ApiError(403, "FORBIDDEN", "Passenger chỉ được tạo chuyến cho chính mình");
  }

  validateLocation(input.pickupAddress, "pickupAddress");
  validateLocation(input.destinationAddress, "destinationAddress");

  const passenger = await prisma.passenger.findUnique({ where: { id: input.passengerId } });
  if (!passenger) {
    throw new ApiError(404, "PASSENGER_NOT_FOUND", "Không tìm thấy hành khách");
  }

  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.create({
      data: {
        passengerId: input.passengerId,
        pickupAddress: input.pickupAddress.trim(),
        destinationAddress: input.destinationAddress.trim(),
        status: TripStatus.Requested,
        history: {
          create: { status: TripStatus.Requested, changedBy: identity.id }
        },
        matchRequest: { create: {} }
      },
      select: tripSelection
    });
    return trip;
  });
}

export async function getTrip(prisma: PrismaClient, tripId: string, identity: DevIdentity) {
  validateId(tripId, "tripId");
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, select: tripSelection });
  if (!trip) throw new ApiError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến");
  assertTripAccess(trip, identity);
  return trip;
}

export async function getPassengerTrips(
  prisma: PrismaClient,
  passengerId: string,
  identity: DevIdentity
) {
  validateId(passengerId, "userId");
  if (identity.role !== "admin" && identity.role !== "system" && identity.id !== passengerId) {
    throw new ApiError(403, "FORBIDDEN", "Không có quyền xem lịch sử của hành khách khác");
  }

  const passenger = await prisma.passenger.findUnique({ where: { id: passengerId } });
  if (!passenger) throw new ApiError(404, "PASSENGER_NOT_FOUND", "Không tìm thấy hành khách");

  return prisma.trip.findMany({
    where: { passengerId },
    orderBy: { createdAt: "desc" },
    select: tripSelection
  });
}

export async function updateTrip(
  prisma: PrismaClient,
  tripId: string,
  input: UpdateTripInput,
  identity: DevIdentity
) {
  validateId(tripId, "tripId");
  if (!input || typeof input !== "object") {
    throw new ApiError(400, "INVALID_INPUT", "Body request phải là một object JSON");
  }

  if (!Object.values(TripStatus).includes(input.status)) {
    throw new ApiError(400, "INVALID_STATUS", "Trạng thái chuyến không hợp lệ");
  }

  const result = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({ where: { id: tripId }, select: tripSelection });
    if (!trip) throw new ApiError(404, "TRIP_NOT_FOUND", "Không tìm thấy chuyến");

    assertTransition(trip.status, input.status);
    assertTransitionPermission(trip, input, identity);

    let driverId = trip.driverId;
    if (input.status === TripStatus.Matched) {
      if (!input.driverId) {
        throw new ApiError(400, "DRIVER_REQUIRED", "Matched phải có driverId");
      }
      validateId(input.driverId, "driverId");
      const driver = await tx.driver.findUnique({ where: { id: input.driverId } });
      if (!driver) throw new ApiError(404, "DRIVER_NOT_FOUND", "Không tìm thấy tài xế");
      if (driver.availability !== DriverAvailability.AVAILABLE) {
        throw new ApiError(409, "DRIVER_UNAVAILABLE", "Tài xế không khả dụng");
      }
      driverId = driver.id;
    }

    const changed = await tx.trip.updateMany({
      where: { id: tripId, status: trip.status },
      data: {
        status: input.status,
        ...(input.status === TripStatus.Matched ? { driverId } : {})
      }
    });
    if (changed.count !== 1) {
      throw new ApiError(409, "INVALID_TRANSITION", "Chuyến đã được cập nhật bởi yêu cầu khác");
    }

    const changedAt = new Date();
    await tx.tripStatusHistory.create({
      data: { tripId, status: input.status, changedBy: identity.id, changedAt }
    });

    if (input.status === TripStatus.Matched && driverId) {
      const claimedDriver = await tx.driver.updateMany({
        where: { id: driverId, availability: DriverAvailability.AVAILABLE },
        data: { availability: DriverAvailability.UNAVAILABLE }
      });
      if (claimedDriver.count !== 1) {
        throw new ApiError(409, "DRIVER_UNAVAILABLE", "Tài xế vừa được nhận bởi chuyến khác");
      }
    }

    if ([TripStatus.Completed, TripStatus.Cancelled].includes(input.status) && driverId) {
      await tx.driver.update({
        where: { id: driverId },
        data: { availability: DriverAvailability.AVAILABLE }
      });
    }

    return {
      trip: await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: tripSelection }),
      changedAt
    };
  });

  if (result.trip.status !== TripStatus.Requested) {
    void publishTripStatusNotification({
      tripId: result.trip.id,
      passengerId: result.trip.passengerId,
      status: result.trip.status as "Matched" | "InProgress" | "Completed" | "Cancelled",
      updatedAt: result.changedAt.toISOString(),
      driver: result.trip.driver ? {
        id: result.trip.driver.id,
        fullName: result.trip.driver.fullName
      } : null
    }).catch((error: unknown) => {
      console.error(`Trip ${result.trip.id} status notification failed`, error);
    });
  }

  return result.trip;
}

export async function getAvailableDrivers(prisma: PrismaClient) {
  return prisma.driver.findMany({
    where: { availability: DriverAvailability.AVAILABLE },
    orderBy: { createdAt: "asc" },
    select: { id: true, fullName: true, phone: true, licenseNumber: true, availability: true }
  });
}

function validateLocation(value: string, field: string): void {
  if (typeof value !== "string" || value.trim().length < 2 || value.length > 500) {
    throw new ApiError(400, "INVALID_INPUT", `${field} phải dài từ 2 đến 500 ký tự`);
  }
}

function validateId(value: string, field: string): void {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new ApiError(400, "INVALID_ID", `${field} phải là UUID hợp lệ`);
  }
}

function assertTripAccess(trip: { passengerId: string; driverId: string | null }, identity: DevIdentity) {
  if (
    identity.role !== "admin" &&
    identity.role !== "system" &&
    identity.id !== trip.passengerId &&
    identity.id !== trip.driverId
  ) {
    throw new ApiError(403, "FORBIDDEN", "Không có quyền xem chuyến này");
  }
}

function assertTransition(current: TripStatus, next: TripStatus): void {
  if (!transitions[current].includes(next)) {
    throw new ApiError(409, "INVALID_TRANSITION", `Không thể chuyển từ ${current} sang ${next}`);
  }
}

function assertTransitionPermission(
  trip: { passengerId: string; driverId: string | null; status: TripStatus },
  input: UpdateTripInput,
  identity: DevIdentity
): void {
  if (identity.role === "admin" || identity.role === "system") return;

  if (input.status === TripStatus.Cancelled && identity.id === trip.passengerId) return;

  if (
    identity.role === "driver" &&
    identity.id === trip.driverId &&
    [TripStatus.InProgress, TripStatus.Completed, TripStatus.Cancelled].includes(input.status)
  ) {
    return;
  }

  throw new ApiError(403, "FORBIDDEN", "Không có quyền cập nhật trạng thái chuyến");
}
