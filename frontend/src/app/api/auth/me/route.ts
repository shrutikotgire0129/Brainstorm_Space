import { NextRequest } from "next/server";
import { handleAuthProxy } from "@/lib/auth-proxy";


export async function GET(request: NextRequest) {
  return handleAuthProxy(request, "me");
}
