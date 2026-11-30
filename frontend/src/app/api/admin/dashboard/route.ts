import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "brainstorm_space_session";

export async function GET(request: NextRequest) {
  const backendUrl = (
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"
  ).replace(/\/+$/, "");

  const proxySecret = process.env.AUTH_PROXY_SECRET;

  if (!proxySecret) {
    return NextResponse.json(
      {
        success: false,
        message: "Admin service is temporarily unavailable.",
      },
      { status: 503 },
    );
  }

  const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!cookie) {
    return NextResponse.json(
      {
        success: false,
        message: "Authentication required.",
      },
      { status: 401 },
    );
  }

  if (!/^[A-Za-z0-9_-]{40,128}$/.test(cookie)) {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid session.",
      },
      { status: 401 },
    );
  }

  try {
    const backendResponse = await fetch(`${backendUrl}/api/admin/dashboard`, {
      method: "GET",
      headers: {
        "x-auth-proxy-secret": proxySecret,
        cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        accept: "application/json",
      },
      cache: "no-store",
      redirect: "manual",
    });

    const payload: unknown = await backendResponse.json();

    return NextResponse.json(payload, {
      status: backendResponse.status,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Unable to reach the admin service.",
      },
      { status: 502 },
    );
  }
}
