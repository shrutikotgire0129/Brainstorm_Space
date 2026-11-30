import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "brainstorm_space_session";
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,128}$/;

type AdminMethod = "GET" | "POST" | "PATCH" | "DELETE";

function getConfiguration() {
  const backendUrl = (
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"
  ).replace(/\/+$/, "");

  const proxySecret = process.env.AUTH_PROXY_SECRET;

  if (!proxySecret) {
    return null;
  }

  return { backendUrl, proxySecret };
}

function isSameOrigin(request: NextRequest): boolean {
  return request.headers.get("origin") === request.nextUrl.origin;
}

function getSessionCookie(request: NextRequest): string | null {
  const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!cookie || !SESSION_TOKEN_PATTERN.test(cookie)) {
    return null;
  }

  return cookie;
}

export async function handleAdminProxy(
  request: NextRequest,
  path: string,
  method: AdminMethod = "GET",
): Promise<NextResponse> {
  if (method !== "GET" && !isSameOrigin(request)) {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid request origin.",
      },
      { status: 403 },
    );
  }

  const configuration = getConfiguration();

  if (!configuration) {
    return NextResponse.json(
      {
        success: false,
        message: "Admin service is temporarily unavailable.",
      },
      { status: 503 },
    );
  }

  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    return NextResponse.json(
      {
        success: false,
        message: "Authentication required.",
      },
      { status: 401 },
    );
  }

  const headers = new Headers({
    "x-auth-proxy-secret": configuration.proxySecret,
    cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}`,
    accept: "application/json",
  });

  let body: string | undefined;

  if (method === "PATCH" || method === "POST") {
    const requestBody = await request.text();

    if (method === "PATCH" && !requestBody) {
      return NextResponse.json(
        {
          success: false,
          message: "Request body is required.",
        },
        { status: 400 },
      );
    }

    if (requestBody) {
      headers.set("content-type", "application/json");
      body = requestBody;
    }
  }

  const query = request.nextUrl.search;

  try {
    const backendResponse = await fetch(
      `${configuration.backendUrl}/api/admin${path}${query}`,
      {
        method,
        headers,
        body,
        cache: "no-store",
        redirect: "manual",
      },
    );

    let payload: unknown;

    try {
      payload = await backendResponse.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid response from admin service.",
        },
        {
          status: 502,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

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
      {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
