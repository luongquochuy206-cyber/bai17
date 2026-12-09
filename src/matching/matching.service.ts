import { DriverAvailability, PrismaClient, TripStatus } from "@prisma/client";
import { ApiError, type DevIdentity } from "../auth";
import { updateTrip } from "../trips/trip.service";

const workerIdentity: DevIdentity = { id: "matching-worker", role: "system" };

export async function matchTrip(prisma: PrismaClient, tripId: string): Promise<"matched" | "waiting" | "ignored"> {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, status: true, passengerId: true, pickupAddress: true, destinationAddress: true }
  });

  if (!trip || trip.status !== TripStatus.Requested) return "ignored";

  const driver = await prisma.driver.findFirst({
    where: { availability: DriverAvailability.AVAILABLE },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });

  if (!driver) return "waiting";

  try {
    await updateTrip(
      prisma,
      trip.id,
      { status: TripStatus.Matched, driverId: driver.id },
      workerIdentity
    );
    return "matched";
  } catch (error) {
    if (error instanceof ApiError && error.code === "DRIVER_UNAVAILABLE") return "waiting";
    if (error instanceof ApiError && error.code === "INVALID_TRANSITION") return "ignored";
    throw error;
  }
}
