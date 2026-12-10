import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "brainstorm_space_session";

type RouteContext = {
  params: Promise<{
    departmentSlug: string;
    path: string[];
  }>;
};

const ALLOWED_METHODS = ["GET", "POST", "PATCH", "DELETE"] as const;

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function isAllowedPath(departmentSlug: string, path: string[]): boolean {
  const collectionPaths = [
    "announcements",
    "resources",
    "design-reviews",
    "campaigns",
    "content",
    "leads",
  ];

  const singlePaths = [...collectionPaths, "analytics"];

  if (path.length === 1) {
    return (
      singlePaths.includes(path[0]) ||
      (departmentSlug === "people" && path[0] === "people-overview")
    );
  }

  if (path.length === 2) {
    return (
      collectionPaths.includes(path[0]) &&
      /^[A-Za-z0-9_-]{1,128}$/.test(path[1])
    );
  }

  return false;
}

async function proxyDepartmentRequest(
  request: NextRequest,
  context: RouteContext,
) {
  const method = request.method;

  if (!ALLOWED_METHODS.includes(method as (typeof ALLOWED_METHODS)[number])) {
    return jsonError("Method not allowed.", 405);
  }

  if (
    method !== "GET" &&
    request.headers.get("origin") !== request.nextUrl.origin
  ) {
    return jsonError("Invalid request origin.", 403);
  }

  const { departmentSlug, path } = await context.params;

  if (!/^[a-z0-9-]{1,80}$/.test(departmentSlug)) {
    return jsonError("Invalid department.", 400);
  }

  if (!Array.isArray(path) || !isAllowedPath(departmentSlug, path)) {
    return jsonError("Invalid management endpoint.", 400);
  }

  // The People overview is strictly read-only.
  if (path[0] === "people-overview" && method !== "GET") {
    return jsonError("Method not allowed.", 405);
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

  let body: string | undefined;

  if (method === "POST" || method === "PATCH") {
    body = await request.text();

    if (body.length > 64_000) {
      return jsonError("Request body is too large.", 413);
    }
  }

  const endpoint = [
    "departments",
    encodeURIComponent(departmentSlug),
    ...path.map((segment) => encodeURIComponent(segment)),
  ].join("/");

  try {
    const backendResponse = await fetch(
      `${backendUrl}/api/management/${endpoint}`,
      {
        method,
        headers: {
          "x-auth-proxy-secret": proxySecret,
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
          accept: "application/json",
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body } : {}),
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

export async function GET(request: NextRequest, context: RouteContext) {
  return proxyDepartmentRequest(request, context);
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxyDepartmentRequest(request, context);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  return proxyDepartmentRequest(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return proxyDepartmentRequest(request, context);
}
