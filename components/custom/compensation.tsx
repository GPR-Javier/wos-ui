"use client"

import React, { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Add01Icon,
  Delete02Icon,
  MinusSignIcon,
} from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import {
  PAY_PERIODS,
  PAY_SCHEDULES,
  PAY_SCHEDULE_LABEL,
  emptyLine,
  isFixedPricePeriod,
  isStatutoryName,
  lineValue,
  payTotals,
  peso,
  toMonthly,
  adjustAmount,
  type AdjustUnit,
  type PayLineDraft,
  type PayStructure,
} from "@/lib/pay-structure"

/**
 * The pay package, as a form and as a statement.
 *
 * One component for both because the figures an offer promises and the figures a payslip pays have
 * to be the same figures — when they were assembled separately they drifted, and an employee
 * comparing their offer to their payslip was the one who found out. {@link CompensationForm} edits
 * a package; {@link CompensationBreakdown} renders it the way the payslip does.
 *
 * Used by the employment contract, the job posting, and the salary-change dialog.
 */

// ── Line editor ─────────────────────────────────────────────────────────────

function LineRows({
  items,
  onChange,
  basic,
  kind,
  /** Deductions can be a percentage of basic and can skip cutoffs; allowances are kept simple. */
  advanced,
}: {
  items: PayLineDraft[]
  onChange: (v: PayLineDraft[]) => void
  basic: number
  kind: "allowance" | "deduction"
  advanced?: boolean
}) {
  function update(idx: number, patch: Partial<PayLineDraft>) {
    onChange(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed py-3 text-center text-[12px] text-muted-foreground italic">
          No {kind}s
        </p>
      ) : (
        items.map((item, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <Input
                className="h-8 min-w-0 flex-1 text-[13px]"
                placeholder={
                  kind === "allowance"
                    ? "e.g. Transportation, Meal, Rice…"
                    : "e.g. Salary loan, Cash advance…"
                }
                value={item.name}
                onChange={(e) => update(idx, { name: e.target.value })}
              />
              {advanced && (
                <button
                  type="button"
                  onClick={() =>
                    update(idx, {
                      amountType:
                        item.amountType === "FIXED" ? "PERCENTAGE" : "FIXED",
                    })
                  }
                  className="h-8 w-9 shrink-0 rounded-lg border text-[12px] font-medium text-muted-foreground hover:bg-muted"
                  title={
                    item.amountType === "FIXED"
                      ? "Fixed amount — switch to a percentage of basic"
                      : "Percentage of basic — switch to a fixed amount"
                  }
                >
                  {item.amountType === "FIXED" ? "₱" : "%"}
                </button>
              )}
              <div className="relative w-28 shrink-0">
                {(!advanced || item.amountType === "FIXED") && (
                  <span className="absolute top-1/2 left-2.5 -translate-y-1/2 text-[12px] text-muted-foreground">
                    ₱
                  </span>
                )}
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className={cn(
                    "h-8 text-[13px] tabular-nums",
                    (!advanced || item.amountType === "FIXED") && "pl-6"
                  )}
                  placeholder="0"
                  value={item.amount}
                  onChange={(e) => update(idx, { amount: e.target.value })}
                />
              </div>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                className="flex size-7 shrink-0 items-center justify-center rounded-lg border text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
                title={`Remove ${kind}`}
              >
                <HugeiconsIcon icon={Delete02Icon} size={12} strokeWidth={2} />
              </button>
            </div>
            {advanced && (
              <div className="flex items-center gap-2 pl-1">
                <select
                  className="h-7 rounded-md border border-border bg-background px-1.5 text-[11px]"
                  value={item.schedule}
                  onChange={(e) =>
                    update(idx, {
                      schedule: e.target.value as PayLineDraft["schedule"],
                    })
                  }
                >
                  {PAY_SCHEDULES.map((s) => (
                    <option key={s} value={s}>
                      {PAY_SCHEDULE_LABEL[s]}
                    </option>
                  ))}
                </select>
                {/* A percentage is unreadable until it's resolved against basic. */}
                {item.amountType === "PERCENTAGE" && (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    = {peso(lineValue(item, basic))}
                  </span>
                )}
              </div>
            )}
          </div>
        ))
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 text-[12px]"
        onClick={() => onChange([...items, emptyLine()])}
      >
        <HugeiconsIcon
          icon={Add01Icon}
          size={12}
          strokeWidth={2}
          className="mr-1"
        />
        Add {kind}
      </Button>
    </div>
  )
}

// ── Editable form ───────────────────────────────────────────────────────────

export function CompensationForm({
  value,
  onChange,
  /** A posting advertises a range, so its "basic" is handled by the caller. */
  hideBasic,
  /** Deductions rarely belong on a job posting. */
  hideDeductions,
  className,
}: {
  value: PayStructure
  onChange: (v: PayStructure) => void
  hideBasic?: boolean
  hideDeductions?: boolean
  className?: string
}) {
  const totals = payTotals(value)
  const fixedPrice = isFixedPricePeriod(value.period)

  function set<K extends keyof PayStructure>(k: K, v: PayStructure[K]) {
    onChange({ ...value, [k]: v })
  }

  return (
    <div className={cn("space-y-4", className)}>
      {!hideBasic && (
        <div className="space-y-1.5">
          <Label className="text-[12px]">Basic pay</Label>
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <span className="absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-muted-foreground">
                ₱
              </span>
              <Input
                type="number"
                min={0}
                step="0.01"
                className="h-9 pl-6 text-[13px] tabular-nums"
                placeholder="0.00"
                value={value.basicAmount}
                onChange={(e) => set("basicAmount", e.target.value)}
              />
            </div>
            <select
              className="h-9 w-36 shrink-0 rounded-md border border-border bg-background px-2 text-[13px]"
              value={value.period}
              onChange={(e) => set("period", e.target.value)}
            >
              {PAY_PERIODS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          {/* The period drives every statutory figure downstream, so the consequence is stated. */}
          {fixedPrice ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              A fixed-price contract is not paid through payroll runs — no
              payslips, no statutory contributions.
            </p>
          ) : (
            value.period !== "monthly" &&
            totals.basic > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {peso(toMonthly(totals.basic, value.period))} per month
                equivalent, which is what statutory deductions are computed on.
              </p>
            )
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label className="text-[12px]">Allowances</Label>
        <LineRows
          items={value.allowances}
          onChange={(v) => set("allowances", v)}
          basic={totals.basic}
          kind="allowance"
        />
      </div>

      {!hideDeductions && (
        <div className="space-y-1.5">
          <Label className="text-[12px]">Deductions</Label>
          <LineRows
            items={value.deductions}
            onChange={(v) => set("deductions", v)}
            basic={totals.basic}
            kind="deduction"
            advanced
          />
          <p className="text-[11px] text-muted-foreground">
            Company items only. SSS, PhilHealth, Pag-IBIG and withholding tax
            are computed by payroll and must not be added here.
          </p>
        </div>
      )}

      {(totals.gross > 0 || totals.deductions > 0) && (
        <CompensationTotals totals={totals} hideBasic={hideBasic} />
      )}
    </div>
  )
}

function CompensationTotals({
  totals,
  hideBasic,
}: {
  totals: ReturnType<typeof payTotals>
  hideBasic?: boolean
}) {
  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/20 p-3 text-[12px]">
      {!hideBasic && <Row label="Basic pay" value={peso(totals.basic)} />}
      <Row label="Allowances" value={peso(totals.allowances)} tone="up" />
      <Row label="Gross pay" value={peso(totals.gross)} strong />
      {totals.deductions > 0 && (
        <>
          <Row
            label="Company deductions"
            value={peso(totals.deductions)}
            tone="down"
          />
          <Row
            label="Before statutory"
            value={peso(totals.netBeforeStatutory)}
            strong
          />
          {/* Said plainly, because a number labelled "net" that isn't take-home is worse
              than no number at all. */}
          <p className="pt-1 text-[11px] text-muted-foreground">
            Statutory contributions and withholding tax are applied by payroll
            on top of this.
          </p>
        </>
      )}
    </div>
  )
}

function Row({
  label,
  value,
  strong,
  tone,
}: {
  label: string
  value: string
  strong?: boolean
  tone?: "up" | "down"
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between",
        strong && "border-t border-border pt-1 font-semibold"
      )}
    >
      <span className={strong ? "text-foreground" : "text-muted-foreground"}>
        {label}
      </span>
      <span
        className={cn(
          "tabular-nums",
          tone === "up" && "text-success",
          tone === "down" && "text-danger",
          strong && "font-bold text-foreground"
        )}
      >
        {tone === "up" ? "+" : tone === "down" ? "−" : ""}
        {value}
      </span>
    </div>
  )
}

/** One line of the breakdown. The adjust controls only take space when a row is editable. */
function BreakdownRow({
  label,
  amount,
  tone,
  strong,
  adjust,
  note,
}: {
  label: string
  amount: string
  tone?: "up" | "down"
  strong?: boolean
  adjust?: React.ReactNode
  /** Short aside after the label, e.g. why a row has no adjust control. */
  note?: string
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <span
        className={cn(
          "min-w-0 truncate",
          strong ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        {label}
        {note && (
          <span className="ml-1.5 text-[11px] text-muted-foreground/70 italic">
            {note}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {adjust}
        <span
          className={cn(
            "tabular-nums",
            strong && "font-semibold text-foreground",
            tone === "up" && "text-success",
            tone === "down" && "text-danger"
          )}
        >
          {amount}
        </span>
      </span>
    </div>
  )
}

// ── Inline adjust control ───────────────────────────────────────────────────

/**
 * The green + / red − pair that nudges one pay line, with the amount typed into a popover.
 *
 * <p>Two buttons rather than one signed field: raising and cutting someone's pay are different
 * decisions, and making the direction a deliberate click means a stray minus can't turn a raise
 * into a cut. The unit toggle sits inside the popover because "+10" is ambiguous until you say
 * whether it is pesos or percent — and a 10% raise on a ₱50,000 salary is ₱5,000, not ₱10.
 */
function AdjustButtons({
  current,
  label,
  onApply,
}: {
  current: number
  label: string
  onApply: (next: number) => void
}) {
  const [open, setOpen] = useState<null | 1 | -1>(null)
  const [input, setInput] = useState("")
  const [unit, setUnit] = useState<AdjustUnit>("PERCENT")

  const parsed = Number(input)
  const valid = input.trim() !== "" && Number.isFinite(parsed) && parsed > 0
  const direction = open ?? 1
  const next = valid ? adjustAmount(current, parsed, unit, direction) : current
  const delta = next - current

  function close() {
    setOpen(null)
    setInput("")
  }

  function apply() {
    if (!valid) return
    onApply(next)
    close()
  }

  return (
    // Only the close half is handled here. Both buttons are triggers on one popover, so letting
    // this set the direction on open would clobber the −1 the red button just set.
    <Popover
      open={open !== null}
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <span className="inline-flex items-center gap-1">
        <PopoverTrigger asChild>
          <button
            type="button"
            onClick={() => setOpen(1)}
            title={`Increase ${label}`}
            className="flex size-5 items-center justify-center rounded-md border border-green-300 text-green-600 transition-colors hover:bg-green-50 dark:border-green-900/50 dark:text-green-400 dark:hover:bg-green-900/20"
          >
            <HugeiconsIcon icon={Add01Icon} size={11} strokeWidth={2.5} />
            <span className="sr-only">Increase {label}</span>
          </button>
        </PopoverTrigger>
        <PopoverTrigger asChild>
          <button
            type="button"
            onClick={() => setOpen(-1)}
            title={`Decrease ${label}`}
            className="flex size-5 items-center justify-center rounded-md border border-red-300 text-red-500 transition-colors hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-900/20"
          >
            <HugeiconsIcon icon={MinusSignIcon} size={11} strokeWidth={2.5} />
            <span className="sr-only">Decrease {label}</span>
          </button>
        </PopoverTrigger>
      </span>

      {/* Not portalled: this lives inside a modal Dialog, which marks everything outside its own
          content inert — a portalled popover renders on document.body, so Apply would do nothing. */}
      <PopoverContent portal={false} align="end" className="w-64">
        <p className="mb-2 text-[12px] font-semibold text-foreground">
          {direction === 1 ? "Increase" : "Decrease"} {label}
        </p>

        {/* Input group: the amount, then what the amount means. */}
        <div className="flex">
          <Input
            autoFocus
            type="number"
            min={0}
            step="0.01"
            className="h-8 rounded-r-none text-[13px] tabular-nums"
            placeholder="0"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply()
              if (e.key === "Escape") close()
            }}
          />
          <div className="flex shrink-0 overflow-hidden rounded-r-md border border-l-0 border-input">
            {(["PERCENT", "AMOUNT"] as AdjustUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnit(u)}
                className={cn(
                  "w-8 text-[12px] font-medium transition-colors",
                  unit === u
                    ? "bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground hover:bg-muted"
                )}
                title={
                  u === "PERCENT" ? "Percent of this line" : "Exact amount"
                }
              >
                {u === "PERCENT" ? "%" : "₱"}
              </button>
            ))}
          </div>
        </div>

        {/* The resolved figure, because a percentage is not a number anyone can check. */}
        <div className="mt-2 flex items-center justify-between rounded-lg bg-muted/50 px-2.5 py-1.5 text-[12px]">
          <span className="text-muted-foreground tabular-nums">
            {peso(current)} →
          </span>
          <span className="font-bold text-foreground tabular-nums">
            {peso(next)}
          </span>
        </div>
        {valid && (
          <p
            className={cn(
              "mt-1 text-right text-[11px] tabular-nums",
              delta >= 0 ? "text-success" : "text-danger"
            )}
          >
            {delta >= 0 ? "+" : "−"}
            {peso(Math.abs(delta))}
            {current > 0 &&
              ` · ${delta >= 0 ? "+" : "−"}${Math.abs((delta / current) * 100).toFixed(1)}%`}
          </p>
        )}
        {/* Floored at zero — a negative pay line is a deduction wearing the wrong label. */}
        {valid && next === 0 && current > 0 && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            That takes the line to zero.
          </p>
        )}

        <div className="mt-2 flex justify-end gap-1.5">
          <Button size="xs" variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button size="xs" disabled={!valid} onClick={apply}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ── Read-only breakdown ─────────────────────────────────────────────────────

/**
 * The package as a payslip states it: earnings, then deductions, then the total.
 *
 * Deliberately the same grouping and wording as the payslip renderer, so someone comparing an
 * offer against their first payslip is reading the same document twice rather than two documents.
 */
export function CompensationBreakdown({
  value,
  title = "Compensation",
  /** Where the figures came from, e.g. "Contract EC-0012" — worth stating when it isn't obvious. */
  source,
  /**
   * Supply this and every line grows a green + / red − pair that edits it in place. Omit it and
   * the breakdown is a statement of fact, which is what it should be anywhere the figures are
   * being reported rather than decided.
   */
  onChange,
  /**
   * The other meaning of the same control: report the nudge instead of applying it.
   *
   * <p>Where a package is being decided (a raise), + and − edit the line — that is {@link onChange}.
   * Where a one-off adjustment is being decided, the line itself must not move; the point of the
   * nudge is to size the adjustment against real pay ("+10% of basic" = ₱5,000). Pass this and the
   * popover hands back the delta instead.
   */
  onAdjust,
  /**
   * Pay lines that already have an adjustment staged against them, by label.
   *
   * <p>Their + / − are removed and the row is marked "adjusted below": a second part against the
   * same line produces two identically labelled rows on the payslip, which reads as a mistake even
   * when it isn't. Changing the amount belongs in the staged part, where the figure actually is.
   */
  adjustedLabels,
  className,
}: {
  value: PayStructure
  title?: string
  source?: string
  onChange?: (v: PayStructure) => void
  adjustedLabels?: Set<string>
  onAdjust?: (nudge: {
    label: string
    current: number
    next: number
    delta: number
  }) => void
  className?: string
}) {
  const editable =
    typeof onChange === "function" || typeof onAdjust === "function"
  const totals = payTotals(value)

  /**
   * True once a line has an adjustment staged against it.
   *
   * <p>Its controls are removed rather than disabled — a button that is visible but refuses is
   * noise, and the staged part below is where the amount now lives. The row keeps a note, the
   * same way a statutory line explains why it has nothing to click.
   */
  function isClosed(label: string): boolean {
    return adjustedLabels?.has(label) ?? false
  }

  /** Apply the nudge to the line, or hand it to the caller — never both. */
  function nudge(
    label: string,
    current: number,
    next: number,
    apply: () => void
  ) {
    if (onAdjust) onAdjust({ label, current, next, delta: next - current })
    else apply()
  }

  function setLine(
    side: "allowances" | "deductions",
    idx: number,
    next: number
  ) {
    if (!onChange) return
    onChange({
      ...value,
      [side]: value[side].map((l, i) =>
        i === idx ? { ...l, amount: String(next) } : l
      ),
    })
  }
  // Indices are carried through the filter so an edit lands on the right line — the rendered
  // list is shorter than the stored one whenever a zero or unnamed row is dropped.
  // When editable, a zero line is kept: hiding the row you just zeroed would strand it.
  const keep = (l: PayLineDraft) =>
    l.name.trim() !== "" && (editable || lineValue(l, totals.basic) !== 0)
  const allowances = value.allowances
    .map((l, idx) => ({ l, idx }))
    .filter(({ l }) => keep(l))
  const deductions = value.deductions
    .map((l, idx) => ({ l, idx }))
    .filter(({ l }) => keep(l))

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card",
        className
      )}
    >
      <div className="flex items-baseline justify-between border-b border-border bg-muted/40 px-4 py-2">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {title}
        </p>
        {source && (
          <p className="text-[11px] text-muted-foreground">{source}</p>
        )}
      </div>

      <div className="px-4 py-3 text-[13px]">
        <BreakdownRow
          label="Basic pay"
          amount={peso(totals.basic)}
          strong
          note={isClosed("basic pay") ? "adjusted below" : undefined}
          adjust={
            editable &&
            !isClosed("basic pay") && (
              <AdjustButtons
                current={totals.basic}
                label="basic pay"
                onApply={(next) =>
                  nudge("basic pay", totals.basic, next, () =>
                    onChange?.({ ...value, basicAmount: String(next) })
                  )
                }
              />
            )
          }
        />

        {allowances.map(({ l, idx }) => (
          <BreakdownRow
            key={idx}
            label={l.name}
            note={isClosed(l.name) ? "adjusted below" : undefined}
            amount={`+${peso(lineValue(l, totals.basic))}`}
            tone="up"
            adjust={
              editable &&
              !isClosed(l.name) && (
                <AdjustButtons
                  current={lineValue(l, totals.basic)}
                  label={l.name}
                  onApply={(next) =>
                    nudge(l.name, lineValue(l, totals.basic), next, () =>
                      setLine("allowances", idx, next)
                    )
                  }
                />
              )
            }
          />
        ))}

        <div className="mt-1 flex items-center justify-between border-t border-border pt-1.5">
          <span className="font-semibold text-foreground">Gross pay</span>
          <span className="font-bold text-foreground tabular-nums">
            {peso(totals.gross)}
          </span>
        </div>

        {deductions.length > 0 && (
          <>
            <p className="mt-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Deductions
            </p>
            {deductions.map(({ l, idx }) => (
              <BreakdownRow
                key={idx}
                label={l.name}
                // Says why there is nothing to click, rather than leaving a silent gap.
                note={
                  isStatutoryName(l.name)
                    ? "computed by payroll"
                    : isClosed(l.name)
                      ? "adjusted below"
                      : undefined
                }
                amount={`−${peso(lineValue(l, totals.basic))}`}
                tone="down"
                // No adjust control on a statutory line: payroll derives it from the monthly basis, so
                // it isn't a per-employee decision and an edit here would be overwritten by the
                // next run anyway.
                adjust={
                  editable &&
                  !isStatutoryName(l.name) &&
                  !isClosed(l.name) && (
                    <AdjustButtons
                      current={lineValue(l, totals.basic)}
                      label={l.name}
                      onApply={(next) =>
                        nudge(l.name, lineValue(l, totals.basic), next, () =>
                          setLine("deductions", idx, next)
                        )
                      }
                    />
                  )
                }
              />
            ))}
          </>
        )}
      </div>

      <div className="border-t border-border bg-muted/30 px-4 py-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium text-foreground">
            {deductions.length > 0 ? "Before statutory" : "Gross pay"}
          </span>
          <span className="text-[15px] font-bold text-success tabular-nums">
            {peso(totals.netBeforeStatutory)}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          SSS, PhilHealth, Pag-IBIG and withholding tax are applied by payroll.
        </p>
      </div>
    </div>
  )
}
