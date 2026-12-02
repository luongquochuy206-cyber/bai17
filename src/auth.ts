import type { Request } from "express";

export type DevRole = "passenger" | "driver" | "system" | "admin";

export interface DevIdentity {
  id: string;
  role: DevRole;
}

export function getIdentity(request: Request): DevIdentity {
  const id = request.header("x-user-id");
  const role = request.header("x-user-role") as DevRole | undefined;
  const allowedRoles: DevRole[] = ["passenger", "driver", "system", "admin"];

  if (!id || !role || !allowedRoles.includes(role)) {
    throw new ApiError(401, "UNAUTHENTICATED", "Thiếu hoặc sai X-User-Id/X-User-Role");
  }

  return { id, role };
}

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}
