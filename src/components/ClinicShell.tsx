"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  ExternalLink,
  LogOut,
  Menu,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Stethoscope,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export type ShellRole = "CLINIC_ADMIN" | "RECEPTION" | "DOCTOR";
export type AdminNavTab =
  | "analytics"
  | "patients"
  | "doctors"
  | "staff"
  | "displays"
  | "settings";

interface ClinicShellProps {
  clinicSlug: string;
  clinicName: string;
  userName: string;
  userRole: ShellRole;
  activeSection: "admin" | "reception" | "doctor";
  adminTab?: AdminNavTab;
  onAdminTabChange?: (tab: AdminNavTab) => void;
  defaultDisplayKey?: string | null;
  isQueueOpen?: boolean;
  streamStatus?: "connecting" | "live" | "reconnecting";
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<ShellRole, string> = {
  CLINIC_ADMIN: "Clinic Admin",
  RECEPTION: "Reception",
  DOCTOR: "Doctor",
};

const SECTION_TITLES: Record<"admin" | "reception" | "doctor", string> = {
  admin: "Administration",
  reception: "Reception Desk",
  doctor: "Chamber Console",
};

const ADMIN_TAB_TITLES: Record<AdminNavTab, string> = {
  analytics: "Overview & Analytics",
  patients: "Patients & Visits",
  doctors: "Doctors & Chambers",
  staff: "Staff & RBAC",
  displays: "TV Displays",
  settings: "Clinic Settings",
};

const SIDEBAR_STORAGE_KEY = "opd_qms_sidebar_collapsed";
const SIDEBAR_EVENT = "opd-sidebar-toggle";

function subscribeSidebar(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(SIDEBAR_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SIDEBAR_EVENT, callback);
  };
}

function getSidebarSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getSidebarServerSnapshot(): boolean {
  return false;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "OP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ClinicShell({
  clinicSlug,
  clinicName,
  userName,
  userRole,
  activeSection,
  adminTab = "analytics",
  onAdminTabChange,
  defaultDisplayKey,
  isQueueOpen,
  streamStatus,
  rightSlot,
  children,
}: ClinicShellProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    getSidebarServerSnapshot,
  );

  function toggleCollapsed() {
    try {
      const next = !getSidebarSnapshot();
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      window.dispatchEvent(new Event(SIDEBAR_EVENT));
    } catch {
      // Ignore storage access errors
    }
  }

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push(`/c/${clinicSlug}/login`);
      router.refresh();
    }
  }

  const adminNavItems: Array<{
    id: AdminNavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "analytics", label: "Overview", icon: BarChart3 },
    { id: "patients", label: "Patients", icon: Users },
    { id: "doctors", label: "Doctors & Chambers", icon: Stethoscope },
    { id: "staff", label: "Staff & RBAC", icon: Shield },
    { id: "displays", label: "TV Displays", icon: Monitor },
    { id: "settings", label: "Clinic Settings", icon: Settings },
  ];

  const breadcrumbSuffix =
    activeSection === "admin"
      ? ADMIN_TAB_TITLES[adminTab]
      : SECTION_TITLES[activeSection];

  const renderSidebar = (isCompact: boolean) => {
    const navItemClass = (isActive: boolean) =>
      `flex w-full items-center ${
        isCompact ? "justify-center px-2" : "gap-2.5 px-2.5"
      } rounded-md py-2 text-left text-xs transition-colors ${
        isActive
          ? "border-l-2 border-accent-clinical bg-cyan-50/75 font-semibold text-primary"
          : "border-l-2 border-transparent font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
      }`;

    const sectionHeading = (title: string) =>
      !isCompact ? (
        <div className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">
          {title}
        </div>
      ) : null;

    return (
      <div className="flex h-full flex-col bg-card">
        <div
          className={`flex h-14 items-center border-b border-border ${
            isCompact ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <Link
            href="/"
            title="OPD QMS RH"
            className="flex items-center gap-2.5"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
              RH
            </div>
            {!isCompact && (
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                OPD QMS RH
              </span>
            )}
          </Link>
          {!isCompact && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={toggleCollapsed}
                className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setMobileNavOpen(false)}
                className="lg:hidden"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {!isCompact && (
          <div className="border-b border-border px-4 py-3">
            <div className="truncate text-xs font-semibold text-foreground">
              {clinicName}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="truncate">/{clinicSlug}</span>
              {typeof isQueueOpen === "boolean" && (
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    isQueueOpen ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {isQueueOpen ? "Open" : "Paused"}
                </span>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
          {userRole === "CLINIC_ADMIN" && (
            <>
              {sectionHeading("Administration")}
              {adminNavItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeSection === "admin" && adminTab === item.id;
                if (activeSection === "admin" && onAdminTabChange) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => {
                        onAdminTabChange(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={navItemClass(isActive)}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? "text-accent-clinical"
                            : "text-muted-foreground"
                        }`}
                      />
                      {!isCompact && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </button>
                  );
                }
                return (
                  <Link
                    key={item.id}
                    href={`/c/${clinicSlug}/admin?tab=${item.id}`}
                    title={item.label}
                    onClick={() => setMobileNavOpen(false)}
                    className={navItemClass(isActive)}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive
                          ? "text-accent-clinical"
                          : "text-muted-foreground"
                      }`}
                    />
                    {!isCompact && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </Link>
                );
              })}

              <Separator className="my-2.5" />

              {sectionHeading("Operations")}
              <Link
                href={`/c/${clinicSlug}/reception`}
                title="Reception Desk"
                onClick={() => setMobileNavOpen(false)}
                className={navItemClass(activeSection === "reception")}
              >
                <ClipboardList
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === "reception"
                      ? "text-accent-clinical"
                      : "text-muted-foreground"
                  }`}
                />
                {!isCompact && <span>Reception Desk</span>}
              </Link>
              {defaultDisplayKey && (
                <Link
                  href={`/display/${defaultDisplayKey}`}
                  target="_blank"
                  title="Waiting Room TV"
                  className={navItemClass(false)}
                >
                  <Monitor className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {!isCompact && (
                    <>
                      <span className="flex-1 truncate">Waiting Room TV</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                    </>
                  )}
                </Link>
              )}
            </>
          )}

          {userRole === "RECEPTION" && (
            <>
              {sectionHeading("Queue Operations")}
              <Link
                href={`/c/${clinicSlug}/reception`}
                title="Queue Desk"
                onClick={() => setMobileNavOpen(false)}
                className={navItemClass(activeSection === "reception")}
              >
                <ClipboardList
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === "reception"
                      ? "text-accent-clinical"
                      : "text-muted-foreground"
                  }`}
                />
                {!isCompact && <span>Queue Desk</span>}
              </Link>

              {defaultDisplayKey && (
                <>
                  <Separator className="my-2.5" />
                  {sectionHeading("Clinic Screens")}
                  <Link
                    href={`/display/${defaultDisplayKey}`}
                    target="_blank"
                    title="Waiting Room TV"
                    className={navItemClass(false)}
                  >
                    <Monitor className="h-4 w-4 shrink-0 text-muted-foreground" />
                    {!isCompact && (
                      <>
                        <span className="flex-1 truncate">
                          Waiting Room TV
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                      </>
                    )}
                  </Link>
                </>
              )}
            </>
          )}

          {userRole === "DOCTOR" && (
            <>
              {sectionHeading("Consultation")}
              <Link
                href={`/c/${clinicSlug}/doctor`}
                title="My Chamber"
                onClick={() => setMobileNavOpen(false)}
                className={navItemClass(activeSection === "doctor")}
              >
                <Stethoscope
                  className={`h-4 w-4 shrink-0 ${
                    activeSection === "doctor"
                      ? "text-accent-clinical"
                      : "text-muted-foreground"
                  }`}
                />
                {!isCompact && <span>My Chamber</span>}
              </Link>
            </>
          )}
        </nav>

        <div className="space-y-2 border-t border-border p-3">
          <div
            className={`flex items-center ${
              isCompact ? "justify-center" : "gap-2.5"
            }`}
          >
            <div
              title={`${userName} (${ROLE_LABELS[userRole]})`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-xs font-semibold text-foreground"
            >
              {getInitials(userName)}
            </div>
            {!isCompact && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-foreground">
                  {userName}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {ROLE_LABELS[userRole]}
                </div>
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size={isCompact ? "icon-sm" : "sm"}
            title="Sign out"
            aria-label="Sign out"
            onClick={handleLogout}
            disabled={signingOut}
            className={
              isCompact
                ? "w-full justify-center"
                : "w-full justify-center text-xs"
            }
          >
            <LogOut className="h-3.5 w-3.5" />
            {!isCompact && (signingOut ? "Signing out..." : "Sign out")}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex overflow-x-hidden bg-background text-foreground">
      <aside
        className={`no-print hidden shrink-0 border-r border-border bg-card transition-[width] duration-200 lg:block ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(collapsed)}</div>
      </aside>

      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-border bg-card">
            {renderSidebar(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 h-14 border-b border-border bg-card">
          <div className="flex h-full items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={toggleCollapsed}
                className="hidden text-foreground lg:inline-flex"
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </Button>
              <nav
                aria-label="Breadcrumb"
                className="flex min-w-0 items-center gap-1.5 text-xs"
              >
                <span className="truncate font-semibold text-foreground">
                  {clinicName}
                </span>
                <span className="text-muted-foreground/50">/</span>
                <span className="truncate font-medium text-muted-foreground">
                  {breadcrumbSuffix}
                </span>
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {streamStatus === "reconnecting" && (
                <Badge
                  variant="outline"
                  className="h-7 gap-1.5 rounded-md border-amber-300 bg-amber-50 px-2.5 text-xs font-medium text-amber-800"
                >
                  Reconnecting...
                </Badge>
              )}

              {rightSlot}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
