"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  KeyRound,
  Phone,
  Plus,
  Stethoscope,
  User,
  UserCheck,
} from "lucide-react";
import { DoctorAvailabilityBadge } from "@/components/TokenStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  CheckInInfoResponse,
  CheckInSubmitResponse,
  PatientDto,
  VisitType,
} from "@/types/qms";

interface CheckInClientProps {
  qrKey: string;
}

const VISIT_TYPES: Array<{ value: VisitType; label: string }> = [
  { value: "WALK_IN", label: "Walk-in" },
  { value: "APPOINTMENT", label: "Appointment" },
  { value: "FOLLOW_UP", label: "Follow-up" },
];

const GENDERS = ["Male", "Female", "Other"];

export function CheckInClient({ qrKey }: CheckInClientProps) {
  const router = useRouter();
  const [info, setInfo] = useState<CheckInInfoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState("");
  const [lookupDone, setLookupDone] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [matchingPatients, setMatchingPatients] = useState<PatientDto[]>([]);

  const [selectedPatientId, setSelectedPatientId] = useState<string | undefined>(
    undefined,
  );
  const [isNewMemberFormOpen, setIsNewMemberFormOpen] = useState(false);

  const [fullName, setFullName] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState<string>("");
  const [visitType, setVisitType] = useState<VisitType>("WALK_IN");

  const [doctorId, setDoctorId] = useState("");
  const [pin, setPin] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchInfo = useCallback(async () => {
    try {
      const res = await fetch(`/api/checkin/${encodeURIComponent(qrKey)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Unable to load clinic check-in");
      }
      const typed = json as CheckInInfoResponse;
      setInfo(typed);
      setLoadError(null);
      if (typed.doctors.length === 1) {
        setDoctorId((prev) => prev || typed.doctors[0].id);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Invalid check-in link",
      );
    } finally {
      setLoading(false);
    }
  }, [qrKey]);

  useEffect(() => {
    void Promise.resolve().then(() => fetchInfo());
  }, [fetchInfo]);

  const handlePhoneLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      setSubmitError("Please enter a valid 10-digit mobile number.");
      return;
    }

    setLookupLoading(true);
    setSubmitError(null);
    try {
      const pinParam = pin.trim() ? `&pin=${encodeURIComponent(pin.trim())}` : "";
      const res = await fetch(
        `/api/checkin/${encodeURIComponent(qrKey)}?phone=${encodeURIComponent(digits)}${pinParam}`,
        { cache: "no-store" },
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Phone lookup failed");
      }
      const typed = json as CheckInInfoResponse;
      setInfo(typed);
      const matches = typed.matchingPatients ?? [];
      setMatchingPatients(matches);
      setLookupDone(true);
      if (matches.length === 0) {
        setSelectedPatientId(undefined);
        setIsNewMemberFormOpen(true);
      } else {
        setIsNewMemberFormOpen(false);
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Could not look up mobile number",
      );
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSelectExistingMember = (p: PatientDto) => {
    setSelectedPatientId(p.id);
    setFullName(p.fullName);
    setAge(p.age !== null && p.age !== undefined ? String(p.age) : "");
    setGender(p.gender ?? "");
    setIsNewMemberFormOpen(false);
    setSubmitError(null);
    setStep(2);
  };

  const handleStartNewMember = () => {
    setSelectedPatientId(undefined);
    setFullName("");
    setAge("");
    setGender("");
    setIsNewMemberFormOpen(true);
    setSubmitError(null);
  };

  const handleStep1Continue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setSubmitError("Please enter the patient's full name.");
      return;
    }
    setSubmitError(null);
    setStep(2);
  };

  const handleSubmitCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId) {
      setSubmitError("Please select a doctor.");
      return;
    }
    if (info?.qrRequirePin && pin.trim().length < 4) {
      setSubmitError("Please enter the 4-digit clinic daily PIN.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const parsedAge = age.trim() ? Number.parseInt(age.trim(), 10) : null;
      const res = await fetch(`/api/checkin/${encodeURIComponent(qrKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.replace(/\D/g, ""),
          patientId: selectedPatientId,
          fullName: fullName.trim(),
          age:
            parsedAge !== null && !Number.isNaN(parsedAge) ? parsedAge : null,
          gender: gender || null,
          doctorId,
          visitType,
          pin: info?.qrRequirePin ? pin.trim() : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Could not complete check-in");
      }
      const data = json as CheckInSubmitResponse;
      const target = data.trackUrl || `/track/${data.token.trackSecret}`;
      router.push(target);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to complete check-in",
      );
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] px-4 py-6">
        <div className="mx-auto max-w-md space-y-4">
          <Card className="rounded-lg border border-slate-200 bg-white py-0 ring-0">
            <CardContent className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-lg" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <Skeleton className="h-6 w-20 rounded-md" />
            </CardContent>
          </Card>
          <Card className="rounded-lg border border-slate-200 bg-white py-0 ring-0">
            <CardContent className="space-y-4 p-5">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3.5 w-64" />
              <div className="flex gap-2">
                <Skeleton className="h-10 flex-1 rounded-md" />
                <Skeleton className="h-10 w-24 rounded-md" />
              </div>
              <Skeleton className="h-28 w-full rounded-md" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (
    loadError ||
    !info ||
    info.status === "SUSPENDED" ||
    !info.qrEnabled ||
    !info.isQueueOpen
  ) {
    const title = loadError
      ? "Check-in link unavailable"
      : info?.status === "SUSPENDED"
        ? "Clinic portal temporarily unavailable"
        : !info?.qrEnabled
          ? "QR self check-in disabled"
          : "OPD queue is currently closed";

    const subtitle = loadError
      ? loadError
      : !info?.qrEnabled
        ? "This clinic has turned off mobile QR check-in. Please register directly at the reception desk."
        : "Online token registration is closed right now. Please visit the reception desk for assistance.";

    return (
      <div className="min-h-screen bg-[#f8fafc] px-4 py-10 flex items-center justify-center">
        <Card className="w-full max-w-md rounded-lg border border-slate-200 bg-white py-0 ring-0">
          <CardContent className="p-7 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-200">
              <AlertCircle className="h-6 w-6" />
            </div>
            {info?.clinicName && (
              <p className="text-xs font-semibold text-slate-500">
                {info.clinicName}
              </p>
            )}
            <h1 className="text-lg font-semibold text-[#0f172a]">{title}</h1>
            <p className="text-sm text-slate-600">{subtitle}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchInfo()}
              className="min-h-[44px] cursor-pointer border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Check again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f8fafc] pb-10">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0f172a] text-white">
              <Activity className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-[#0f172a]">
                {info.clinicName}
              </h1>
              <p className="text-xs text-slate-500">OPD self check-in</p>
            </div>
          </div>
          <Badge
            variant="outline"
            className="h-6 shrink-0 rounded-md border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-medium text-[#047857]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Queue open
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 pt-5 space-y-4">
        {/* Step Bar */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`min-h-[44px] rounded-md px-2 text-xs font-semibold transition cursor-pointer ${
              step === 1
                ? "bg-white text-[#0f172a] ring-1 ring-slate-200"
                : "text-slate-600 hover:text-[#0f172a]"
            }`}
          >
            1. Patient details
          </button>
          <div
            className={`flex min-h-[44px] items-center justify-center rounded-md px-2 text-xs font-semibold transition ${
              step === 2
                ? "bg-white text-[#0f172a] ring-1 ring-slate-200"
                : "text-slate-500"
            }`}
          >
            2. Select doctor
          </div>
        </div>

        {submitError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* STEP 1 */}
        {step === 1 && (
          <div className="space-y-4">
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardContent className="p-5">
                <form onSubmit={handlePhoneLookup} className="space-y-3">
                  <div>
                    <Label
                      htmlFor="checkin-phone"
                      className="text-sm font-semibold text-[#0f172a]"
                    >
                      Mobile number
                    </Label>
                    <p className="mt-1 text-xs text-slate-500">
                      Enter your 10-digit mobile number to look up existing family profiles or register.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <Input
                          id="checkin-phone"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel"
                          placeholder="9876543210"
                          value={phone}
                          onChange={(e) => {
                            setPhone(e.target.value);
                            if (lookupDone) {
                              setLookupDone(false);
                              setMatchingPatients([]);
                              setSelectedPatientId(undefined);
                            }
                          }}
                          className="min-h-[44px] rounded-lg border-slate-300 bg-white pl-10 pr-3 tabular-nums text-base text-[#0f172a] placeholder:text-slate-400 focus-visible:border-[#0e7490] focus-visible:ring-[#0e7490]/20"
                          required
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={lookupLoading}
                        className="min-h-[44px] shrink-0 cursor-pointer rounded-lg bg-[#0e7490] px-5 text-sm font-semibold text-white hover:bg-[#0c637b]"
                      >
                        {lookupLoading ? "Checking..." : "Lookup"}
                      </Button>
                    </div>
                  </div>
                </form>
              </CardContent>
            </Card>

            {!lookupDone && (
              <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0f172a]">
                      How check-in works
                    </h2>
                    <span className="tabular-nums text-xs font-medium text-slate-600">
                      {info.doctors.length}{" "}
                      {info.doctors.length === 1 ? "doctor" : "doctors"} active
                    </span>
                  </div>
                  <ol className="space-y-2.5 text-xs text-slate-600">
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 tabular-nums text-[11px] font-semibold text-[#0f172a]">
                        1
                      </span>
                      <span>
                        Enter your mobile number to pick an existing family profile or add a new patient.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 tabular-nums text-[11px] font-semibold text-[#0f172a]">
                        2
                      </span>
                      <span>
                        Select your doctor and check live waiting counts before confirming.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 tabular-nums text-[11px] font-semibold text-[#0f172a]">
                        3
                      </span>
                      <span>
                        Receive your digital token and follow your queue turn live on this phone.
                      </span>
                    </li>
                  </ol>
                </CardContent>
              </Card>
            )}

            {lookupDone && (
              <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
                <CardContent className="p-5 space-y-4">
                  {matchingPatients.length > 0 && (
                    <div className="space-y-2.5">
                      <h2 className="text-sm font-semibold text-[#0f172a]">
                        Matching family profiles (
                        <span className="tabular-nums">
                          {matchingPatients.length}
                        </span>
                        )
                      </h2>
                      <div className="space-y-2">
                        {matchingPatients.map((p) => {
                          const selected = selectedPatientId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectExistingMember(p)}
                              className={`flex min-h-[54px] w-full items-center justify-between gap-2 rounded-lg border p-3.5 text-left transition cursor-pointer ${
                                selected
                                  ? "border-[#0e7490] bg-cyan-50/50 ring-1 ring-[#0e7490]"
                                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                                  <UserCheck className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-[#0f172a]">
                                    {p.fullName}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-2.5 tabular-nums text-xs text-slate-500">
                                    {p.age !== null && <span>{p.age} yrs</span>}
                                    {p.gender && <span>{p.gender}</span>}
                                    <span>{p.uhid}</span>
                                  </div>
                                </div>
                              </div>
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            </button>
                          );
                        })}
                      </div>

                      {!isNewMemberFormOpen && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleStartNewMember}
                          className="min-h-[44px] w-full cursor-pointer gap-1.5 border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Plus className="h-4 w-4" />
                          New family member
                        </Button>
                      )}
                    </div>
                  )}

                  {isNewMemberFormOpen && (
                    <form onSubmit={handleStep1Continue} className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-[#0f172a]">
                          {matchingPatients.length > 0
                            ? "New family member"
                            : "Patient details"}
                        </h2>
                        {matchingPatients.length > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsNewMemberFormOpen(false)}
                            className="min-h-[36px] cursor-pointer px-2 text-xs font-medium text-slate-500 hover:text-[#0f172a]"
                          >
                            Cancel
                          </Button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="checkin-fullname"
                          className="text-xs font-semibold text-slate-700"
                        >
                          Full name *
                        </Label>
                        <div className="relative">
                          <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <Input
                            id="checkin-fullname"
                            type="text"
                            autoComplete="name"
                            placeholder="Patient's full name"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            className="min-h-[44px] rounded-lg border-slate-300 bg-white pl-10 pr-3 text-base text-[#0f172a] focus-visible:border-[#0e7490] focus-visible:ring-[#0e7490]/20"
                            required
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="checkin-age"
                            className="text-xs font-semibold text-slate-700"
                          >
                            Age (optional)
                          </Label>
                          <Input
                            id="checkin-age"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={120}
                            placeholder="Years"
                            value={age}
                            onChange={(e) => setAge(e.target.value)}
                            className="min-h-[44px] rounded-lg border-slate-300 bg-white px-3 tabular-nums text-base text-[#0f172a] focus-visible:border-[#0e7490] focus-visible:ring-[#0e7490]/20"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-xs font-semibold text-slate-700">
                            Gender (optional)
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {GENDERS.map((g) => (
                              <button
                                key={g}
                                type="button"
                                onClick={() =>
                                  setGender((prev) => (prev === g ? "" : g))
                                }
                                className={`min-h-[44px] rounded-lg border text-xs font-medium transition cursor-pointer ${
                                  gender === g
                                    ? "border-[#0e7490] bg-cyan-50 text-[#0e7490]"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                              >
                                {g}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-semibold text-slate-700">
                          Visit type
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          {VISIT_TYPES.map((vt) => (
                            <button
                              key={vt.value}
                              type="button"
                              onClick={() => setVisitType(vt.value)}
                              className={`min-h-[44px] rounded-lg border text-xs font-medium transition cursor-pointer ${
                                visitType === vt.value
                                  ? "border-[#0e7490] bg-cyan-50 text-[#0e7490]"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {vt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <Button
                        type="submit"
                        className="min-h-[44px] w-full cursor-pointer rounded-lg bg-[#0e7490] py-3 text-sm font-semibold text-white hover:bg-[#0c637b]"
                      >
                        Continue to doctor selection
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <form onSubmit={handleSubmitCheckIn} className="space-y-4">
            {/* Selected Patient Bar */}
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardContent className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Patient</p>
                  <p className="truncate text-sm font-semibold text-[#0f172a]">
                    {fullName}
                  </p>
                  <p className="tabular-nums text-xs text-slate-600">{phone}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStep(1)}
                  className="min-h-[36px] shrink-0 cursor-pointer gap-1 border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change
                </Button>
              </CardContent>
            </Card>

            {/* Visit Type */}
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardContent className="p-4 space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Visit type
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {VISIT_TYPES.map((vt) => (
                    <button
                      key={vt.value}
                      type="button"
                      onClick={() => setVisitType(vt.value)}
                      className={`min-h-[44px] rounded-lg border text-xs font-medium transition cursor-pointer ${
                        visitType === vt.value
                          ? "border-[#0e7490] bg-cyan-50 text-[#0e7490]"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {vt.label}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Doctor Picker */}
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardContent className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#0f172a]">
                  Select doctor
                </h2>

                {info.doctors.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No active doctors are available right now. Please ask reception.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {info.doctors.map((doc) => {
                      const selected = doctorId === doc.id;
                      const estMins = doc.waitingCount * doc.avgConsultMins;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => setDoctorId(doc.id)}
                          className={`flex min-h-[64px] w-full items-center justify-between gap-3 rounded-lg border p-3.5 text-left transition cursor-pointer ${
                            selected
                              ? "border-[#0e7490] bg-cyan-50/40 ring-1 ring-[#0e7490]"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <div
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                selected
                                  ? "bg-[#0e7490] text-white"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              <Stethoscope className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-[#0f172a]">
                                  {doc.displayName}
                                </span>
                                <DoctorAvailabilityBadge
                                  availability={doc.availability}
                                />
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                                <span>{doc.specialty}</span>
                                <span className="font-medium text-slate-700">
                                  {doc.roomNumber}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="tabular-nums text-xs font-semibold text-[#0f172a]">
                              {doc.waitingCount} waiting
                            </div>
                            <div className="mt-0.5 inline-flex items-center gap-1 tabular-nums text-[11px] text-slate-500">
                              <Clock className="h-3 w-3" />
                              {estMins > 0 ? `~${estMins} min` : "No wait"}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Optional Daily PIN */}
            {info.qrRequirePin && (
              <Card className="gap-0 rounded-lg border border-amber-200 bg-amber-50/70 py-0 ring-0">
                <CardContent className="p-4 space-y-2">
                  <Label
                    htmlFor="checkin-pin"
                    className="flex items-center gap-2 text-sm font-semibold text-amber-950"
                  >
                    <KeyRound className="h-4 w-4 text-amber-700" />
                    Clinic daily check-in PIN
                  </Label>
                  <p className="text-xs text-amber-800">
                    Enter the 4-digit PIN displayed at the reception desk.
                  </p>
                  <Input
                    id="checkin-pin"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="4-digit PIN"
                    value={pin}
                    onChange={(e) =>
                      setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    className="min-h-[48px] rounded-lg border-amber-300 bg-white px-4 py-2 text-center font-mono tabular-nums text-xl font-bold tracking-[0.4em] text-[#0f172a] focus-visible:border-[#0e7490] focus-visible:ring-[#0e7490]/20"
                    required
                  />
                </CardContent>
              </Card>
            )}

            <Button
              type="submit"
              disabled={submitting || !doctorId}
              className="min-h-[48px] w-full cursor-pointer gap-2 rounded-lg bg-[#0e7490] py-3 text-sm font-semibold text-white hover:bg-[#0c637b] disabled:bg-slate-200 disabled:text-slate-500"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? "Issuing token..."
                : info.qrAutoIssueToken
                  ? "Get my queue token"
                  : "Submit check-in request"}
            </Button>

            {!info.qrAutoIssueToken && (
              <p className="text-center text-xs text-slate-500">
                Your check-in will be reviewed at reception before your token is activated.
              </p>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
