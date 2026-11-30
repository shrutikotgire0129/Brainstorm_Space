import { NextRequest } from "next/server";
import { handleAdminProxy } from "@/lib/admin-proxy";

type RouteContext = {
  params: Promise<{ userId: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { userId } = await context.params;

  if (!userId || userId.length > 128) {
    return Response.json(
      {
        success: false,
        message: "Invalid user ID.",
      },
      { status: 400 },
    );
  }

  return handleAdminProxy(
    request,
    `/users/${encodeURIComponent(userId)}/status`,
    "PATCH",
  );
}
