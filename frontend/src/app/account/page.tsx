
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

type User = {
  id: string;
  name: string;
  email: string;
};

type AuthResponse = {
  success?: boolean;
  message?: string;
  data?: {
    user?: User;
  };
};

type AuthMode = "login" | "register";

export default function AccountPage() {
  const router = useRouter();

  const [mode, setMode] = useState<AuthMode>("register");
  const [user, setUser] = useState<User | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const response = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        const result: AuthResponse = await response.json();

        if (active && response.ok && result.success && result.data?.user) {
          setUser(result.data.user);
        }
      } catch {
        // An unauthenticated visitor can still use the account forms.
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSession();

    return () => {
      active = false;
    };
  }, []);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setName("");
    setPassword("");
    setMessage("");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) return;

    setError("");
    setMessage("");

    if (mode === "register") {
      if (name.trim().length < 2 || name.trim().length > 80) {
        setError("Name must contain between 2 and 80 characters.");
        return;
      }

      if (password.length < 12 || password.length > 128) {
        setError("Password must contain between 12 and 128 characters.");
        return;
      }

      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        setError("Password must contain at least one letter and one number.");
        return;
      }
    }

    try {
      setSubmitting(true);

      const response = await fetch(
        mode === "register" ? "/api/auth/register" : "/api/auth/login",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...(mode === "register" ? { name: name.trim() } : {}),
            email: email.trim(),
            password,
          }),
        },
      );

      const result: AuthResponse = await response.json();

      if (!response.ok || !result.success || !result.data?.user) {
        throw new Error(result.message || "Authentication failed.");
      }

      setUser(result.data.user);
      setPassword("");
      setMessage(
        mode === "register"
          ? "Your account has been created successfully."
          : "You are now logged in.",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete your request. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    if (submitting) return;

    setSubmitting(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });

      const result: AuthResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to log out.");
      }

      setUser(null);
      setEmail("");
      setPassword("");
      setName("");
      setMode("login");
      setMessage("You have been logged out successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to log out.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="account-page">
      <nav className="account-navbar">
        <Link href="/" className="brand">
          <span className="brand-mark">B</span>
          <span>
            brainstorm<span className="brand-space">space</span>
          </span>
        </Link>

        <Link href="/" className="account-home-link">
          Back to home
        </Link>
      </nav>

      <section className="account-content">
        <div className="account-intro">
          <span className="account-eyebrow">
            YOUR CREATIVE SPACE
          </span>
          <h1>
            Ideas are better
            <br />
            <span>when shared.</span>
          </h1>
          <p>
            Access your Brainstorm Space account and continue
            collaborating with your team.
          </p>
        </div>

        <div className="account-card">
          {loading ? (
            <div className="account-loading">
              Checking your session...
            </div>
          ) : user ? (
            <div className="account-profile">
              <div className="account-avatar">
                {user.name.charAt(0).toUpperCase()}
              </div>

              <span className="account-status">
                AUTHENTICATED ACCOUNT
              </span>

              <h2>Welcome, {user.name}</h2>
              <p className="account-email">{user.email}</p>

              {message && (
                <div className="account-message account-message-success">
                  {message}
                </div>
              )}

              {error && (
                <div className="account-message account-message-error">
                  {error}
                </div>
              )}

              <button
                type="button"
                className="account-submit"
                onClick={() => router.push("/")}
              >
                Continue to Brainstorm Space
              </button>

              <button
                type="button"
                className="account-logout"
                onClick={handleLogout}
                disabled={submitting}
              >
                {submitting ? "Logging out..." : "Log out"}
              </button>
            </div>
          ) : (
            <>
              <div className="account-tabs">
                <button
                  type="button"
                  className={mode === "login" ? "active" : ""}
                  onClick={() => switchMode("login")}
                >
                  Log in
                </button>

                <button
                  type="button"
                  className={mode === "register" ? "active" : ""}
                  onClick={() => switchMode("register")}
                >
                  Create account
                </button>
              </div>

              <div className="account-form-heading">
                <h2>
                  {mode === "login"
                    ? "Welcome back"
                    : "Create your account"}
                </h2>
                <p>
                  {mode === "login"
                    ? "Log in to access your account."
                    : "Join your team on Brainstorm Space."}
                </p>
              </div>

              {message && (
                <div className="account-message account-message-success">
                  {message}
                </div>
              )}

              {error && (
                <div
                  className="account-message account-message-error"
                  role="alert"
                >
                  {error}
                </div>
              )}

              <form className="account-form" onSubmit={handleSubmit}>
                {mode === "register" && (
                  <div className="account-field">
                    <label htmlFor="account-name">Full name</label>
                    <input
                      id="account-name"
                      type="text"
                      autoComplete="name"
                      placeholder="Enter your name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      minLength={2}
                      maxLength={80}
                      required
                    />
                  </div>
                )}

                <div className="account-field">
                  <label htmlFor="account-email">Email address</label>
                  <input
                    id="account-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    maxLength={254}
                    required
                  />
                </div>

                <div className="account-field">
                  <label htmlFor="account-password">Password</label>
                  <input
                    id="account-password"
                    type="password"
                    autoComplete={
                      mode === "login"
                        ? "current-password"
                        : "new-password"
                    }
                    placeholder={
                      mode === "login"
                        ? "Enter your password"
                        : "At least 12 characters"
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={mode === "register" ? 12 : 1}
                    maxLength={128}
                    required
                  />

                  {mode === "register" && (
                    <span className="account-field-hint">
                      Use at least 12 characters, including a letter and a number.
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  className="account-submit"
                  disabled={submitting}
                >
                  {submitting
                    ? "Please wait..."
                    : mode === "login"
                      ? "Log in to your account"
                      : "Create account"}
                </button>
              </form>

              <p className="account-switch">
                {mode === "login"
                  ? "New to Brainstorm Space?"
                  : "Already have an account?"}{" "}
                <button
                  type="button"
                  onClick={() =>
                    switchMode(mode === "login" ? "register" : "login")
                  }
                >
                  {mode === "login" ? "Create an account" : "Log in"}
                </button>
              </p>
            </>
          )}
        </div>
      </section>

      <footer className="account-footer">
        Brainstorm Space · Think together, create together.
      </footer>
    </main>
  );
}
