import { PrismaClient, DriverAvailability, TripStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const passenger = await prisma.passenger.upsert({
    where: { phone: "dev-passenger-001" },
    update: {},
    create: {
      fullName: "Development Passenger",
      phone: "dev-passenger-001",
      email: "passenger.dev@example.invalid"
    }
  });

  const driver = await prisma.driver.upsert({
    where: { phone: "dev-driver-001" },
    update: { availability: DriverAvailability.AVAILABLE },
    create: {
      fullName: "Development Driver",
      phone: "dev-driver-001",
      licenseNumber: "DEV-LICENSE-001",
      availability: DriverAvailability.AVAILABLE
    }
  });

  const existingTrip = await prisma.trip.findFirst({
    where: { passengerId: passenger.id, status: TripStatus.Requested }
  });

  if (!existingTrip) {
    const trip = await prisma.trip.create({
      data: {
        passengerId: passenger.id,
        pickupAddress: "Development pickup point",
        destinationAddress: "Development destination",
        status: TripStatus.Requested
      }
    });

    await prisma.tripStatusHistory.create({
      data: {
        tripId: trip.id,
        status: TripStatus.Requested,
        changedBy: "seed"
      }
    });
  }

  console.log(`Seeded passenger ${passenger.id} and driver ${driver.id}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
