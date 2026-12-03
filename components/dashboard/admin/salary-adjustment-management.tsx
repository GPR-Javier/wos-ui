"use client"

import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Add01Icon,
  Alert01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Coins01Icon,
  Delete02Icon,
  Edit02Icon,
  MoneyBag02Icon,
  Search01Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons"
import { StatCard } from "@/components/custom/stat-card"
import { StatusBadge } from "@/components/custom/status-badge"
import { TablePagination } from "@/components/custom/table-pagination"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  useAdjustmentSummary,
  useApproveSalaryAdjustment,
  useCreateSalaryAdjustment,
  useRejectSalaryAdjustment,
  useSalaryAdjustments,
  useUpdateSalaryAdjustment,
  usePayPackage,
  useVoidSalaryAdjustment,
} from "@/hooks/use-salary-adjustment"
import { useHrEmployees } from "@/hooks/use-hr"
import { useChangeSalary } from "@/hooks/use-contract"
import { isFixedPrice, type SalaryChangeResult } from "@/lib/contract-api"
import {
  CompensationBreakdown,
  CompensationForm,
} from "@/components/custom/compensation"
import {
  emptyStructure,
  fromDrafts,
  payTotals,
  toDrafts,
  type PayStructure,
} from "@/lib/pay-structure"
import {
  ADJUSTMENT_SOURCE_LABEL,
  ADJUSTMENT_STATUS_COLOR,
  ADJUSTMENT_STATUS_LABEL,
  ADJUSTMENT_TYPES,
  ADJUSTMENT_TYPE_LABEL,
  ADJUSTMENT_IS_EARNING,
  isOpen,
  type AdjustmentLine,
  type AdjustmentStatus,
  type AdjustmentType,
  type SalaryAdjustment,
} from "@/lib/salary-adjustment-api"
import { cn } from "@/lib/utils"

// ── Constants ───────────────────────────────────────────────────────────────

const STATUS_FILTERS: { label: string; value?: AdjustmentStatus }[] = [
  { label: "All" },
  { label: "To approve", value: "PENDING_APPROVAL" },
  { label: "Approved", value: "APPROVED" },
  { label: "Posted", value: "POSTED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Void", value: "VOID" },
]

const PAGE_SIZE = 20

