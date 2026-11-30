import { NextRequest } from "next/server";
import { handleAdminProxy } from "@/lib/admin-proxy";

type RouteContext = {
  params: Promise<{ roomId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const { roomId } = await context.params;

  if (!roomId || roomId.length > 128) {
    return Response.json(
      { success: false, message: "Invalid room ID." },
      { status: 400 },
    );
  }

  return handleAdminProxy(request, `/rooms/${encodeURIComponent(roomId)}`);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { roomId } = await context.params;

  if (!roomId || roomId.length > 128) {
    return Response.json(
      { success: false, message: "Invalid room ID." },
      { status: 400 },
    );
  }

  return handleAdminProxy(
    request,
    `/rooms/${encodeURIComponent(roomId)}`,
    "DELETE",
  );
}
