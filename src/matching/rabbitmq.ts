import amqp, { type Channel, type Connection, type ConsumeMessage } from "amqplib";

export interface MatchRequestedMessage {
  tripId: string;
  passengerId: string;
  pickupAddress: string;
  destinationAddress: string;
  requestedAt: string;
}

const exchange = process.env.RABBITMQ_MATCHING_EXCHANGE ?? "ride.matching";
const queue = process.env.RABBITMQ_MATCHING_QUEUE ?? "ride.matching.requests";
const retryQueue = process.env.RABBITMQ_MATCHING_RETRY_QUEUE ?? "ride.matching.retry";
const deadLetterQueue = process.env.RABBITMQ_MATCHING_DLQ ?? "ride.matching.dlq";
const retryDelay = Number(process.env.MATCHING_RETRY_DELAY_MS ?? 5000);
const maxRetries = Number(process.env.MATCHING_MAX_RETRIES ?? 5);

let connectionPromise: Promise<Connection> | undefined;

export async function getRabbitConnection(): Promise<Connection> {
  if (!connectionPromise) {
    connectionPromise = amqp.connect(process.env.RABBITMQ_URL ?? "amqp://localhost:5672");
    const connection = await connectionPromise;
    connection.on("close", () => { connectionPromise = undefined; });
    connection.on("error", (error) => console.error("RabbitMQ connection error", error));
  }
  return connectionPromise;
}

export async function setupMatchingTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(exchange, "direct", { durable: true });
  await channel.assertQueue(deadLetterQueue, { durable: true });
  await channel.assertQueue(retryQueue, {
    durable: true,
    arguments: {
      "x-message-ttl": retryDelay,
      "x-dead-letter-exchange": exchange,
      "x-dead-letter-routing-key": "match.request"
    }
  });
  await channel.assertQueue(queue, {
    durable: true,
    arguments: {
      "x-dead-letter-exchange": "",
      "x-dead-letter-routing-key": deadLetterQueue
    }
  });
  await channel.bindQueue(queue, exchange, "match.request");
}

export async function publishMatchRequest(
  channel: Channel,
  message: MatchRequestedMessage,
  retryCount = 0
): Promise<void> {
  const payload = Buffer.from(JSON.stringify(message));
  channel.publish(exchange, "match.request", payload, {
    persistent: true,
    contentType: "application/json",
    messageId: message.tripId,
    headers: { "x-retry-count": retryCount }
  });
}

export async function retryMessage(
  channel: Channel,
  message: ConsumeMessage,
  retryCount: number
): Promise<void> {
  if (retryCount >= maxRetries) {
    channel.nack(message, false, false);
    return;
  }

  channel.sendToQueue(retryQueue, message.content, {
    persistent: true,
    contentType: "application/json",
    messageId: message.properties.messageId,
    headers: { "x-retry-count": retryCount + 1 }
  });
  channel.ack(message);
}

export function getMatchingQueue(): string {
  return queue;
}

