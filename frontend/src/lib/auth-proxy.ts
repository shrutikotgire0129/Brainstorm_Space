import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "brainstorm_space_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

type AuthAction = "register" | "login" | "me" | "logout";

type AuthResponse = {
  success?: boolean;
  message?: string;
  data?: {
    user?: {
      id: string;
      name: string;
      email: string;
      role: "USER" | "SUPER_ADMIN" | "OPS_ADMIN" | "PEOPLE_ADMIN";
    };
    sessionToken?: string;
    expiresAt?: string;
  };
  errors?: unknown;
};

function getBackendConfiguration() {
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
  const origin = request.headers.get("origin");

  return origin !== null && origin === request.nextUrl.origin;
}

export async function handleAuthProxy(
  request: NextRequest,
  action: AuthAction,
): Promise<NextResponse> {
  const isPostRequest = action !== "me";

  if (isPostRequest && !isSameOrigin(request)) {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid request origin.",
      },
      { status: 403 },
    );
  }

  const configuration = getBackendConfiguration();

  if (!configuration) {
    return NextResponse.json(
      {
        success: false,
        message: "Authentication service is temporarily unavailable.",
      },
      { status: 503 },
    );
  }

  const headers = new Headers({
    "x-auth-proxy-secret": configuration.proxySecret,
    accept: "application/json",
  });

  const cookieHeader = request.headers.get("cookie");

  if (cookieHeader && (action === "me" || action === "logout")) {
    const sessionCookie = cookieHeader
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));

    if (sessionCookie) {
      headers.set("cookie", sessionCookie);
    }
  }

  let body: string | undefined;

  if (action === "register" || action === "login") {
    headers.set("content-type", "application/json");
    body = await request.text();
  }

  try {
    const backendResponse = await fetch(
      `${configuration.backendUrl}/api/auth/${action}`,
      {
        method: action === "me" ? "GET" : "POST",
        headers,
        body,
        cache: "no-store",
        redirect: "manual",
      },
    );

    let payload: AuthResponse;

    try {
      payload = await backendResponse.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid response from authentication service.",
        },
        { status: 502 },
      );
    }

    const sessionToken = payload.data?.sessionToken;

    // Never return the raw session token to the browser.
    if (payload.data) {
      delete payload.data.sessionToken;
    }

    if ((action === "register" || action === "login") && backendResponse.ok) {
      if (
        typeof sessionToken !== "string" ||
        !/^[A-Za-z0-9_-]{40,128}$/.test(sessionToken)
      ) {
        const response = NextResponse.json(
          {
            success: false,
            message: "Unable to establish an authenticated session.",
          },
          { status: 502 },
        );

        response.cookies.set({
          name: SESSION_COOKIE_NAME,
          value: "",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });

        return response;
      }

      const response = NextResponse.json(payload, {
        status: backendResponse.status,
      });

      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: sessionToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE,
      });

      return response;
    }

    const response = NextResponse.json(payload, {
      status: backendResponse.status,
    });

    if (action === "logout") {
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  } catch {
    const response = NextResponse.json(
      {
        success: false,
        message: "Unable to reach the authentication service.",
      },
      { status: 502 },
    );

    if (action === "logout") {
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  }
}
