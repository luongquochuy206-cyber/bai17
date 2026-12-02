import { app } from "./app";
import { prisma } from "./prisma";

const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, () => {
  console.log(`Trip API listening on http://localhost:${port}`);
});

async function shutdown(): Promise<void> {
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
