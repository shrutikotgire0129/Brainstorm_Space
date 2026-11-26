import { NextRequest } from "next/server";
import { handleAuthProxy } from "@/lib/auth-proxy";


export async function POST(request: NextRequest) {
  return handleAuthProxy(request, "register");
}
