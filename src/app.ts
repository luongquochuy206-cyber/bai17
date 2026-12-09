import express, { type NextFunction, type Request, type Response } from "express";
import { ApiError, getIdentity } from "./auth";
import { prisma } from "./prisma";
import { publishPendingMatchRequests } from "./matching/publisher";
import {
  createTrip,
  getAvailableDrivers,
  getPassengerTrips,
  getTrip,
  updateTrip
} from "./trips/trip.service";

export const app = express();
app.use(express.json());

app.get("/health", (_request, response) => response.json({ status: "ok" }));

app.post("/trips", asyncHandler(async (request, response) => {
  const identity = getIdentity(request);
  const trip = await createTrip(prisma, request.body, identity);
  try {
    await publishPendingMatchRequests(prisma);
  } catch (error) {
    console.error(`Trip ${trip.id} persisted; matching request will be retried by worker`, error);
  }
  response.status(201).json(trip);
}));

app.get("/trips/:id", asyncHandler(async (request, response) => {
  const trip = await getTrip(prisma, request.params.id, getIdentity(request));
  response.json(trip);
}));

app.get("/users/:userId/trips", asyncHandler(async (request, response) => {
  const trips = await getPassengerTrips(
    prisma,
    request.params.userId,
    getIdentity(request)
  );
  response.json(trips);
}));

app.patch("/trips/:id", asyncHandler(async (request, response) => {
  const trip = await updateTrip(
    prisma,
    request.params.id,
    request.body,
    getIdentity(request)
  );
  response.json(trip);
}));

app.get("/drivers/available", asyncHandler(async (_request, response) => {
  response.json(await getAvailableDrivers(prisma));
}));

app.use((_request, response) => {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy endpoint" } });
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  if (error instanceof ApiError) {
    response.status(error.statusCode).json({
      error: { code: error.code, message: error.message }
    });
    return;
  }

  if (error instanceof SyntaxError) {
    response.status(400).json({ error: { code: "INVALID_JSON", message: "JSON không hợp lệ" } });
    return;
  }

  console.error(error);
  response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Lỗi máy chủ" } });
});

function asyncHandler(
  handler: (request: Request, response: Response) => Promise<void>
) {
  return (request: Request, response: Response, next: NextFunction) => {
    handler(request, response).catch(next);
  };
}
