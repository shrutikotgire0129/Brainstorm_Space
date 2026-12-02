import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "brainstorm_space_session";

type RouteContext = {
  params: Promise<{
    departmentSlug: string;
  }>;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { departmentSlug } = await context.params;

  if (!/^[a-z0-9-]{1,80}$/.test(departmentSlug)) {
    return jsonError("Invalid department.", 400);
  }

  const backendUrl = (
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"
  ).replace(/\/+$/, "");

  const proxySecret = process.env.AUTH_PROXY_SECRET;

  if (!proxySecret) {
    return jsonError("Management service is temporarily unavailable.", 503);
  }

  const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!cookie) {
    return jsonError("Authentication required.", 401);
  }

  if (!/^[A-Za-z0-9_-]{40,128}$/.test(cookie)) {
    return jsonError("Invalid session.", 401);
  }

  try {
    const backendResponse = await fetch(
      `${backendUrl}/api/management/departments/${encodeURIComponent(departmentSlug)}`,
      {
        method: "GET",
        headers: {
          "x-auth-proxy-secret": proxySecret,
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
          accept: "application/json",
        },
        cache: "no-store",
        redirect: "manual",
      },
    );

    const payload: unknown = await backendResponse.json();

    return NextResponse.json(payload, {
      status: backendResponse.status,
    });
  } catch {
    return jsonError("Unable to reach the management service.", 502);
  }
}
