"use client"

import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Coins01Icon,
  Add01Icon,
  Clock01Icon,
  CheckmarkCircle02Icon,
  File01Icon,
  Delete01Icon,
  DocumentAttachmentIcon,
  InformationCircleIcon,
  Alert01Icon,
  ArrowRight01Icon,
  Edit02Icon,
  SentIcon,
} from "@hugeicons/core-free-icons"
import { StatCard } from "@/components/custom/stat-card"
import { StatusBadge } from "@/components/custom/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { TablePagination } from "@/components/custom/table-pagination"
import { cn } from "@/lib/utils"
import { usePayslips } from "@/hooks/use-employee"
import type { PayslipEntry } from "@/lib/employee-api"
import {
  useMySalaryDisputes,
  useMyDisputeSummary,
  useCreateSalaryDispute,
  useUpdateSalaryDispute,
  useSubmitSalaryDispute,
  useResubmitSalaryDispute,
  useCancelSalaryDispute,
  useUploadDisputeAttachments,
  useDeleteDisputeAttachment,
} from "@/hooks/use-salary-dispute"
import {
  DISPUTE_CATEGORIES,
  DISPUTE_CATEGORY_LABEL,
  DISPUTE_CATEGORY_COLOR,
  formatFileSize,
  type SalaryDispute,
  type DisputeStatus,
  type DisputeCategory,
} from "@/lib/salary-dispute-api"

// ── Constants ───────────────────────────────────────────────────────────────

const STATUS_VARIANT: Record<
  DisputeStatus,
  "amber" | "green" | "red" | "blue" | "purple" | "gray"
> = {
  DRAFT: "gray",
  PENDING: "amber",
  UNDER_REVIEW: "blue",
  PENDING_DOCUMENTS: "purple",
  APPROVED: "green",
  REJECTED: "red",
  CLOSED: "gray",
  CANCELLED: "gray",
}

const STATUS_LABEL: Record<DisputeStatus, string> = {
  DRAFT: "Draft",
  PENDING: "Pending",
  UNDER_REVIEW: "Under Review",
  PENDING_DOCUMENTS: "Docs Requested",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
}

const STATUS_FILTERS: { label: string; value?: DisputeStatus }[] = [
  { label: "All" },
  { label: "Draft", value: "DRAFT" },
  { label: "Pending", value: "PENDING" },
  { label: "Under Review", value: "UNDER_REVIEW" },
  { label: "Docs Requested", value: "PENDING_DOCUMENTS" },
  { label: "Approved", value: "APPROVED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Cancelled", value: "CANCELLED" },
]

/**
 * How a payslip's period should read on a dispute: the actual cut-off it covers, e.g.
 * "Aug 1–15, 2026". The payroll run's own name is month-level ("August 2026") and a semi-monthly
 * company reuses it across both runs, which tells neither the employee nor HR which pay is in
 * question. Falls back to the run name when a payslip carries no period dates.
 */
function payslipPeriodLabel(p: PayslipEntry): string {
  const start = p.raw?.periodStart
  const end = p.raw?.periodEnd
  if (!start || !end) return p.period ?? ""
  const from = new Date(`${start}T00:00:00`)
  const to = new Date(`${end}T00:00:00`)
  const month = (d: Date) => d.toLocaleDateString("en-US", { month: "short" })
  const sameMonth =
    from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()
  return sameMonth
    ? `${month(from)} ${from.getDate()}–${to.getDate()}, ${to.getFullYear()}`
    : `${month(from)} ${from.getDate()} – ${month(to)} ${to.getDate()}, ${to.getFullYear()}`
}

/** Sentinel for the "not in my payslips" option — Radix Select forbids an empty value. */
const MANUAL_PERIOD = "__manual__"

/** Statuses the employee may still edit or attach to — mirrors the backend's EMPLOYEE_EDITABLE. */
const EDITABLE: DisputeStatus[] = ["DRAFT", "PENDING", "PENDING_DOCUMENTS"]