function fmtPeso(n: number) {
  return `₱${n.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/** Signed, so a deduction reads as money leaving rather than another credit. */
function fmtSigned(n: number) {
  return `${n < 0 ? "−" : "+"}${fmtPeso(Math.abs(n))}`
}

function fmtDate(iso: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

// ── Current salary ──────────────────────────────────────────────────────────

/**
 * What the employee is on today — fetched from payroll, not derived here.
 *
 * <p>Payroll resolves pay as contract-first, then the position's salary grade, and resolves
 * allowances the same way. Re-deriving that on the client got it half right: an employee whose
 * salary lives on the grade rather than the contract showed ₱0.00 here while their payslip said
 * ₱50,000, and their allowances were missing entirely. One resolver, read over the wire.
 */
function useCurrentSalary(userId: number | null) {
  const q = usePayPackage(userId)
  const pkg = q.data

  const structure: PayStructure = {
    basicAmount: pkg?.basicAmount == null ? "" : String(pkg.basicAmount),
    period: pkg?.period ?? "monthly",
    allowances: toDrafts(pkg?.allowances),
    deductions: toDrafts(pkg?.deductions),
  }
  return {
    loading: q.isLoading && !!userId,
    pkg,
    /** True once payroll could resolve a figure — what every "needs a salary" check wants. */
    hasPay: !!pkg && pkg.basicAmount > 0,
    monthly: pkg?.monthlyEquivalent ?? 0,
    structure,
    // A project fee isn't a periodic salary; payroll refuses to run it, so neither a percentage
    // nor a monthly equivalent would mean anything here.
    fixedPrice: isFixedPrice(pkg?.period),
  }
}

function CurrentSalaryPanel({
  salary,
  onAdjust,
  onChange,
  adjustedLabels,
}: {
  salary: ReturnType<typeof useCurrentSalary>
  onAdjust?: Parameters<typeof CompensationBreakdown>[0]["onAdjust"]
  onChange?: Parameters<typeof CompensationBreakdown>[0]["onChange"]
  adjustedLabels?: Set<string>
}) {
  if (salary.loading) {
    return <Skeleton className="h-16 w-full rounded-lg" />
  }
  // Payroll's own reason, not a guess: "No primary position assigned", "No salary on the
  // employment contract or the position", "Fixed-price contract"… each needs a different fix.
  if (!salary.hasPay) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700 dark:border-amber-800/40 dark:bg-amber-900/10 dark:text-amber-400">
        <HugeiconsIcon
          icon={Alert01Icon}
          size={14}
          strokeWidth={1.8}
          className="mt-0.5 shrink-0"
        />
        <p>
          {salary.pkg?.problem ??
            "Payroll has no salary for this employee, so an adjustment would be the only thing on their payslip."}
        </p>
      </div>
    )
  }

  // The same breakdown an offer and a payslip use, so the three agree by construction.
  const pkg = salary.pkg!
  const from = pkg.effectiveFrom ? ` · from ${fmtDate(pkg.effectiveFrom)}` : ""
  return (
    <CompensationBreakdown
      title="Current pay"
      value={salary.structure}
      // Says which rule supplied the figure — an unexpected amount is almost always the position
      // grade standing in for a contract that carries none.
      source={`${pkg.contractNumber ?? pkg.source ?? "Current pay"}${from}`}
      onAdjust={onAdjust}
      onChange={onChange}
      adjustedLabels={adjustedLabels}
    />
  )
}

/** Employee search + pick, shared by both dialogs. */
function EmployeePicker({
  userId,
  onPick,
}: {
  userId: number | null
  onPick: (id: number | null) => void
}) {
  const [query, setQuery] = useState("")
  const employeesQ = useHrEmployees({ search: query || undefined, size: 10 })
  const employees = employeesQ.data?.content ?? []
  const selected = employees.find((e) => e.id === userId)

  return (
    <div className="space-y-1.5">
      <Label className="text-[12px]">
        Employee <span className="text-red-500">*</span>
      </Label>
      <div className="relative">
        <HugeiconsIcon
          icon={Search01Icon}
          size={14}
          strokeWidth={2}
          className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          className="h-9 pl-9 text-[13px]"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            onPick(null)
          }}
        />
      </div>
      {selected ? (
        <div className="flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-foreground">
              {selected.firstName} {selected.lastName}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {selected.employeeId} · {selected.email}
            </p>
          </div>
          <Button size="xs" variant="ghost" onClick={() => onPick(null)}>
            Change
          </Button>
        </div>
      ) : (
        query.trim() !== "" && (
          <div className="max-h-40 overflow-y-auto rounded-lg border border-border">
            {employeesQ.isLoading ? (
              <div className="space-y-2 p-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-7 w-full" />
                ))}
              </div>
            ) : employees.length === 0 ? (
              <p className="px-3 py-2.5 text-[12px] text-muted-foreground">
                No employee matched.
              </p>
            ) : (
              employees.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onPick(e.id)}
                  className="flex w-full flex-col items-start border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-muted/50"
                >
                  <span className="text-[13px] font-medium text-foreground">
                    {e.firstName} {e.lastName}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {e.employeeId} · {e.email}
                  </span>
                </button>
              ))
            )}
          </div>
        )
      )}
    </div>
  )
}
// ── Create / edit dialog ────────────────────────────────────────────────────

interface FormDialogProps {
  /** Null for a new adjustment; a pending row to edit otherwise. */
  existing: SalaryAdjustment | null
  onClose: () => void
}

/** One part of the adjustment being built, from nudging a line of the employee's current pay. */
interface StagedLine {
  /**
   * The pay line it was sized against, e.g. "basic pay". Kept apart from {@link label} — which is
   * editable and becomes the payslip text — so the breakdown above can tell which lines are
   * already spoken for and close them to a second part.
   */
  source: string
  label: string
  type: AdjustmentType
  amount: number
}

function AdjustmentFormDialog({ existing, onClose }: FormDialogProps) {
  const editing = existing !== null

  const [userId, setUserId] = useState<number | null>(existing?.userId ?? null)
  const salary = useCurrentSalary(userId)

  /**
   * New adjustments are built by nudging the pay lines above rather than typed into a bare amount
   * field: one pass over someone's pay usually produces several, and an amount typed with no line
   * in view is a figure nobody can check. Editing an existing row stays single — it is one
   * record, already decided.
   */
  const [staged, setStaged] = useState<StagedLine[]>(
    existing
      ? existing.lines.map((l) => ({
          // An existing part's originating pay line was not recorded, so nothing is closed off
          // when editing — the parts are already there to see.
          source: "",
          label: l.label,
          type: l.type,
          amount: l.amount,
        }))
      : []
  )
  const [reason, setReason] = useState(existing?.reason ?? "")

  const createMutation = useCreateSalaryAdjustment()
  const updateMutation = useUpdateSalaryAdjustment()
  const busy = createMutation.isPending || updateMutation.isPending
  const error = createMutation.error ?? updateMutation.error

  const canSubmit =
    reason.trim() !== "" &&
    staged.length > 0 &&
    staged.every((s) => s.label.trim() !== "" && s.amount > 0)

  function stage(nudge: { label: string; delta: number }) {
    setStaged((prev) => [
      ...prev,
      {
        source: nudge.label,
        // The direction picks the type, so a cut cannot be filed as a bonus.
        type: nudge.delta >= 0 ? "CORRECTION" : "DEDUCTION",
        amount: Math.abs(nudge.delta),
        label: `${nudge.delta >= 0 ? "Increase" : "Decrease"} — ${nudge.label}`,
      },
    ])
  }

  function updateStaged(idx: number, patch: Partial<StagedLine>) {
    setStaged((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    )
  }

  const stagedNet = staged.reduce(
    (t, s) => t + (ADJUSTMENT_IS_EARNING[s.type] ? s.amount : -s.amount),
    0
  )

  /**
   * What the staged rows do to the payslip, in the same two figures the breakdown above shows.
   * A list of amounts is not an answer to "what will they actually be paid" — this is.
   *
   * Earnings join gross and deductions come off after it, exactly as payroll applies them.
   */
  const before = payTotals(salary.structure)
  const stagedEarnings = staged
    .filter((s) => ADJUSTMENT_IS_EARNING[s.type])
    .reduce((t, s) => t + s.amount, 0)
  const stagedDeductions = staged
    .filter((s) => !ADJUSTMENT_IS_EARNING[s.type])
    .reduce((t, s) => t + s.amount, 0)
  const after = {
    gross: before.gross + stagedEarnings,
    netBeforeStatutory: before.netBeforeStatutory + stagedNet,
  }

  function handleSubmit() {
    if (!canSubmit) return
    const lines = staged.map((s) => ({
      label: s.label.trim(),
      type: s.type,
      amount: s.amount,
    }))
    if (editing) {
      updateMutation.mutate(
        { id: existing.id, body: { reason: reason.trim(), lines } },
        { onSuccess: onClose }
      )
    } else {
      // One adjustment, however many lines it touches — one thing to approve, void and track.
      createMutation.mutate(
        { userId: userId as number, reason: reason.trim(), lines },
        { onSuccess: onClose }
      )
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit adjustment" : "New pay adjustment"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {/* Employee */}
          {editing ? (
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                <HugeiconsIcon
                  icon={UserCircleIcon}
                  size={16}
                  strokeWidth={1.6}
                  className="text-muted-foreground"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-foreground">
                  {existing.userName ?? `User #${existing.userId}`}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {existing.userEmail ?? "—"}
                </p>
              </div>
            </div>
          ) : (
            <EmployeePicker
              userId={userId}
              onPick={(id) => {
                setUserId(id)
                // Staged rows were sized against the previous employee's pay.
                setStaged([])
              }}
            />
          )}

          {/* The pay package. Its + / − size each part against a real figure. */}
          {userId !== null && (
            <>
              <CurrentSalaryPanel
                salary={salary}
                onAdjust={stage}
                adjustedLabels={new Set(staged.map((s) => s.source))}
              />

              {(salary.hasPay || editing) && (
                <>
                  <StagedLines
                    items={staged}
                    net={stagedNet}
                    onChange={updateStaged}
                    onRemove={(idx) =>
                      setStaged((prev) => prev.filter((_, i) => i !== idx))
                    }
                  />

                  {staged.length > 0 && (
                    <>
                      <div className="space-y-1.5">
                        <Label className="text-[12px]">
                          What this is for{" "}
                          <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          className="h-9 text-[13px]"
                          placeholder="e.g. Annual merit increase"
                          maxLength={200}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                        <p className="text-[11px] text-muted-foreground">
                          The heading over the parts above — what the approver
                          reads before deciding.
                        </p>
                      </div>

                      <EffectSummary
                        before={before}
                        after={after}
                        deductionsAdded={stagedDeductions}
                      />
                    </>
                  )}
                </>
              )}
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600 dark:border-red-800/40 dark:bg-red-900/10 dark:text-red-400">
              <HugeiconsIcon
                icon={Alert01Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0"
              />
              <p>{error.message}</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={busy || !canSubmit}
            onClick={handleSubmit}
          >
            {busy
              ? editing
                ? "Saving…"
                : "Submitting…"
              : editing
                ? "Save changes"
                : "Submit for approval"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * What the staged adjustments do to the payslip, before → after.
 *
 * <p>The staged list answers "what am I creating"; this answers "what will they be paid", which
 * is the question actually being decided. Shows the same two figures the breakdown above does, so
 * the comparison is like for like rather than a new set of numbers to reconcile.
 */
function EffectSummary({
  before,
  after,
  deductionsAdded,
}: {
  before: ReturnType<typeof payTotals>
  after: { gross: number; netBeforeStatutory: number }
  deductionsAdded: number
}) {
  const rows = [
    { label: "Gross pay", from: before.gross, to: after.gross },
    ...(deductionsAdded > 0
      ? [
          {
            label: "Company deductions",
            from: before.deductions,
            to: before.deductions + deductionsAdded,
          },
        ]
      : []),
    {
      label: "Before statutory",
      from: before.netBeforeStatutory,
      to: after.netBeforeStatutory,
      strong: true,
    },
  ]

  return (
    <div className="space-y-1.5 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        Effect on the next payslip
      </p>
      {rows.map((r) => {
        const delta = r.to - r.from
        return (
          <div
            key={r.label}
            className={cn(
              "flex items-center justify-between gap-2 text-[12px]",
              r.strong && "border-t border-primary/20 pt-1.5"
            )}
          >
            <span
              className={cn(
                r.strong
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {r.label}
            </span>
            <span className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-muted-foreground line-through">
                {fmtPeso(r.from)}
              </span>
              <span className="text-muted-foreground">→</span>
              <span
                className={cn(
                  "font-bold",
                  r.strong ? "text-[13px] text-success" : "text-foreground"
                )}
              >
                {fmtPeso(r.to)}
              </span>
              {delta !== 0 && (
                <span
                  className={cn(
                    "text-[11px]",
                    delta > 0 ? "text-success" : "text-danger"
                  )}
                >
                  {fmtSigned(delta)}
                </span>
              )}
            </span>
          </div>
        )
      })}
      <p className="pt-0.5 text-[11px] text-muted-foreground">
        SSS, PhilHealth, Pag-IBIG and withholding tax are applied by payroll on
        top of this.
      </p>
    </div>
  )
}

/**
 * The parts of the adjustment being built, each editable before anything is written.
 *
 * <p>Type stays editable per part because a nudge can only infer direction: raising basic by
 * ₱5,000 might be a correction or a bonus, and only the person deciding knows which. The label is
 * pre-filled from the pay line it was sized against but stays editable — it becomes the payslip
 * line, so it has to read for the employee.
 */
function StagedLines({
  items,
  net,
  onChange,
  onRemove,
}: {
  items: StagedLine[]
  net: number
  onChange: (idx: number, patch: Partial<StagedLine>) => void
  onRemove: (idx: number) => void
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed py-4 text-center text-[12px] text-muted-foreground italic">
        Use the + and − above to adjust a pay line. Each one becomes a part of
        this adjustment.
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          This adjustment ({items.length}{" "}
          {items.length === 1 ? "part" : "parts"})
        </p>
        <span
          className={cn(
            "text-[12px] font-bold tabular-nums",
            net >= 0 ? "text-success" : "text-danger"
          )}
        >
          {fmtSigned(net)}
        </span>
      </div>

      {items.map((s, idx) => (
        <div
          key={idx}
          className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-2.5"
        >
          <div className="flex items-center gap-2">
            <select
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-[12px]"
              value={s.type}
              onChange={(e) =>
                onChange(idx, { type: e.target.value as AdjustmentType })
              }
            >
              {ADJUSTMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ADJUSTMENT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <div className="relative w-28 shrink-0">
              <span className="absolute top-1/2 left-2 -translate-y-1/2 text-[12px] text-muted-foreground">
                ₱
              </span>
              <Input
                type="number"
                min="0"
                step="0.01"
                className="h-7 pl-5 text-[12px] tabular-nums"
                value={String(s.amount)}
                onChange={(e) =>
                  onChange(idx, { amount: Number(e.target.value) || 0 })
                }
              />
            </div>
            <button
              type="button"
              onClick={() => onRemove(idx)}
              title="Remove"
              className="flex size-7 shrink-0 items-center justify-center rounded-lg border text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
            >
              <HugeiconsIcon icon={Delete02Icon} size={12} strokeWidth={2} />
            </button>
          </div>
          <Input
            className="h-7 text-[12px]"
            placeholder="Label — how this part reads on the payslip"
            maxLength={200}
            value={s.label}
            onChange={(e) => onChange(idx, { label: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">
            {ADJUSTMENT_IS_EARNING[s.type] ? "Added to" : "Deducted from"} the
            run that carries this adjustment
            {s.source ? ` · sized against ${s.source}` : ""}
          </p>
        </div>
      ))}
    </div>
  )
}

// ── Change salary ───────────────────────────────────────────────────────────

const TODAY = () => new Date().toISOString().slice(0, 10)

/**
 * A raise or a cut — what the employee earns from a date onwards.
 *
 * <p>Distinct from an adjustment, and deliberately a separate dialog: an adjustment is one amount
 * on one payslip, this changes every payslip from here on. It writes a new employment contract and
 * supersedes the current one, so the old rate still governs the periods it covered.
 */
function SalaryChangeDialog({ onClose }: { onClose: () => void }) {
  const [userId, setUserId] = useState<number | null>(null)
  const [effectiveDate, setEffectiveDate] = useState(TODAY())
  const [reason, setReason] = useState("")
  const [postRetro, setPostRetro] = useState(true)
  const [showLines, setShowLines] = useState(false)

  const salary = useCurrentSalary(userId)
  const mutation = useChangeSalary(userId ?? 0)
  const [result, setResult] = useState<SalaryChangeResult | null>(null)

  // The whole package is editable, not just the figure: a promotion usually moves the allowances
  // too, and making that a second trip to another screen is how the two end up disagreeing.
  // Seeded from the current contract the first time an employee is picked.
  const [draft, setDraft] = useState<PayStructure | null>(null)
  const [seededFor, setSeededFor] = useState<number | null>(null)
  if (userId !== null && salary.hasPay && seededFor !== userId) {
    setSeededFor(userId)
    setDraft(salary.structure)
  }
  const structure = draft ?? emptyStructure()

  const parsed = Number(structure.basicAmount)
  const valid =
    structure.basicAmount.trim() !== "" && Number.isFinite(parsed) && parsed > 0
  const current = salary.pkg?.basicAmount ?? 0
  const delta = valid && current > 0 ? ((parsed - current) / current) * 100 : 0
  const backdated = effectiveDate < TODAY()
  const canSubmit =
    valid && userId !== null && salary.hasPay && !mutation.isPending

  function handleSubmit() {
    if (!canSubmit) return
    mutation.mutate(
      {
        newSalaryAmount: parsed,
        salaryPeriod: structure.period,
        effectiveDate,
        reason: reason.trim() || null,
        allowances: fromDrafts(structure.allowances),
        deductions: fromDrafts(structure.deductions),
        postRetroAdjustment: backdated ? postRetro : false,
      },
      { onSuccess: setResult }
    )
  }

  // After it lands, the dialog reports what actually happened rather than vanishing — a backdated
  // change quietly creating back pay is exactly the thing someone needs told.
  if (result) {
    return (
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Salary changed</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-[13px]">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
              <span className="text-muted-foreground tabular-nums line-through">
                {fmtPeso(result.previousSalaryAmount ?? 0)}
              </span>
              <span className="text-muted-foreground">→</span>
              <span className="font-bold text-foreground tabular-nums">
                {fmtPeso(result.contract.salaryAmount ?? 0)}
              </span>
            </div>
            <p className="text-[12px] text-muted-foreground">
              Effective {fmtDate(result.contract.startDate)}. Contract #
              {result.supersededContractId} was superseded; every run from that
              date pays the new rate.
            </p>
            {result.retroAdjustmentId ? (
              <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-[12px] text-green-700 dark:border-green-800/40 dark:bg-green-900/10 dark:text-green-400">
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  size={14}
                  strokeWidth={1.8}
                  className="mt-0.5 shrink-0"
                />
                <p>
                  Back pay of{" "}
                  <span className="font-semibold">
                    {fmtPeso(result.retroAmount ?? 0)}
                  </span>{" "}
                  across {result.retroPeriods} already-released{" "}
                  {result.retroPeriods === 1 ? "period" : "periods"} is queued
                  as adjustment #{result.retroAdjustmentId}.
                </p>
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">
                No back pay — nothing had been released at the old rate on or
                after the effective date.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={onClose}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Change salary</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <EmployeePicker userId={userId} onPick={setUserId} />
          {/* Read-only here: it's the "before" half of the change, and the draft below is the
              "after". Nudging this one would make the comparison meaningless. */}
          {userId !== null && <CurrentSalaryPanel salary={salary} />}

          {salary.fixedPrice && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700 dark:border-amber-800/40 dark:bg-amber-900/10 dark:text-amber-400">
              <HugeiconsIcon
                icon={Alert01Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0"
              />
              <p>
                This is a fixed-price contract, which payroll does not run as a
                periodic salary. Changing the figure here will not produce
                payslips.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Effective from <span className="text-red-500">*</span>
            </Label>
            <Input
              type="date"
              className="h-9 text-[13px]"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
          </div>

          {/* The "after". The breakdown's + / − nudge a line by a percentage or an exact amount;
              the form below it is for structural edits — adding, renaming, removing a line. */}
          {userId !== null && salary.hasPay && (
            <div className="space-y-2 border-t border-border pt-3">
              <CompensationBreakdown
                title="New package"
                value={structure}
                onChange={setDraft}
              />
              <button
                type="button"
                onClick={() => setShowLines((v) => !v)}
                className="text-[11px] text-primary hover:underline"
              >
                {showLines ? "Hide line editor" : "Add or rename lines"}
              </button>
              {showLines && (
                <CompensationForm value={structure} onChange={setDraft} />
              )}
            </div>
          )}

          {valid && current > 0 && (
            <div
              className={cn(
                "flex items-center justify-between rounded-lg border px-3 py-2 text-[12px]",
                delta >= 0
                  ? "border-green-200 bg-green-50/60 text-green-700 dark:border-green-800/40 dark:bg-green-900/10 dark:text-green-400"
                  : "border-red-200 bg-red-50/60 text-red-600 dark:border-red-800/40 dark:bg-red-900/10 dark:text-red-400"
              )}
            >
              <span className="tabular-nums">
                {fmtPeso(current)} → {fmtPeso(parsed)}
              </span>
              <span className="font-semibold tabular-nums">
                {delta >= 0 ? "+" : "−"}
                {Math.abs(delta).toFixed(1)}%
              </span>
            </div>
          )}

          {/* Back-dating is the case that quietly owes money, so it asks rather than assuming. */}
          {backdated && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-800/40 dark:bg-amber-900/10">
              <p className="text-[12px] text-amber-700 dark:text-amber-400">
                This date is in the past. Periods already released were paid at
                the old rate.
              </p>
              <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-foreground">
                <input
                  type="checkbox"
                  className="size-3.5 accent-amber-600"
                  checked={postRetro}
                  onChange={(e) => setPostRetro(e.target.checked)}
                />
                Post the difference as back pay on the next run
              </label>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[12px]">Reason</Label>
            <Input
              className="h-9 text-[13px]"
              placeholder="e.g. Annual merit increase"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {mutation.error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600 dark:border-red-800/40 dark:bg-red-900/10 dark:text-red-400">
              <HugeiconsIcon
                icon={Alert01Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0"
              />
              <p>{mutation.error.message}</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button size="sm" disabled={!canSubmit} onClick={handleSubmit}>
            {mutation.isPending ? "Saving…" : "Change salary"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Void confirmation ───────────────────────────────────────────────────────

function VoidDialog({
  adjustment,
  onClose,
}: {
  adjustment: SalaryAdjustment
  onClose: () => void
}) {
  const mutation = useVoidSalaryAdjustment()

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Void this adjustment?</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            {adjustment.userName ?? `User #${adjustment.userId}`} will not be{" "}
            {adjustment.netAmount >= 0 ? "paid" : "charged"}{" "}
            <span className="font-semibold text-foreground">
              {fmtPeso(Math.abs(adjustment.netAmount))}
            </span>{" "}
            for &ldquo;{adjustment.reason}&rdquo;
            {adjustment.lines.length > 1
              ? ` (${adjustment.lines.length} parts)`
              : ""}
            .
          </p>
          {adjustment.sourceType === "SALARY_DISPUTE" && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700 dark:border-amber-800/40 dark:bg-amber-900/10 dark:text-amber-400">
              <HugeiconsIcon
                icon={Alert01Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0"
              />
              <p>
                This came from an approved salary dispute. Voiding it leaves
                that dispute approved with nothing behind it — tell the
                employee, or reopen the dispute instead.
              </p>
            </div>
          )}
          <p className="text-[12px] text-muted-foreground">
            The row is kept as void rather than deleted. It cannot be undone; a
            replacement has to be entered as a new adjustment.
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate(adjustment.id, { onSuccess: onClose })
            }
          >
            {mutation.isPending ? "Voiding…" : "Void adjustment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Approve / reject ────────────────────────────────────────────────────────

/**
 * The decision an adjustment waits on.
 *
 * <p>Shows every part before asking, because the net alone doesn't say what is being agreed to —
 * "+₱2,275" could be a raise, or a raise and a clawback the approver would have questioned. A
 * rejection requires a note: "no" with no reason leaves the author nothing to act on.
 */
function DecisionDialog({
  adjustment,
  approve,
  onClose,
}: {
  adjustment: SalaryAdjustment
  approve: boolean
  onClose: () => void
}) {
  const [note, setNote] = useState("")
  const approveMutation = useApproveSalaryAdjustment()
  const rejectMutation = useRejectSalaryAdjustment()
  const busy = approveMutation.isPending || rejectMutation.isPending
  const error = approveMutation.error ?? rejectMutation.error
  const canSubmit = approve || note.trim() !== ""

  function handleSubmit() {
    if (!canSubmit) return
    if (approve) {
      approveMutation.mutate(
        { id: adjustment.id, note: note.trim() || null },
        { onSuccess: onClose }
      )
    } else {
      rejectMutation.mutate(
        { id: adjustment.id, note: note.trim() },
        { onSuccess: onClose }
      )
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {approve ? "Approve adjustment" : "Reject adjustment"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <p className="text-[13px] font-semibold text-foreground">
              {adjustment.userName ?? `User #${adjustment.userId}`}
            </p>
            <p className="text-[12px] text-muted-foreground">
              {adjustment.reason}
            </p>
          </div>

          {/* Every part, not just the net — the net alone doesn't say what is being agreed to. */}
          <div className="space-y-1 rounded-lg border border-border p-3 text-[12px]">
            {adjustment.lines.map((l: AdjustmentLine, i: number) => (
              <div key={i} className="flex items-center justify-between">
                <span className="min-w-0 truncate text-muted-foreground">
                  {l.label}
                </span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    l.earning ? "text-success" : "text-danger"
                  )}
                >
                  {l.earning ? "+" : "−"}
                  {fmtPeso(l.amount)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-border pt-1.5 font-semibold">
              <span className="text-foreground">Net effect on pay</span>
              <span
                className={cn(
                  "tabular-nums",
                  adjustment.netAmount >= 0 ? "text-success" : "text-danger"
                )}
              >
                {fmtSigned(adjustment.netAmount)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[12px]">
              Note{" "}
              {approve ? (
                <span className="text-muted-foreground">(optional)</span>
              ) : (
                <span className="text-red-500">*</span>
              )}
            </Label>
            <Input
              className="h-9 text-[13px]"
              placeholder={
                approve
                  ? "Anything worth recording with the decision…"
                  : "What would need to change? (required)"
              }
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            {approve
              ? "Approving releases it to the next payroll run that covers this employee."
              : "Rejecting is final — a new adjustment would have to be raised instead."}
          </p>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600 dark:border-red-800/40 dark:bg-red-900/10 dark:text-red-400">
              <HugeiconsIcon
                icon={Alert01Icon}
                size={14}
                strokeWidth={1.8}
                className="mt-0.5 shrink-0"
              />
              <p>{error.message}</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant={approve ? "default" : "destructive"}
            className={approve ? "bg-green-600 hover:bg-green-700" : undefined}
            disabled={busy || !canSubmit}
            onClick={handleSubmit}
          >
            {busy
              ? approve
                ? "Approving…"
                : "Rejecting…"
              : approve
                ? "Approve"
                : "Reject"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Main component ──────────────────────────────────────────────────────────

export function SalaryAdjustmentManagementSection() {
  const [statusFilter, setStatusFilter] = useState<
    AdjustmentStatus | undefined
  >("PENDING_APPROVAL")
  const [typeFilter, setTypeFilter] = useState<AdjustmentType | undefined>()
  const [page, setPage] = useState(0)
  const [formTarget, setFormTarget] = useState<{
    existing: SalaryAdjustment | null
  } | null>(null)
  const [voidTarget, setVoidTarget] = useState<SalaryAdjustment | null>(null)
  const [decisionTarget, setDecisionTarget] = useState<{
    row: SalaryAdjustment
    approve: boolean
  } | null>(null)
  const [salaryChangeOpen, setSalaryChangeOpen] = useState(false)

  const q = useSalaryAdjustments({
    status: statusFilter,
    type: typeFilter,
    page,
    size: PAGE_SIZE,
  })
  const items = q.data?.content ?? []
  const total = q.data?.totalElements ?? 0
  const totalPages = q.data?.totalPages ?? 0

  // Aggregated server-side so filtering or paging the table never moves the figures.
  const summaryQ = useAdjustmentSummary()
  const awaitingNet = summaryQ.data?.awaitingApprovalNet ?? 0
  const approvedNet = summaryQ.data?.approvedNet ?? 0
  const postedNet = summaryQ.data?.postedNet ?? 0

  function resetTo(fn: () => void) {
    fn()
    setPage(0)
  }

  return (
    <div className="space-y-5">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[16px] font-bold text-foreground">
            Salary Adjustments
          </h1>
          <p className="text-[12px] text-muted-foreground">
            One-off amounts added to or taken off pay — dispute corrections,
            retro pay, bonuses and recoveries
          </p>
        </div>
        <div className="flex gap-2">
          {/* Two different things, so two buttons: one pays once, the other changes what they
              earn from here on. Collapsing them into one form would blur that. */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setSalaryChangeOpen(true)}
          >
            <HugeiconsIcon icon={MoneyBag02Icon} size={14} strokeWidth={2} />
            Change salary
          </Button>
          <Button size="sm" onClick={() => setFormTarget({ existing: null })}>
            <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />
            New adjustment
          </Button>
        </div>
      </div>

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          title="To approve"
          value={
            <span className="text-warning">
              {summaryQ.data?.awaitingApprovalCount ?? 0}
            </span>
          }
          meta={`${fmtSigned(awaitingNet)} · needs a decision`}
          accent="amber"
          icon={
            <HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={1.8} />
          }
        />
        <StatCard
          title="Approved"
          value={
            <span className="text-blue-500">
              {summaryQ.data?.approvedCount ?? 0}
            </span>
          }
          meta={`${fmtSigned(approvedNet)} · waiting on the next run`}
          accent="blue"
          icon={
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              size={16}
              strokeWidth={1.8}
            />
          }
        />
        <StatCard
          title="Posted"
          value={
            <span className="text-success">
              {summaryQ.data?.postedCount ?? 0}
            </span>
          }
          meta="Carried by a payroll run"
          accent="green"
          icon={
            <HugeiconsIcon icon={Coins01Icon} size={16} strokeWidth={1.8} />
          }
        />
        <StatCard
          title="Posted value"
          value={fmtSigned(postedNet)}
          meta="All time"
          accent="purple"
          icon={
            <HugeiconsIcon icon={Coins01Icon} size={16} strokeWidth={1.8} />
          }
        />
      </div>

      {/* ── Table card ── */}
      <div className="rounded-xl border border-border bg-card shadow-sm">
        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
          <div className="flex flex-wrap rounded-lg border border-border bg-muted/40 p-0.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.label}
                onClick={() => resetTo(() => setStatusFilter(f.value))}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                  statusFilter === f.value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
                {f.value === "PENDING_APPROVAL" &&
                  (summaryQ.data?.awaitingApprovalCount ?? 0) > 0 && (
                    <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                      {summaryQ.data?.awaitingApprovalCount}
                    </span>
                  )}
              </button>
            ))}
          </div>
          <select
            className="h-9 rounded-md border border-border bg-background px-2 text-[13px]"
            value={typeFilter ?? ""}
            onChange={(e) =>
              resetTo(() =>
                setTypeFilter(
                  e.target.value === ""
                    ? undefined
                    : (e.target.value as AdjustmentType)
                )
              )
            }
          >
            <option value="">All types</option>
            {ADJUSTMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ADJUSTMENT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>

        {/* Table */}
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "Employee",
                "Type",
                "Reason",
                "Source",
                "Amount",
                "Status",
                "Run",
                "Created",
                "Actions",
              ].map((h) => (
                <TableHead
                  key={h}
                  className={h === "Actions" ? "text-right" : undefined}
                >
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading ? (
              <>
                {[0, 1, 2, 3].map((i) => (
                  <TableRow key={i}>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-3 w-16" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={9}
                  className="py-12 text-center text-[13px] text-muted-foreground"
                >
                  <div className="flex flex-col items-center gap-2">
                    <HugeiconsIcon
                      icon={Coins01Icon}
                      size={28}
                      strokeWidth={1.3}
                      className="text-muted-foreground/30"
                    />
                    <p>No adjustments here.</p>
                    <p className="text-[12px]">
                      Approving a salary dispute creates one automatically.
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              items.map((r) => (
                <TableRow key={r.id} className="hover:bg-muted/30">
                  <TableCell>
                    <p className="text-[13px] font-medium text-foreground">
                      {r.userName ?? `User #${r.userId}`}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {r.userEmail ?? "—"}
                    </p>
                  </TableCell>

                  <TableCell>
                    {/* A mixed adjustment has no single type — saying so beats picking one. */}
                    <StatusBadge
                      variant={
                        r.type === null
                          ? "gray"
                          : r.netAmount >= 0
                            ? "green"
                            : "red"
                      }
                      dot={false}
                    >
                      {r.type === null
                        ? "Mixed"
                        : ADJUSTMENT_TYPE_LABEL[r.type]}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="max-w-56">
                    <p className="truncate text-[12px] text-foreground">
                      {r.reason}
                    </p>
                    {/* The parts, so one row still explains itself without being opened. */}
                    {r.lines.length > 1 && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {r.lines
                          .map(
                            (l: AdjustmentLine) =>
                              `${l.label} ${l.earning ? "+" : "−"}${fmtPeso(l.amount)}`
                          )
                          .join(" · ")}
                      </p>
                    )}
                  </TableCell>

                  <TableCell className="text-[12px] text-muted-foreground">
                    {ADJUSTMENT_SOURCE_LABEL[r.sourceType] ?? r.sourceType}
                    {r.sourceId !== null && (
                      <span className="text-muted-foreground/70">
                        {" "}
                        #{r.sourceId}
                      </span>
                    )}
                  </TableCell>

                  <TableCell>
                    <span
                      className={cn(
                        "text-[13px] font-bold tabular-nums",
                        r.netAmount >= 0 ? "text-success" : "text-danger"
                      )}
                    >
                      {fmtSigned(r.netAmount)}
                    </span>
                  </TableCell>

                  <TableCell>
                    <StatusBadge variant={ADJUSTMENT_STATUS_COLOR[r.status]}>
                      {ADJUSTMENT_STATUS_LABEL[r.status]}
                    </StatusBadge>
                  </TableCell>

                  <TableCell className="text-[12px] text-muted-foreground">
                    {r.payrollRunPeriod ?? "—"}
                  </TableCell>

                  <TableCell className="text-[12px] text-muted-foreground tabular-nums">
                    {fmtDate(r.createdAt)}
                  </TableCell>

                  {/* Approve/reject where a decision is owed; edit and void only while the
                      money is still unpaid — a posted adjustment is on a payslip, and correcting
                      it means a new, opposite one. */}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {r.status === "PENDING_APPROVAL" && (
                        <>
                          <Button
                            size="icon-xs"
                            variant="outline"
                            className="border-green-300 text-green-600 hover:bg-green-50 dark:border-green-900/40 dark:hover:bg-green-900/20"
                            title="Approve"
                            onClick={() =>
                              setDecisionTarget({ row: r, approve: true })
                            }
                          >
                            <HugeiconsIcon
                              icon={CheckmarkCircle02Icon}
                              size={12}
                              strokeWidth={2}
                            />
                            <span className="sr-only">Approve</span>
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="outline"
                            className="border-red-200 text-red-500 hover:bg-red-50 dark:border-red-900/40 dark:hover:bg-red-900/20"
                            title="Reject"
                            onClick={() =>
                              setDecisionTarget({ row: r, approve: false })
                            }
                          >
                            <HugeiconsIcon
                              icon={Cancel01Icon}
                              size={12}
                              strokeWidth={2}
                            />
                            <span className="sr-only">Reject</span>
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="outline"
                            title="Edit"
                            onClick={() => setFormTarget({ existing: r })}
                          >
                            <HugeiconsIcon
                              icon={Edit02Icon}
                              size={12}
                              strokeWidth={2}
                            />
                            <span className="sr-only">Edit</span>
                          </Button>
                        </>
                      )}
                      {isOpen(r.status) && (
                        <Button
                          size="icon-xs"
                          variant="outline"
                          className="border-red-200 text-red-500 hover:bg-red-50 dark:border-red-900/40 dark:hover:bg-red-900/20"
                          title="Void"
                          onClick={() => setVoidTarget(r)}
                        >
                          <HugeiconsIcon
                            icon={Delete02Icon}
                            size={12}
                            strokeWidth={2}
                          />
                          <span className="sr-only">Void</span>
                        </Button>
                      )}
                      {r.status === "POSTED" && r.postedAt && (
                        <span className="text-[11px] text-muted-foreground">
                          Paid {fmtDate(r.postedAt)}
                        </span>
                      )}
                      {r.status === "REJECTED" && r.decisionNote && (
                        <span
                          className="max-w-40 truncate text-[11px] text-muted-foreground"
                          title={r.decisionNote}
                        >
                          {r.decisionNote}
                        </span>
                      )}
                    </div>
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
              pageSize={PAGE_SIZE}
              setPage={(p) => setPage(p - 1)}
              setPageSize={() => {}}
              pageSizeOptions={[PAGE_SIZE]}
            />
          </div>
        )}
      </div>

      {formTarget && (
        <AdjustmentFormDialog
          existing={formTarget.existing}
          onClose={() => setFormTarget(null)}
        />
      )}
      {voidTarget && (
        <VoidDialog
          adjustment={voidTarget}
          onClose={() => setVoidTarget(null)}
        />
      )}
      {salaryChangeOpen && (
        <SalaryChangeDialog onClose={() => setSalaryChangeOpen(false)} />
      )}
      {decisionTarget && (
        <DecisionDialog
          adjustment={decisionTarget.row}
          approve={decisionTarget.approve}
          onClose={() => setDecisionTarget(null)}
        />
      )}
    </div>
  )
}
