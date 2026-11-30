import { NextRequest } from "next/server";
import { handleAdminProxy } from "@/lib/admin-proxy";

export async function GET(request: NextRequest) {
  return handleAdminProxy(request, "/users");
}
