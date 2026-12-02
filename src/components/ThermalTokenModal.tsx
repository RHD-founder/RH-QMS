"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatClinicDateTime } from "@/lib/db/date";
import type { QueueTokenDto } from "@/types/qms";

interface ThermalTokenModalProps {
  token: QueueTokenDto | null;
  clinicName: string;
  clinicPhone?: string | null;
  clinicAddress?: string | null;
  timezone: string;
  autoPrint?: boolean;
  onClose: () => void;
}

type RollWidth = "80" | "58";

const ROLL_WIDTH_STORAGE_KEY = "opd_qms_thermal_width";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSlipTime(iso: string, timezone: string): string {
  return formatClinicDateTime(iso, timezone, true) || iso;
}

export function ThermalTokenModal({
  token,
  clinicName,
  clinicPhone,
  clinicAddress,
  timezone,
  autoPrint = false,
  onClose,
}: ThermalTokenModalProps) {
  const [rollWidth, setRollWidth] = useState<RollWidth>(() => {
    if (typeof window === "undefined") return "80";
    try {
      return window.localStorage.getItem(ROLL_WIDTH_STORAGE_KEY) === "58"
        ? "58"
        : "80";
    } catch {
      return "80";
    }
  });
  const [qrState, setQrState] = useState<{
    tokenId: string;
    dataUrl: string;
    trackUrl: string;
  } | null>(null);
  const autoPrintedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const trackUrl = `${origin}/track/${token.trackSecret}`;

    let cancelled = false;
    QRCode.toDataURL(trackUrl, {
      width: 240,
      margin: 1,
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) {
          setQrState({ tokenId: token.id, dataUrl, trackUrl });
        }
      })
      .catch(() => {
        // Ignore QR generation error
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const activeQr =
    token && qrState?.tokenId === token.id ? qrState : null;

  const handlePrintThermal = useCallback(
    (targetToken: QueueTokenDto, qrDataUrl: string | undefined) => {
      const pageMm = rollWidth === "58" ? 58 : 80;
      const bodyMm = rollWidth === "58" ? 52 : 72;
      const issuedLabel = formatSlipTime(targetToken.createdAt, timezone);
      const visitLabel = targetToken.visitType.replace("_", " ");
      const sourceLabel = targetToken.source === "QR_SELF" ? "QR Self" : "Reception";

      const safeQrUrl =
        qrDataUrl && qrDataUrl.startsWith("data:image/png;base64,")
          ? qrDataUrl
          : undefined;

      const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Token ${escapeHtml(targetToken.tokenCode)}</title>
<style>
  @page {
    size: ${pageMm}mm auto;
    margin: 2mm;
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  body {
    width: ${bodyMm}mm;
    margin: 0 auto;
    padding: 2mm 1mm 4mm;
    background: #fff;
    color: #000;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    font-size: ${rollWidth === "58" ? "11px" : "12px"};
    line-height: 1.35;
  }
  .center { text-align: center; }
  .clinic { font-size: ${rollWidth === "58" ? "13px" : "15px"}; font-weight: 800; letter-spacing: -0.01em; }
  .muted { font-size: 10px; color: #222; }
  .dash { border-top: 1px dashed #000; margin: 6px 0; }
  .token-label { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 2px; }
  .token {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: ${rollWidth === "58" ? "34px" : "42px"};
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.05;
    margin: 2px 0 4px;
  }
  .urgent {
    display: inline-block;
    background: #000;
    color: #fff;
    font-size: 10px;
    font-weight: 800;
    padding: 2px 8px;
    border-radius: 3px;
    margin-bottom: 4px;
    letter-spacing: 0.06em;
  }
  .room-box {
    border: 1.5px solid #000;
    border-radius: 4px;
    padding: 4px 6px;
    margin: 4px 0;
    font-weight: 700;
    font-size: ${rollWidth === "58" ? "12px" : "14px"};
  }
  .meta { width: 100%; border-collapse: collapse; margin: 4px 0; }
  .meta td { padding: 2px 0; vertical-align: top; font-size: ${rollWidth === "58" ? "10.5px" : "11.5px"}; }
  .meta td.lbl { color: #333; width: 34%; }
  .meta td.val { font-weight: 600; text-align: right; word-break: break-word; }
  .qr { display: block; width: ${rollWidth === "58" ? "88px" : "104px"}; height: ${rollWidth === "58" ? "88px" : "104px"}; margin: 5px auto 3px; }
  .foot { font-size: 10px; text-align: center; margin-top: 4px; }
</style>
</head>
<body>
  <div class="center">
    <div class="clinic">${escapeHtml(clinicName)}</div>
    ${clinicAddress ? `<div class="muted">${escapeHtml(clinicAddress)}</div>` : ""}
    ${clinicPhone ? `<div class="muted">${escapeHtml(clinicPhone)}</div>` : ""}
  </div>
  <div class="dash"></div>
  <div class="center">
    <div class="token-label">OPD Token Number</div>
    <div class="token">${escapeHtml(targetToken.tokenCode)}</div>
    ${targetToken.priority === "URGENT" ? `<div class="urgent">URGENT PRIORITY</div>` : ""}
    <div class="room-box">${escapeHtml(targetToken.doctor.roomNumber)}</div>
  </div>
  <table class="meta">
    <tr><td class="lbl">Doctor</td><td class="val">${escapeHtml(targetToken.doctor.displayName)}</td></tr>
    <tr><td class="lbl">Patient</td><td class="val">${escapeHtml(targetToken.patient.fullName)}</td></tr>
    <tr><td class="lbl">UHID</td><td class="val">${escapeHtml(targetToken.patient.uhid)}</td></tr>
    <tr><td class="lbl">Visit</td><td class="val">${escapeHtml(visitLabel)} (${escapeHtml(sourceLabel)})</td></tr>
    <tr><td class="lbl">Issued</td><td class="val">${escapeHtml(issuedLabel)}</td></tr>
  </table>
  <div class="dash"></div>
  <div class="center">
    ${safeQrUrl ? `<img id="qr" class="qr" src="${escapeHtml(safeQrUrl)}" alt="Track token" />` : ""}
    <div class="muted">Scan QR to track live queue turn</div>
  </div>
  <div class="dash"></div>
  <div class="foot">
    <div>Please watch the waiting room TV for your token.</div>
    <div class="muted" style="margin-top:2px;">OPD QMS RH</div>
  </div>
</body>
</html>`;

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        iframe.remove();
        return;
      }

      doc.open();
      doc.write(html);
      doc.close();

      const trigger = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => iframe.remove(), 1500);
        }
      };

      const qrImg = doc.getElementById("qr") as HTMLImageElement | null;
      if (qrImg && !qrImg.complete) {
        qrImg.onload = trigger;
        qrImg.onerror = trigger;
      } else {
        setTimeout(trigger, 60);
      }
    },
    [clinicAddress, clinicName, clinicPhone, rollWidth, timezone],
  );

  useEffect(() => {
    if (!token || !autoPrint || !activeQr) return;
    if (autoPrintedIdRef.current === token.id) return;
    autoPrintedIdRef.current = token.id;
    handlePrintThermal(token, activeQr.dataUrl);
  }, [activeQr, autoPrint, handlePrintThermal, token]);

  useEffect(() => {
    if (!token) {
      autoPrintedIdRef.current = null;
    }
  }, [token]);

  function changeRollWidth(next: RollWidth) {
    setRollWidth(next);
    try {
      window.localStorage.setItem(ROLL_WIDTH_STORAGE_KEY, next);
    } catch {
      // Ignore storage error
    }
  }

  return (
    <Dialog
      open={Boolean(token)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden border border-border bg-card p-0 ring-0 shadow-lg sm:max-w-md"
      >
        <DialogHeader className="flex flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle className="text-sm font-semibold text-foreground">
                Thermal token slip
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                POS receipt preview ({rollWidth}mm roll)
              </DialogDescription>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="grid grid-cols-2 rounded-md border border-border bg-secondary p-0.5 text-xs">
              <button
                type="button"
                onClick={() => changeRollWidth("80")}
                className={`rounded px-2 py-1 font-medium transition-colors ${
                  rollWidth === "80"
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                80mm
              </button>
              <button
                type="button"
                onClick={() => changeRollWidth("58")}
                className={`rounded px-2 py-1 font-medium transition-colors ${
                  rollWidth === "58"
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                58mm
              </button>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close slip preview"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </DialogHeader>

        {token && (
          <div className="overflow-y-auto bg-secondary/50 p-5">
            <div
              className={`mx-auto rounded-md border border-slate-300 bg-white p-4 text-slate-950 shadow-xs ${
                rollWidth === "58" ? "max-w-[235px]" : "max-w-[300px]"
              }`}
            >
              <div className="text-center">
                <div className="text-sm font-bold tracking-tight">
                  {clinicName}
                </div>
                {clinicAddress && (
                  <div className="text-[11px] text-slate-600">
                    {clinicAddress}
                  </div>
                )}
                {clinicPhone && (
                  <div className="text-[11px] text-slate-600">{clinicPhone}</div>
                )}
              </div>

              <div className="my-2.5 border-t border-dashed border-slate-400" />

              <div className="text-center">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                  OPD Token Number
                </div>
                <div className="my-1 font-mono text-4xl font-bold tabular-nums tracking-tight text-slate-950">
                  {token.tokenCode}
                </div>
                {token.priority === "URGENT" && (
                  <div className="mb-1.5 inline-block rounded bg-slate-950 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                    Urgent Priority
                  </div>
                )}
                <div className="mt-1 rounded border border-slate-900 px-2 py-1 text-xs font-bold text-slate-950">
                  {token.doctor.roomNumber}
                </div>
              </div>

              <div className="mt-2.5 space-y-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Doctor</span>
                  <span className="text-right font-semibold">
                    {token.doctor.displayName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Patient</span>
                  <span className="text-right font-semibold">
                    {token.patient.fullName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">UHID</span>
                  <span className="text-right font-mono tabular-nums">
                    {token.patient.uhid}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Source</span>
                  <span className="text-right font-medium">
                    {token.source === "QR_SELF" ? "QR Self" : "Reception"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Issued</span>
                  <span className="text-right tabular-nums">
                    {formatSlipTime(token.createdAt, timezone)}
                  </span>
                </div>
              </div>

              <div className="my-2.5 border-t border-dashed border-slate-400" />

              <div className="text-center">
                {activeQr?.dataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeQr.dataUrl}
                    alt="Live token tracker QR"
                    className="mx-auto h-24 w-24"
                  />
                ) : (
                  <div className="mx-auto h-24 w-24 rounded bg-slate-100" />
                )}
                <p className="mt-1 text-[10px] text-slate-600">
                  Scan QR to track live queue turn
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-5 py-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            disabled={!token}
            onClick={() => {
              if (token) handlePrintThermal(token, activeQr?.dataUrl);
            }}
          >
            <Printer className="h-3.5 w-3.5" />
            Print slip ({rollWidth}mm)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
