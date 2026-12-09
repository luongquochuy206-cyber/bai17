import { PrismaClient } from "@prisma/client";
import {
  getMatchingQueue,
  getRabbitConnection,
  retryMessage,
  setupMatchingTopology
} from "./matching/rabbitmq";
import { matchTrip } from "./matching/matching.service";
import { publishPendingMatchRequests } from "./matching/publisher";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const connection = await getRabbitConnection();
  const channel = await connection.createChannel();
  await setupMatchingTopology(channel);
  await channel.prefetch(1);

  await channel.consume(getMatchingQueue(), async (message) => {
    if (!message) return;

    const retryCount = Number(message.properties.headers?.["x-retry-count"] ?? 0);
    try {
      const payload: unknown = JSON.parse(message.content.toString());
      if (!isMatchRequestedMessage(payload)) {
        console.error("Invalid matching message; sending to DLQ");
        channel.nack(message, false, false);
        return;
      }

      const result = await matchTrip(prisma, payload.tripId);
      if (result === "waiting") {
        console.warn(`No available driver for trip ${payload.tripId}; retry ${retryCount + 1}`);
        await retryMessage(channel, message, retryCount);
        return;
      }

      channel.ack(message);
      console.log(`Matching result for ${payload.tripId}: ${result}`);
    } catch (error) {
      console.error("Matching worker error", error);
      await retryMessage(channel, message, retryCount);
    }
  });

  const publishLoop = async (): Promise<void> => {
    try {
      const count = await publishPendingMatchRequests(prisma);
      if (count > 0) console.log(`Published ${count} pending matching request(s)`);
    } catch (error) {
      console.error("Pending matching publisher error", error);
    }
  };

  await publishLoop();
  setInterval(() => void publishLoop(), 5000);
  console.log(`Matching worker listening on ${getMatchingQueue()}`);
}

function isMatchRequestedMessage(value: unknown): value is { tripId: string } {
  return typeof value === "object" && value !== null && "tripId" in value && typeof value.tripId === "string";
}

main().catch(async (error: unknown) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
