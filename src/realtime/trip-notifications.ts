import type { Channel, ConsumeMessage } from "amqplib";
import type { Server } from "socket.io";
import { getRabbitConnection } from "../matching/rabbitmq";

export interface TripStatusNotification {
  tripId: string;
  passengerId: string;
  status: "Matched" | "InProgress" | "Completed" | "Cancelled";
  updatedAt: string;
  driver: {
    id: string;
    fullName: string;
  } | null;
}

const exchange = process.env.RABBITMQ_NOTIFICATION_EXCHANGE ?? "ride.notifications";

export async function publishTripStatusNotification(
  notification: TripStatusNotification
): Promise<void> {
  const connection = await getRabbitConnection();
  const channel = await connection.createConfirmChannel();
  await channel.assertExchange(exchange, "topic", { durable: true });
  channel.publish(
    exchange,
    `trip.status.${notification.passengerId}`,
    Buffer.from(JSON.stringify(notification)),
    { persistent: true, contentType: "application/json", messageId: notification.tripId }
  );
  await channel.waitForConfirms();
  await channel.close();
}

export async function attachTripNotificationConsumer(io: Server): Promise<Channel> {
  const connection = await getRabbitConnection();
  const channel = await connection.createChannel();
  await channel.assertExchange(exchange, "topic", { durable: true });
  const queue = await channel.assertQueue("", { exclusive: true, autoDelete: true });
  await channel.bindQueue(queue.queue, exchange, "trip.status.#");

  await channel.consume(queue.queue, (message) => {
    if (!message) return;
    try {
      const notification: unknown = JSON.parse(message.content.toString());
      if (!isTripStatusNotification(notification)) {
        channel.nack(message, false, false);
        return;
      }

      io.to(`passenger:${notification.passengerId}`).emit("trip.status.updated", notification);
      channel.ack(message);
    } catch (error) {
      console.error("Invalid trip notification", error);
      channel.nack(message, false, false);
    }
  });

  return channel;
}

function isTripStatusNotification(value: unknown): value is TripStatusNotification {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<TripStatusNotification>;
  return (
    typeof candidate.tripId === "string" &&
    typeof candidate.passengerId === "string" &&
    typeof candidate.status === "string" &&
    typeof candidate.updatedAt === "string"
  );
}
