import type { Server as HttpServer } from "http";
import { Server } from "socket.io";
import { attachTripNotificationConsumer } from "./trip-notifications";

export async function startTripRealtime(httpServer: HttpServer): Promise<{
  io: Server;
  close: () => Promise<void>;
}> {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN ?? "*" }
  });

  io.use((socket, next) => {
    const passengerId = String(
      socket.handshake.auth.passengerId ?? socket.handshake.query.passengerId ?? ""
    );
    if (!isUuid(passengerId)) {
      next(new Error("passengerId không hợp lệ"));
      return;
    }
    socket.data.passengerId = passengerId;
    next();
  });

  io.on("connection", (socket) => {
    socket.join(`passenger:${socket.data.passengerId}`);
  });

  const notificationChannel = await attachTripNotificationConsumer(io);
  return {
    io,
    close: async () => {
      await notificationChannel.close();
      await io.close();
    }
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