function fmtPeso(n: number) {
  return `₱${n.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function fmtDate(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function fmtDateTime(isoStr: string) {
  return new Date(isoStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

// ── Status timeline step indicator ─────────────────────────────────────────

const STATUS_FLOW: DisputeStatus[] = [
  "PENDING",
  "UNDER_REVIEW",
  "PENDING_DOCUMENTS",
  "APPROVED",
]

function StatusTimeline({ status }: { status: DisputeStatus }) {
  if (
    status === "DRAFT" ||
    status === "REJECTED" ||
    status === "CLOSED" ||
    status === "CANCELLED"
  )
    return null
  const currentIdx = STATUS_FLOW.indexOf(status)
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
      {STATUS_FLOW.map((s, i) => {
        const isPast = i < currentIdx
        const isCurrent = i === currentIdx
        return (
          <div key={s} className="flex items-center gap-1.5">
            <div
              className={cn(
                "flex h-5 items-center justify-center rounded-full px-2 text-[10px] font-semibold whitespace-nowrap",
                isCurrent && "bg-primary text-primary-foreground",
                isPast &&
                  "bg-green-100 text-green-700 dark:bg-green-900/20 dark:text-green-400",
                !isCurrent && !isPast && "bg-muted text-muted-foreground"
              )}
            >
              {STATUS_LABEL[s]}
            </div>
            {i < STATUS_FLOW.length - 1 && (
              <HugeiconsIcon
                icon={ArrowRight01Icon}
                size={10}
                strokeWidth={2}
                className="shrink-0 text-muted-foreground/40"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── File picker (shared by the form and the documents response) ────────────

function FileDropZone({
  files,
  onAdd,
  onRemove,
  hint = "Payslip, screenshot, attendance proof, OT approval",
}: {
  files: File[]
  onAdd: (added: File[]) => void
  onRemove: (index: number) => void
  hint?: string
}) {
  return (
    <>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/20 py-4 transition-colors hover:border-primary/40 hover:bg-muted/40">
        <HugeiconsIcon
          icon={DocumentAttachmentIcon}
          size={20}
          strokeWidth={1.5}
          className="text-muted-foreground"
        />
        <p className="text-[12px] text-muted-foreground">
          Drop files or <span className="font-medium text-primary">browse</span>
        </p>
        <p className="text-[11px] text-muted-foreground">{hint}</p>
        <input
          type="file"
          multiple
          accept="image/*,.pdf,.doc,.docx"
          className="hidden"
          data-testid="dispute-file-input"
          onChange={(e) => {
            if (e.target.files) onAdd(Array.from(e.target.files))
            // Clear the input so re-picking the same file still fires a change event.
            e.target.value = ""
          }}
        />
      </label>
      {files.length > 0 && (
        <div className="space-y-1">
          {files.map((f, i) => (
            <div
              key={`${f.name}-${i}`}
              className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-1.5 text-[12px]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <HugeiconsIcon
                  icon={File01Icon}
                  size={13}
                  strokeWidth={1.8}
                  className="shrink-0 text-muted-foreground"
                />
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {formatFileSize(f.size)}
                </span>
              </div>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => onRemove(i)}
                className="ml-2 shrink-0 text-muted-foreground hover:text-red-500"
              >
                <HugeiconsIcon icon={Delete01Icon} size={12} strokeWidth={2} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// ── Stored attachments (download / remove) ─────────────────────────────────

function AttachmentList({
  dispute,
  canRemove,
}: {
  dispute: SalaryDispute
  canRemove: boolean
}) {
  const removeMutation = useDeleteDisputeAttachment()
  if (!dispute.attachments?.length) return null
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        Attachments ({dispute.attachments.length})
      </p>
      {dispute.attachments.map((a) => (
        <div
          key={a.id}
          className="flex items-center justify-between rounded-md border border-border px-3 py-1.5 text-[12px]"
        >
          <a
            href={a.url}
            target="_blank"
            rel="noreferrer"
            className="flex min-w-0 items-center gap-2 text-primary hover:underline"
          >
            <HugeiconsIcon icon={File01Icon} size={13} strokeWidth={1.8} />
            <span className="truncate">{a.fileName}</span>
            <span className="shrink-0 text-muted-foreground">
              {formatFileSize(a.sizeBytes)}
            </span>
          </a>
          {canRemove && (
            <button
              type="button"
              aria-label={`Remove ${a.fileName}`}
              disabled={removeMutation.isPending}
              onClick={() =>
                removeMutation.mutate({
                  id: dispute.id,
                  attachmentId: a.id,
                })
              }
              className="ml-2 shrink-0 text-muted-foreground hover:text-red-500"
            >
              <HugeiconsIcon icon={Delete01Icon} size={12} strokeWidth={2} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

// ── Request Form Dialog (file + edit) ───────────────────────────────────────

interface RequestFormProps {
  open: boolean
  onClose: () => void
  /** Present → editing that dispute instead of filing a new one. */
  dispute?: SalaryDispute | null
}

function RequestFormDialog({ open, onClose, dispute }: RequestFormProps) {
  const today = new Date().toISOString().split("T")[0]
  const editing = !!dispute

  const [payrollPeriod, setPayrollPeriod] = useState(
    dispute?.payrollPeriod ?? ""
  )
  const [salaryReleaseDate, setSalaryReleaseDate] = useState(
    dispute?.salaryReleaseDate ?? ""
  )
  const [disputeCategory, setDisputeCategory] = useState<DisputeCategory | "">(
    dispute?.disputeCategory ?? ""
  )
  const [expectedAmount, setExpectedAmount] = useState(
    dispute ? String(dispute.expectedAmount) : ""
  )
  const [receivedAmount, setReceivedAmount] = useState(
    dispute ? String(dispute.receivedAmount) : ""
  )
  const [reason, setReason] = useState(dispute?.reason ?? "")
  const [attachments, setAttachments] = useState<File[]>([])

  // Released payslips drive the period picker: finance has already published the period label,
  // its release date and the net pay, so the employee shouldn't retype any of it. A dispute can
  // still be about a period this system never ran (the backend keeps payrollPeriod free text),
  // hence the manual escape hatch below.
  const payslipsQ = usePayslips({ page: 0, size: 24 })
  // Keyed by payslip id, not by the run's name: a semi-monthly company runs "August 2026" twice,
  // so the run label is neither unique (duplicate React keys / Select values) nor enough for the
  // employee to tell the two cut-offs apart. The label comes from the actual period dates.
  const periodOptions = (payslipsQ.data?.content ?? [])
    .filter((p) => p.status === "released")
    .map((p, i) => ({
      key: String(p.raw?.id ?? `idx-${i}`),
      label: payslipPeriodLabel(p),
      net: p.net,
      releasedOn: p.released?.split("T")[0] ?? "",
      netPay: p.raw?.netPay ?? null,
    }))
    .filter((o) => o.label)
  const selectedOption = periodOptions.find((o) => o.label === payrollPeriod)
  const knownPeriod = !!selectedOption
  // Editing a dispute filed against a period that isn't on any payslip (a back-pay run, or one
  // this system never processed) must keep showing it as free text rather than silently dropping
  // it. Derived rather than synced in an effect, so it settles on its own once the payslips land.
  const [manualChoice, setManualChoice] = useState<boolean | null>(null)
  const manualPeriod =
    manualChoice ?? (editing && !!payrollPeriod && !knownPeriod)
  const usePicker = periodOptions.length > 0 && !manualPeriod

  /** Selecting a payslip fills in everything it already knows; all of it stays editable. */
  function applyPayslip(key: string) {
    const picked = periodOptions.find((o) => o.key === key)
    if (!picked) return
    setPayrollPeriod(picked.label)
    // Never prefill a future date — the backend rejects one.
    if (picked.releasedOn && picked.releasedOn <= today)
      setSalaryReleaseDate(picked.releasedOn)
    if (picked.netPay != null) setReceivedAmount(String(picked.netPay))
  }

  const createMutation = useCreateSalaryDispute()
  const updateMutation = useUpdateSalaryDispute()
  const uploadMutation = useUploadDisputeAttachments()

  const busy =
    createMutation.isPending ||
    updateMutation.isPending ||
    uploadMutation.isPending

  const expectedNum = parseFloat(expectedAmount) || 0
  const receivedNum = parseFloat(receivedAmount) || 0
  const discrepancy = expectedNum - receivedNum

  function resetForm() {
    setPayrollPeriod("")
    setSalaryReleaseDate("")
    setDisputeCategory("")
    setExpectedAmount("")
    setReceivedAmount("")
    setReason("")
    setAttachments([])
  }

  function handleClose() {
    if (!editing) resetForm()
    setAttachments([])
    onClose()
  }

  /**
   * Files can only be attached once the dispute has an id, so a new filing is two calls:
   * create, then upload against the returned id. A failed upload leaves the dispute filed —
   * the employee can add the files from the detail dialog rather than re-entering the form.
   */
  async function handleSubmit(isDraft: boolean) {
    if (!disputeCategory) return
    const body = {
      payrollPeriod,
      salaryReleaseDate,
      disputeCategory,
      expectedAmount: expectedNum,
      receivedAmount: receivedNum,
      reason,
    }
    const saved = editing
      ? await updateMutation.mutateAsync({ id: dispute!.id, body })
      : await createMutation.mutateAsync({ ...body, isDraft })
    if (attachments.length > 0) {
      await uploadMutation.mutateAsync({ id: saved.id, files: attachments })
    }
    handleClose()
  }

  const canSubmit =
    payrollPeriod.trim() !== "" &&
    salaryReleaseDate !== "" &&
    disputeCategory !== "" &&
    expectedAmount !== "" &&
    receivedAmount !== "" &&
    reason.trim() !== ""

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/20">
              <HugeiconsIcon
                icon={Coins01Icon}
                size={14}
                strokeWidth={1.8}
                className="text-red-600 dark:text-red-400"
              />
            </div>
            {editing ? "Edit Salary Dispute" : "File Salary Dispute"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "Update the details and attach anything that was asked for"
              : "Submit a payroll dispute for HR / Payroll review"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Payroll period — picked from released payslips where possible */}
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label className="text-[12px]">
                Payroll Period <span className="text-red-500">*</span>
              </Label>
              {usePicker ? (
                <Select
                  value={selectedOption?.key ?? ""}
                  onValueChange={(v) => {
                    if (v === MANUAL_PERIOD) {
                      setManualChoice(true)
                      setPayrollPeriod("")
                      return
                    }
                    applyPayslip(v)
                  }}
                >
                  <SelectTrigger
                    className="h-9 w-full min-w-0 text-[13px] *:data-[slot=select-value]:truncate"
                    data-testid="period-select"
                  >
                    {/* Explicit children keep the trigger to the period alone — Radix would
                        otherwise mirror the whole option, amount included, and the net pay is
                        already shown in the Received Amount field below. */}
                    <SelectValue placeholder="Select payslip…">
                      {knownPeriod ? payrollPeriod : undefined}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {periodOptions.map((o) => (
                      <SelectItem
                        key={o.key}
                        value={o.key}
                        className="text-[13px]"
                      >
                        <span className="truncate">{o.label}</span>
                        <span className="ml-2 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                          {o.net}
                        </span>
                      </SelectItem>
                    ))}
                    <SelectItem value={MANUAL_PERIOD} className="text-[13px]">
                      Another period…
                    </SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  placeholder="e.g. May 1–15, 2025"
                  value={payrollPeriod}
                  onChange={(e) => setPayrollPeriod(e.target.value)}
                  className="h-9 text-[13px]"
                />
              )}
              {!usePicker && periodOptions.length > 0 && (
                <button
                  type="button"
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => {
                    setManualChoice(false)
                    setPayrollPeriod("")
                  }}
                >
                  Pick from my payslips instead
                </button>
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label className="text-[12px]">
                Salary Release Date <span className="text-red-500">*</span>
              </Label>
              <Input
                type="date"
                max={today}
                value={salaryReleaseDate}
                onChange={(e) => setSalaryReleaseDate(e.target.value)}
                className="h-9 text-[13px]"
              />
            </div>
          </div>

          {/* Dispute category */}
          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Dispute Category <span className="text-red-500">*</span>
            </Label>
            <Select
              value={disputeCategory}
              onValueChange={(v) => setDisputeCategory(v as DisputeCategory)}
            >
              <SelectTrigger className="h-9 w-full text-[13px]">
                <SelectValue placeholder="Select category…" />
              </SelectTrigger>
              <SelectContent>
                {DISPUTE_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat} className="text-[13px]">
                    {DISPUTE_CATEGORY_LABEL[cat]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Amount comparison */}
          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Amount Details
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[12px]">
                  Expected Amount <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-muted-foreground">
                    ₱
                  </span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={expectedAmount}
                    onChange={(e) => setExpectedAmount(e.target.value)}
                    className="h-9 pl-6 text-[13px] tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px]">
                  Received Amount <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-muted-foreground">
                    ₱
                  </span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={receivedAmount}
                    onChange={(e) => setReceivedAmount(e.target.value)}
                    className="h-9 pl-6 text-[13px] tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Live discrepancy preview */}
            {expectedNum > 0 && receivedNum > 0 && (
              <div
                className={cn(
                  "flex items-center justify-between rounded-md border px-3 py-2 text-[12px]",
                  discrepancy > 0
                    ? "border-red-200 bg-red-50 dark:border-red-800/40 dark:bg-red-900/10"
                    : "border-green-200 bg-green-50 dark:border-green-800/40 dark:bg-green-900/10"
                )}
              >
                <span
                  className={cn(
                    "font-medium",
                    discrepancy > 0 ? "text-red-600" : "text-green-600"
                  )}
                >
                  {discrepancy > 0 ? "Discrepancy" : "No discrepancy"}
                </span>
                <span
                  className={cn(
                    "font-bold tabular-nums",
                    discrepancy > 0 ? "text-red-600" : "text-green-600"
                  )}
                >
                  {discrepancy > 0
                    ? `−${fmtPeso(discrepancy)}`
                    : "✓ Amounts match"}
                </span>
              </div>
            )}
          </div>

          {/* Reason */}
          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Detailed Explanation <span className="text-red-500">*</span>
            </Label>
            <Textarea
              placeholder="Explain the discrepancy in detail — include relevant dates, amounts, and any references to payslip items…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-h-[80px] resize-none text-[13px]"
            />
          </div>

          {/* Already-stored files, when editing */}
          {editing && <AttachmentList dispute={dispute!} canRemove />}

          {/* File upload */}
          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Supporting Documents{" "}
              <span className="text-muted-foreground">(optional)</span>
            </Label>
            <FileDropZone
              files={attachments}
              onAdd={(added) => setAttachments((prev) => [...prev, ...added])}
              onRemove={(i) =>
                setAttachments((prev) => prev.filter((_, j) => j !== i))
              }
            />
          </div>

          {/* Notice */}
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800/40 dark:bg-amber-900/10">
            <HugeiconsIcon
              icon={InformationCircleIcon}
              size={14}
              strokeWidth={1.8}
              className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
            />
            <p className="text-[12px] text-amber-700 dark:text-amber-400">
              Disputes must be filed within the allowed payroll dispute period.
              Approved adjustments will be reflected in the next payroll cycle.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={handleClose}
          >
            Cancel
          </Button>
          {editing ? (
            <Button
              size="sm"
              disabled={!canSubmit || busy}
              onClick={() => handleSubmit(false)}
            >
              {busy ? "Saving…" : "Save Changes"}
            </Button>
          ) : (
            <>
              {/* Gated on the same fields as a submit: the backend requires every one of them
                  even for a draft, and handleSubmit bails without a category — so the looser
                  rule this used to carry left the button enabled but inert. */}
              <Button
                variant="outline"
                size="sm"
                disabled={!canSubmit || busy}
                onClick={() => handleSubmit(true)}
              >
                Save as Draft
              </Button>
              <Button
                size="sm"
                disabled={!canSubmit || busy}
                onClick={() => handleSubmit(false)}
              >
                {busy ? "Submitting…" : "Submit Dispute"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Documents Response Dialog ───────────────────────────────────────────────

/**
 * Answers an HR documents request: upload what was asked for, then hand the dispute back for
 * review. The backend refuses a resubmit with no attachment, so the button gates on having one
 * either already stored or staged here.
 */
function RespondDialog({
  dispute,
  onClose,
}: {
  dispute: SalaryDispute
  onClose: () => void
}) {
  const [files, setFiles] = useState<File[]>([])
  const [message, setMessage] = useState("")
  const uploadMutation = useUploadDisputeAttachments()
  const resubmitMutation = useResubmitSalaryDispute()
  const busy = uploadMutation.isPending || resubmitMutation.isPending
  const hasDocuments = files.length > 0 || dispute.attachments?.length > 0

  async function handleSend() {
    if (files.length > 0) {
      await uploadMutation.mutateAsync({ id: dispute.id, files })
    }
    await resubmitMutation.mutateAsync({ id: dispute.id, message })
    onClose()
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg bg-purple-100 dark:bg-purple-900/20">
              <HugeiconsIcon
                icon={DocumentAttachmentIcon}
                size={14}
                strokeWidth={1.8}
                className="text-purple-600 dark:text-purple-400"
              />
            </div>
            Submit Documents
          </DialogTitle>
          <DialogDescription>
            {DISPUTE_CATEGORY_LABEL[dispute.disputeCategory]} ·{" "}
            {dispute.payrollPeriod}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* What HR asked for */}
          {dispute.resolutionNotes && (
            <div className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2.5 dark:border-purple-800/40 dark:bg-purple-900/10">
              <p className="mb-1 text-[11px] font-semibold tracking-wider text-purple-600 uppercase">
                Requested by HR / Payroll
              </p>
              <p className="text-[12px] text-purple-700 dark:text-purple-300">
                {dispute.resolutionNotes}
              </p>
            </div>
          )}

          <AttachmentList dispute={dispute} canRemove />

          <div className="space-y-1.5">
            <Label className="text-[12px]">Add Documents</Label>
            <FileDropZone
              files={files}
              onAdd={(added) => setFiles((prev) => [...prev, ...added])}
              onRemove={(i) =>
                setFiles((prev) => prev.filter((_, j) => j !== i))
              }
              hint="Whatever HR asked for above"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Message <span className="text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              className="min-h-[64px] resize-none text-[13px]"
              placeholder="Anything the reviewer should know about these files…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="bg-purple-600 hover:bg-purple-700"
            disabled={busy || !hasDocuments}
            onClick={handleSend}
          >
            {busy ? "Sending…" : "Submit for Review"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Detail Dialog ───────────────────────────────────────────────────────────

function DetailDialog({
  dispute,
  onClose,
  onEdit,
  onRespond,
}: {
  dispute: SalaryDispute
  onClose: () => void
  onEdit: () => void
  onRespond: () => void
}) {
  const cancelMutation = useCancelSalaryDispute()
  const submitMutation = useSubmitSalaryDispute()
  const canCancel = dispute.status === "PENDING" || dispute.status === "DRAFT"
  const canEdit = EDITABLE.includes(dispute.status)
  const isDraft = dispute.status === "DRAFT"
  const needsDocuments = dispute.status === "PENDING_DOCUMENTS"

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dispute Detail</DialogTitle>
          <DialogDescription>
            {DISPUTE_CATEGORY_LABEL[dispute.disputeCategory]} ·{" "}
            {dispute.payrollPeriod}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Status + timeline */}
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted-foreground">Status</span>
              <StatusBadge variant={STATUS_VARIANT[dispute.status]}>
                {STATUS_LABEL[dispute.status]}
              </StatusBadge>
            </div>
            <StatusTimeline status={dispute.status} />
          </div>

          {/* Period + category */}
          <div className="grid grid-cols-2 gap-2 text-[12px]">
            <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
              <p className="text-muted-foreground">Payroll Period</p>
              <p className="mt-0.5 font-semibold text-foreground">
                {dispute.payrollPeriod}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
              <p className="text-muted-foreground">Release Date</p>
              <p className="mt-0.5 font-semibold text-foreground">
                {fmtDate(dispute.salaryReleaseDate)}
              </p>
            </div>
          </div>

          {/* Category */}
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-[12px]">
            <span className="text-muted-foreground">Category</span>
            <StatusBadge
              variant={DISPUTE_CATEGORY_COLOR[dispute.disputeCategory]}
              dot={false}
            >
              {DISPUTE_CATEGORY_LABEL[dispute.disputeCategory]}
            </StatusBadge>
          </div>

          {/* Amount comparison */}
          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Amount Breakdown
            </p>
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Expected</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {fmtPeso(dispute.expectedAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Received</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {fmtPeso(dispute.receivedAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 dark:border-red-800/40 dark:bg-red-900/10">
                <span className="font-medium text-red-600">Discrepancy</span>
                <span className="font-bold text-red-600 tabular-nums">
                  {fmtPeso(dispute.discrepancyAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* Reason */}
          <div className="space-y-1 rounded-lg border border-border bg-muted/20 px-3 py-2.5">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Explanation
            </p>
            <p className="text-[12px] text-foreground">{dispute.reason}</p>
          </div>

          {/* What was approved. The next question after "approved" is always the amount. */}
          {dispute.adjustmentId !== null && (
            <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 dark:border-green-800/40 dark:bg-green-900/10">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0 text-green-600 dark:text-green-400"
              />
              <p className="text-[12px] text-green-700 dark:text-green-400">
                <span className="font-semibold">
                  {fmtPeso(dispute.adjustmentAmount ?? 0)}
                </span>{" "}
                will be applied to your next payslip.
              </p>
            </div>
          )}

          {/* Resolution notes */}
          {dispute.resolutionNotes && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 dark:border-blue-800/40 dark:bg-blue-900/10">
              <p className="mb-1 text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
                Payroll / HR Response
              </p>
              <p className="text-[12px] text-blue-700 dark:text-blue-300">
                {dispute.resolutionNotes}
              </p>
              {dispute.reviewedByName && (
                <p className="mt-1 text-[11px] text-blue-500">
                  — {dispute.reviewedByName}
                  {dispute.reviewedAt
                    ? `, ${fmtDateTime(dispute.reviewedAt)}`
                    : ""}
                </p>
              )}
            </div>
          )}

          <AttachmentList dispute={dispute} canRemove={canEdit} />

          <p className="text-[11px] text-muted-foreground">
            Filed {fmtDateTime(dispute.createdAt)}
          </p>
        </div>

        <DialogFooter className="flex-wrap gap-2">
          {canCancel && (
            <Button
              variant="outline"
              size="sm"
              className="border-red-200 text-red-500 hover:bg-red-50 dark:border-red-900/40 dark:hover:bg-red-900/20"
              disabled={cancelMutation.isPending}
              onClick={() =>
                cancelMutation.mutate(dispute.id, { onSuccess: onClose })
              }
            >
              {cancelMutation.isPending ? "Cancelling…" : "Cancel Dispute"}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={onEdit}
            >
              <HugeiconsIcon icon={Edit02Icon} size={12} strokeWidth={2} />
              Edit
            </Button>
          )}
          {needsDocuments && (
            <Button
              size="sm"
              className="gap-1.5 bg-purple-600 hover:bg-purple-700"
              onClick={onRespond}
            >
              <HugeiconsIcon
                icon={DocumentAttachmentIcon}
                size={12}
                strokeWidth={2}
              />
              Submit Documents
            </Button>
          )}
          {isDraft && (
            <Button
              size="sm"
              className="gap-1.5"
              disabled={submitMutation.isPending}
              onClick={() =>
                submitMutation.mutate(dispute.id, { onSuccess: onClose })
              }
            >
              <HugeiconsIcon icon={SentIcon} size={12} strokeWidth={2} />
              {submitMutation.isPending ? "Submitting…" : "Submit Dispute"}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Main Component ──────────────────────────────────────────────────────────

export function MySalaryDisputeSection() {
  const [statusFilter, setStatusFilter] = useState<DisputeStatus | undefined>(
    undefined
  )
  const [page, setPage] = useState(0)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<SalaryDispute | null>(null)
  const [responding, setResponding] = useState<SalaryDispute | null>(null)
  const [detail, setDetail] = useState<SalaryDispute | null>(null)

  const q = useMySalaryDisputes({ status: statusFilter, page, size: 20 })
  const items = q.data?.content ?? []
  const total = q.data?.totalElements ?? 0
  const totalPages = q.data?.totalPages ?? 0

  // Server-side totals: unaffected by the status filter or which page is shown.
  const summaryQ = useMyDisputeSummary()
  const byStatus = summaryQ.data?.byStatus
  const counts = {
    pending: byStatus?.PENDING ?? 0,
    underReview:
      (byStatus?.UNDER_REVIEW ?? 0) + (byStatus?.PENDING_DOCUMENTS ?? 0),
    approved: byStatus?.APPROVED ?? 0,
  }
  const totalDiscrepancy = summaryQ.data?.openDiscrepancy ?? 0

  return (
    <div className="space-y-5">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[16px] font-bold text-foreground">
            Salary Disputes
          </h1>
          <p className="text-[12px] text-muted-foreground">
            File and track your payroll dispute requests
          </p>
        </div>
        <Button
          size="sm"
          className="gap-1.5"
          data-testid="file-dispute"
          onClick={() => setFormOpen(true)}
        >
          <HugeiconsIcon icon={Add01Icon} size={13} strokeWidth={2} />
          File Dispute
        </Button>
      </div>

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          title="Pending"
          value={<span className="text-warning">{counts.pending}</span>}
          meta="Awaiting review"
          accent="amber"
          icon={
            <HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={1.8} />
          }
        />
        <StatCard
          title="Under Review"
          value={<span className="text-blue-500">{counts.underReview}</span>}
          meta="Being processed"
          accent="blue"
          icon={
            <HugeiconsIcon icon={Coins01Icon} size={16} strokeWidth={1.8} />
          }
        />
        <StatCard
          title="Approved"
          value={<span className="text-success">{counts.approved}</span>}
          meta="Adjustment applied"
          accent="green"
          icon={
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              size={16}
              strokeWidth={1.8}
            />
          }
        />
        <StatCard
          title="Open Discrepancy"
          value={
            totalDiscrepancy > 0 ? (
              <span className="text-lg text-danger">
                ₱{(totalDiscrepancy / 1000).toFixed(1)}K
              </span>
            ) : (
              <span className="text-success">₱0</span>
            )
          }
          meta="Total amount in dispute"
          accent={totalDiscrepancy > 0 ? "red" : "green"}
          icon={
            <HugeiconsIcon icon={Alert01Icon} size={16} strokeWidth={1.8} />
          }
        />
      </div>

      {/* ── Table card ── */}
      <div className="rounded-xl border border-border bg-card shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
          <div className="flex flex-wrap rounded-lg border border-border bg-muted/40 p-0.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.label}
                onClick={() => {
                  setStatusFilter(f.value)
                  setPage(0)
                }}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                  statusFilter === f.value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "Payroll Period",
                "Category",
                "Expected",
                "Received",
                "Discrepancy",
                "Status",
                "Filed",
              ].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading ? (
              <>
                {[0, 1, 2, 3].map((i) => (
                  <TableRow key={i}>
                    {[0, 1, 2, 3, 4, 5, 6].map((j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-3 w-20" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-12 text-center text-[13px] text-muted-foreground"
                >
                  <div className="flex flex-col items-center gap-2">
                    <HugeiconsIcon
                      icon={Coins01Icon}
                      size={28}
                      strokeWidth={1.3}
                      className="text-muted-foreground/30"
                    />
                    <p>No salary disputes found.</p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-1 gap-1.5"
                      onClick={() => setFormOpen(true)}
                    >
                      <HugeiconsIcon
                        icon={Add01Icon}
                        size={12}
                        strokeWidth={2}
                      />
                      File a dispute
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              items.map((r) => (
                <TableRow
                  key={r.id}
                  className="cursor-pointer hover:bg-muted/30"
                  data-testid="dispute-row"
                  onClick={() => setDetail(r)}
                >
                  <TableCell>
                    <p className="text-[13px] font-medium text-foreground">
                      {r.payrollPeriod}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Released {fmtDate(r.salaryReleaseDate)}
                    </p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      variant={DISPUTE_CATEGORY_COLOR[r.disputeCategory]}
                      dot={false}
                    >
                      {DISPUTE_CATEGORY_LABEL[r.disputeCategory]}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="text-[12px] text-foreground tabular-nums">
                    {fmtPeso(r.expectedAmount)}
                  </TableCell>
                  <TableCell className="text-[12px] text-foreground tabular-nums">
                    {fmtPeso(r.receivedAmount)}
                  </TableCell>
                  <TableCell>
                    <span className="text-[13px] font-bold text-danger tabular-nums">
                      {fmtPeso(r.discrepancyAmount)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge variant={STATUS_VARIANT[r.status]}>
                        {STATUS_LABEL[r.status]}
                      </StatusBadge>
                      {r.attachments?.length > 0 && (
                        <span
                          title={`${r.attachments.length} attachment(s)`}
                          className="flex items-center gap-0.5 text-[11px] text-muted-foreground"
                        >
                          <HugeiconsIcon
                            icon={DocumentAttachmentIcon}
                            size={11}
                            strokeWidth={1.8}
                          />
                          {r.attachments.length}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-[12px] text-muted-foreground tabular-nums">
                    {fmtDate(r.createdAt.split("T")[0])}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {totalPages > 1 && (
          <div className="border-t border-border p-4">
            <TablePagination
              page={page + 1}
              totalPages={totalPages}
              total={total}
              pageSize={20}
              setPage={(p) => setPage(p - 1)}
              setPageSize={() => {}}
            />
          </div>
        )}
      </div>

      {/* ── Modals ── */}
      <RequestFormDialog open={formOpen} onClose={() => setFormOpen(false)} />
      {editing && (
        <RequestFormDialog
          open
          dispute={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {responding && (
        <RespondDialog
          dispute={responding}
          onClose={() => setResponding(null)}
        />
      )}
      {detail && (
        <DetailDialog
          dispute={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setEditing(detail)
            setDetail(null)
          }}
          onRespond={() => {
            setResponding(detail)
            setDetail(null)
          }}
        />
      )}
    </div>
  )
}
