/**
 * A pay package: basic pay plus the named allowances and deductions that go with it.
 *
 * The same shape serves three places that were previously unrelated — the job posting (what a role
 * advertises), the employment contract (what a person negotiated), and the position's payroll setup
 * (the grade, the fallback). Payroll resolves all three through one code path, so the figures a
 * candidate is shown, the figures an offer states, and the figures on the payslip are the same
 * figures rather than three similar-looking sets.
 *
 * Mirrors `PayLine` in wos-common. Deliberately NOT the same type as `PayslipLine`: a PayLine is a
 * rule (possibly a percentage, possibly only on the second cutoff), a PayslipLine is the settled
 * peso result for one period.
 */

export type PayAmountType = "FIXED" | "PERCENTAGE"

export type PaySchedule =
  | "EVERY_PAYROLL"
  | "FIRST_PAYROLL"
  | "SECOND_PAYROLL"
  | "MONTHLY"
  | "QUARTERLY"
  | "ANNUAL"

export interface PayLine {
  name: string
  amount: number
  /** Null is FIXED — the older position setups predate the field. */
  amountType?: PayAmountType | null
  /** Null is EVERY_PAYROLL. */
  schedule?: PaySchedule | null
}

/** Editing shape: amounts stay strings so a half-typed "1." doesn't become NaN mid-keystroke. */
export interface PayLineDraft {
  name: string
  amount: string
  amountType: PayAmountType
  schedule: PaySchedule
}

export interface PayStructure {
  basicAmount: string
  /** hourly | daily | weekly | semi-monthly | monthly | yearly | fixed-price */
  period: string
  allowances: PayLineDraft[]
  deductions: PayLineDraft[]
}

export const PAY_PERIODS = [
  "hourly",
  "daily",
  "weekly",
  "semi-monthly",
  "monthly",
  "yearly",
  "fixed-price",
] as const

export const PAY_SCHEDULE_LABEL: Record<PaySchedule, string> = {
  EVERY_PAYROLL: "Every payroll",
  FIRST_PAYROLL: "First cutoff",
  SECOND_PAYROLL: "Second cutoff",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  ANNUAL: "Annual",
}

export const PAY_SCHEDULES = Object.keys(PAY_SCHEDULE_LABEL) as PaySchedule[]

export const emptyLine = (): PayLineDraft => ({
  name: "",
  amount: "",
  amountType: "FIXED",
  schedule: "EVERY_PAYROLL",
})

export const emptyStructure = (period = "monthly"): PayStructure => ({
  basicAmount: "",
  period,
  allowances: [],
  deductions: [],
})

export function toDrafts(lines: PayLine[] | null | undefined): PayLineDraft[] {
  return (lines ?? []).map((l) => ({
    name: l.name ?? "",
    amount: l.amount == null ? "" : String(l.amount),
    amountType: l.amountType ?? "FIXED",
    schedule: l.schedule ?? "EVERY_PAYROLL",
  }))
}

/** Drops incomplete rows rather than sending `{name: "", amount: NaN}` to the backend. */
export function fromDrafts(drafts: PayLineDraft[]): PayLine[] {
  return drafts
    .filter((d) => d.name.trim() !== "" && d.amount.trim() !== "")
    .map((d) => ({
      name: d.name.trim(),
      amount: Number(d.amount) || 0,
      amountType: d.amountType,
      schedule: d.schedule,
    }))
}

/**
 * What one line is worth against a basic figure. A percentage line is meaningless without it,
 * which is why every total here takes basic as an argument rather than reading it from elsewhere.
 */
export function lineValue(draft: PayLineDraft, basic: number): number {
  const amount = Number(draft.amount) || 0
  return draft.amountType === "PERCENTAGE" ? (basic * amount) / 100 : amount
}

export function sumLines(drafts: PayLineDraft[], basic: number): number {
  return drafts.reduce((total, d) => total + lineValue(d, basic), 0)
}

/**
 * Mirrors `SalaryResolver.toMonthly` in wos-payroll — the table payroll actually pays by. Used for
 * display only; anything acted on is recomputed server-side.
 */
export function toMonthly(amount: number, period: string): number {
  switch ((period ?? "monthly").trim().toLowerCase()) {
    case "hourly":
      return amount * 176
    case "daily":
      return amount * 22
    case "weekly":
      return amount * 4.333
    case "semi-monthly":
    case "semi_monthly":
    case "semimonthly":
      return amount * 2
    case "yearly":
    case "annual":
      return amount / 12
    default:
      return amount
  }
}

/** A project fee, which payroll will not run as a periodic salary. */
export function isFixedPricePeriod(period: string | null | undefined): boolean {
  return (period ?? "").trim().toLowerCase().startsWith("fixed")
}

export interface PayTotals {
  basic: number
  allowances: number
  gross: number
  deductions: number
  /**
   * Gross minus the named deductions only. NOT take-home: statutory contributions and withholding
   * tax are computed by payroll from the monthly basis, and guessing at them here would print a
   * number the payslip then contradicts.
   */
  netBeforeStatutory: number
}

export function payTotals(s: PayStructure): PayTotals {
  const basic = Number(s.basicAmount) || 0
  const allowances = sumLines(s.allowances, basic)
  const deductions = sumLines(s.deductions, basic)
  const gross = basic + allowances
  return {
    basic,
    allowances,
    gross,
    deductions,
    netBeforeStatutory: gross - deductions,
  }
}

/**
 * Names that duplicate something payroll already computes. Matched loosely because the collision
 * is about intent, not spelling — "SSS Contribution", "sss", and "SSS Premium" are all the same
 * thing. Loans are excluded: an "SSS Loan" is a real, separate deduction.
 */
const STATUTORY_PATTERNS = [
  /\bsss\b/i,
  /\bphil\s*health\b/i,
  /\bpag[\s-]?ibig\b/i,
  /\bhdmf\b/i,
  /\bwithholding\b/i,
  /\b(income\s+)?tax\b/i,
  /\bbir\b/i,
]

/**
 * True for a line payroll computes itself from the monthly basis.
 *
 * <p>Such a line is not a decision anyone makes per employee — it follows from the salary — so
 * nothing should offer to edit it. Lives here rather than in the payroll-setup screen that first
 * needed it, because the compensation component needs the same answer.
 */
export function isStatutoryName(name: string): boolean {
  if (!name) return false
  if (/\bloan\b/i.test(name)) return false
  return STATUTORY_PATTERNS.some((re) => re.test(name))
}

/** How an adjustment to a line is expressed: a percentage of it, or a flat peso amount. */
export type AdjustUnit = "PERCENT" | "AMOUNT"

/**
 * A line's amount after nudging it up or down.
 *
 * <p>Percentages are of the line's <em>current</em> value, which is what "give them a 10% raise"
 * means — not 10% of basic, and not 10 percentage points. The result is floored at zero: a pay
 * line that has gone negative is a deduction wearing the wrong label, and every total downstream
 * would quietly invert.
 */
export function adjustAmount(
  current: number,
  input: number,
  unit: AdjustUnit,
  direction: 1 | -1
): number {
  const delta = unit === "PERCENT" ? (current * input) / 100 : input
  const next = current + delta * direction
  return Math.max(0, Math.round(next * 100) / 100)
}

export function peso(n: number): string {
  return `₱${n.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}
