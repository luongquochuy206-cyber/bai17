import { PrismaClient } from "@prisma/client";
import { getRabbitConnection, publishMatchRequest, setupMatchingTopology } from "./rabbitmq";

export async function publishPendingMatchRequests(prisma: PrismaClient): Promise<number> {
  const connection = await getRabbitConnection();
  const channel = await connection.createConfirmChannel();
  await setupMatchingTopology(channel);

  const requests = await prisma.matchRequest.findMany({
    where: { publishedAt: null },
    orderBy: { createdAt: "asc" },
    take: 100,
    include: {
      trip: {
        select: {
          id: true,
          passengerId: true,
          pickupAddress: true,
          destinationAddress: true,
          createdAt: true
        }
      }
    }
  });

  for (const request of requests) {
    try {
      await publishMatchRequest(channel, {
        tripId: request.trip.id,
        passengerId: request.trip.passengerId,
        pickupAddress: request.trip.pickupAddress,
        destinationAddress: request.trip.destinationAddress,
        requestedAt: request.trip.createdAt.toISOString()
      });
      await channel.waitForConfirms();
      await prisma.matchRequest.update({
        where: { id: request.id },
        data: { publishedAt: new Date(), attempts: { increment: 1 }, lastError: null }
      });
    } catch (error) {
      await prisma.matchRequest.update({
        where: { id: request.id },
        data: {
          attempts: { increment: 1 },
          lastError: error instanceof Error ? error.message.slice(0, 500) : "publish failed"
        }
      });
      throw error;
    }
  }

  await channel.close();
  return requests.length;
}
