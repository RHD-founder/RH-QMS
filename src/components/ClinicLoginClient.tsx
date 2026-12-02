"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LoginResponse, UserRole } from "@/types/qms";

interface ClinicLoginClientProps {
  clinic: {
    slug: string;
    name: string;
    address: string | null;
    phone: string | null;
    status: "TRIAL" | "ACTIVE" | "SUSPENDED";
  };
}

const ROLE_REDIRECT: Record<UserRole, (slug: string) => string> = {
  CLINIC_ADMIN: (s) => `/c/${s}/admin`,
  RECEPTION: (s) => `/c/${s}/reception`,
  DOCTOR: (s) => `/c/${s}/doctor`,
};

export function ClinicLoginClient({ clinic }: ClinicLoginClientProps) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter both username and password to continue.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicSlug: clinic.slug,
          username: username.trim(),
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Invalid clinic credentials.");
        setSubmitting(false);
        return;
      }

      const payload = data as LoginResponse;
      const target =
        payload.redirectTo || ROLE_REDIRECT[payload.user.role](clinic.slug);
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center bg-background px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Clinic gateway
          </Link>
          <Badge variant="outline" className="rounded-md bg-card text-xs font-medium text-muted-foreground">
            /{clinic.slug}
          </Badge>
        </div>

        <Card className="border border-border bg-card py-0 ring-0 shadow-none">
          <CardHeader className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold tracking-tight text-primary-foreground">
                RH
              </div>
              <div className="min-w-0">
                <CardTitle className="truncate text-lg font-semibold tracking-tight text-foreground">
                  {clinic.name}
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  OPD QMS RH staff and clinician sign-in
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-6">
            {clinic.status === "SUSPENDED" ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-700" />
                  Clinic access suspended
                </div>
                <p className="mt-1 text-xs leading-relaxed text-rose-800">
                  This clinic account is currently suspended. Contact your RH
                  Dynamics administrator to restore access.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                  >
                    {error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label
                    htmlFor="login-username"
                    className="text-xs font-semibold text-foreground"
                  >
                    Username
                  </Label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="login-username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      autoFocus
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter username"
                      className="h-10 bg-card pl-9 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="login-password"
                    className="text-xs font-semibold text-foreground"
                  >
                    Password
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="login-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="h-10 bg-card pl-9 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={submitting}
                  size="lg"
                  className="h-10 w-full bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {submitting ? "Signing in..." : "Sign in"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
