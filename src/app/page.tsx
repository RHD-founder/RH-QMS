"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Monitor, Stethoscope, Users } from "lucide-react";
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

const MODULES = [
  {
    icon: Building2,
    title: "Multi-tenant clinic isolation",
    desc: "Clinic-scoped authentication, role permissions, and isolated daily queue state per clinic slug.",
  },
  {
    icon: Users,
    title: "Reception desk intake",
    desc: "Family-aware mobile phone lookup, priority allocation, QR approvals, and live multi-doctor routing.",
  },
  {
    icon: Stethoscope,
    title: "Doctor chamber console",
    desc: "Chamber-scoped queue controls for calling next, recalling, holding, skipping, and undoing actions.",
  },
  {
    icon: Monitor,
    title: "Waiting room displays",
    desc: "Live-synchronized lobby boards with optional patient name masking and spoken token announcements.",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleClinicGo(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!cleaned) {
      setError("Enter a valid clinic identifier to continue.");
      return;
    }
    setError(null);
    router.push(`/c/${cleaned}/login`);
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden bg-background text-foreground">
      <header className="h-14 border-b border-border bg-card">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
              RH
            </div>
            <span className="text-sm font-semibold tracking-tight text-foreground">
              OPD QMS RH
            </span>
          </div>
          <span className="text-xs font-medium text-muted-foreground">
            RH Dynamics
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5">
            <Card className="border border-border bg-card py-0 ring-0 shadow-none">
              <CardHeader className="border-b border-border px-6 py-5">
                <CardTitle className="text-xl font-semibold tracking-tight text-foreground">
                  Clinic portal
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed text-muted-foreground">
                  Enter your clinic identifier to sign in to Administration,
                  Reception Desk, or Chamber Console.
                </CardDescription>
              </CardHeader>

              <CardContent className="p-6">
                <form onSubmit={handleClinicGo} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="clinic-slug"
                      className="text-xs font-semibold text-foreground"
                    >
                      Clinic identifier
                    </Label>
                    <div className="flex h-10 min-w-0 items-center rounded-lg border border-input bg-card px-3 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20">
                      <span className="shrink-0 text-xs font-medium text-muted-foreground select-none">
                        /c/
                      </span>
                      <Input
                        id="clinic-slug"
                        type="text"
                        autoFocus
                        value={slug}
                        onChange={(e) => {
                          setSlug(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="clinic-slug"
                        className="h-full border-0 bg-transparent px-1.5 py-0 text-sm shadow-none focus-visible:border-0 focus-visible:ring-0"
                      />
                      <span className="shrink-0 text-xs font-medium text-muted-foreground select-none">
                        /login
                      </span>
                    </div>
                    {error && (
                      <p className="text-xs font-medium text-destructive">
                        {error}
                      </p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    className="h-10 w-full bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    Open clinic portal
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <section className="lg:col-span-7">
            <div className="pb-3">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                Outpatient queue operations
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Paperless patient flow from check-in to consultation room.
              </p>
            </div>

            <div className="divide-y divide-border border-y border-border bg-card px-5">
              {MODULES.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-3.5 py-4">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-accent-clinical">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">
                        {item.title}
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-xs text-muted-foreground sm:px-6">
          <span>OPD QMS RH</span>
          <span>RH Dynamics</span>
        </div>
      </footer>
    </div>
  );
}
