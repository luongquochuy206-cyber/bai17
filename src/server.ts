import { createServer } from "http";
import { app } from "./app";
import { prisma } from "./prisma";
import { startTripRealtime } from "./realtime/socket";

const port = Number(process.env.PORT ?? 3000);
const httpServer = createServer(app);
let closeRealtime = async (): Promise<void> => {};

httpServer.listen(port, () => {
  console.log(`Trip API listening on http://localhost:${port}`);
});

void startTripRealtime(httpServer)
  .then((realtime) => {
    closeRealtime = realtime.close;
    console.log("Trip realtime notifications enabled");
  })
  .catch((error: unknown) => {
    console.error("Trip realtime notifications unavailable", error);
  });

async function shutdown(): Promise<void> {
  await closeRealtime();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
