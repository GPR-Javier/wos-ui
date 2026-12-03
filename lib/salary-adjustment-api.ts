import { api } from "./api"
import type { PageResponse } from "./admin-api"
import type { PayLine } from "./pay-structure"

/**
 * One-off pay adjustments — the rail that carries a decision about someone's pay into their
 * payslip. Owned by wos-payroll (the payslip builder is what consumes them), so these live under
 * `/payroll`, not `/hr`.
 */

/**
 * Direction is a property of the type, never a separate field: a BONUS is always an earning, a
 * RECOVERY always a deduction. {@link ADJUSTMENT_IS_EARNING} is the one mapping, mirroring
 * `AdjustmentType.earning()` on the backend.
 */
export type AdjustmentType =
  | "CORRECTION"
  | "RETRO"
  | "BONUS"
  | "REIMBURSEMENT"
  | "RECOVERY"
  | "DEDUCTION"

/**
 * An adjustment moves someone's pay, so proposing one and agreeing to it are separate acts: only
 * APPROVED rows are ever carried by a payroll run.
 */
export type AdjustmentStatus =
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "POSTED"
  | "VOID"

/** One part of an adjustment — one decision usually touches more than one pay line. */
export interface AdjustmentLine {
  /** Becomes the payslip line label, so it reads as an explanation. */
  label: string
  type: AdjustmentType
  /** True when this part adds to pay. Sent by the backend so the sign is decided in one place. */
  earning: boolean
  /** Always positive; the type carries the direction. */
  amount: number
}

export interface SalaryAdjustment {
  id: number
  userId: number
  userName: string | null
  userEmail: string | null
  /** Null when the parts disagree on direction — read `lines` instead. */
  type: AdjustmentType | null
  /** The whole adjustment signed: positive adds to pay, negative takes away. */
  netAmount: number
  /** The parts. Always at least one, even for a row written before parts existed. */
  lines: AdjustmentLine[]
  /** What the whole adjustment is for — the heading over its parts. */
  reason: string
  status: AdjustmentStatus
  /** `MANUAL`, or the record that caused it (`SALARY_DISPUTE`). */
  sourceType: string
  sourceId: number | null
  payrollRunId: number | null
  payrollRunPeriod: string | null
  payslipId: number | null
  postedAt: string | null
  approvedByUserId: number | null
  approvedByName: string | null
  approvedAt: string | null
  /** The approver's note. Always present on a rejection. */
  decisionNote: string | null
  createdByUserId: number | null
  createdAt: string
}

export interface AdjustmentSummary {
  /** Proposed, needing someone to decide. */
  awaitingApprovalCount: number
  awaitingApprovalNet: number
  /** Agreed, waiting only for the next run. */
  approvedCount: number
  approvedNet: number
  postedCount: number
  postedNet: number
}

export interface AdjustmentLinePayload {
  label: string
  type: AdjustmentType
  amount: number
}

export interface CreateAdjustmentPayload {
  userId: number
  /** The heading over the parts. */
  reason: string
  lines: AdjustmentLinePayload[]
}

export type UpdateAdjustmentPayload = Omit<CreateAdjustmentPayload, "userId">

/**
 * An employee's pay as payroll resolves it today — contract first, then the position's salary
 * grade and its allowance/deduction defaults.
 *
 * Fetched rather than derived on purpose. Resolution lives in `SalaryResolver` and
 * `resolvePackageLines`; a second copy out here got it half right and showed ₱0.00 for an
 * employee whose payslip said ₱50,000, because their salary sits on the position grade.
 */
export interface PayPackage {
  userId: number
  basicAmount: number
  period: string
  /** Normalised to monthly the same way statutory deductions are computed. */
  monthlyEquivalent: number
  /** "Contract (monthly)" or "Position salary grade" — says which rule supplied the figure. */
  source: string | null
  contractId: number | null
  contractNumber: string | null
  effectiveFrom: string | null
  allowances: PayLine[]
  deductions: PayLine[]
  /** Non-null when payroll cannot pay this employee at all, with the reason. */
  problem: string | null
}

export const payrollPayPackage = (userId: number) =>
  api
    .get<PayPackage>(`/payroll/employees/${userId}/pay-package`)
    .then((r) => r.data)

export const salaryAdjustmentApi = {
  list: (
    params: {
      status?: AdjustmentStatus
      type?: AdjustmentType
      userId?: number
      page?: number
      size?: number
    } = {}
  ) =>
    api
      .get<PageResponse<SalaryAdjustment>>("/payroll/salary-adjustments", {
        params: { page: 0, size: 20, ...params },
      })
      .then((r) => r.data),

  summary: () =>
    api
      .get<AdjustmentSummary>("/payroll/salary-adjustments/summary")
      .then((r) => r.data),

  get: (id: number) =>
    api
      .get<SalaryAdjustment>(`/payroll/salary-adjustments/${id}`)
      .then((r) => r.data),

  create: (body: CreateAdjustmentPayload) =>
    api
      .post<SalaryAdjustment>("/payroll/salary-adjustments", body)
      .then((r) => r.data),

  /**
   * Several adjustments from one pass over an employee's pay, applied atomically. They came from
   * a single decision, so half of them landing is worse than none.
   */
  createBatch: (adjustments: CreateAdjustmentPayload[]) =>
    api
      .post<SalaryAdjustment[]>("/payroll/salary-adjustments/batch", {
        adjustments,
      })
      .then((r) => r.data),

  update: (id: number, body: UpdateAdjustmentPayload) =>
    api
      .put<SalaryAdjustment>(`/payroll/salary-adjustments/${id}`, body)
      .then((r) => r.data),

  /** Agrees to it. Only now will a payroll run carry it. */
  approve: (id: number, note?: string | null) =>
    api
      .post<SalaryAdjustment>(`/payroll/salary-adjustments/${id}/approve`, {
        note: note ?? null,
      })
      .then((r) => r.data),

  /** Turns it down. The note is required — it is what tells the author what to change. */
  reject: (id: number, note: string) =>
    api
      .post<SalaryAdjustment>(`/payroll/salary-adjustments/${id}/reject`, {
        note,
      })
      .then((r) => r.data),

  /** Withdraws an unpaid adjustment. Not a delete — the withdrawal is itself worth keeping. */
  void: (id: number) =>
    api
      .post<SalaryAdjustment>(`/payroll/salary-adjustments/${id}/void`)
      .then((r) => r.data),
}

// ── Display helpers ────────────────────────────────────────────────────────

export const ADJUSTMENT_TYPE_LABEL: Record<AdjustmentType, string> = {
  CORRECTION: "Correction",
  RETRO: "Retro pay",
  BONUS: "Bonus",
  REIMBURSEMENT: "Reimbursement",
  RECOVERY: "Recovery",
  DEDUCTION: "Deduction",
}

/** What each type is for, shown under the type picker so the choice isn't guesswork. */
export const ADJUSTMENT_TYPE_HINT: Record<AdjustmentType, string> = {
  CORRECTION: "An under- or over-payment being put right",
  RETRO: "Pay for a period already closed — a backdated raise",
  BONUS: "A discretionary one-off addition",
  REIMBURSEMENT: "Money the employee laid out, paid back",
  RECOVERY: "Clawback of an overpayment already released",
  DEDUCTION: "An agreed one-off deduction",
}

/** Mirrors `AdjustmentType.earning()`; `earning` on a fetched row is authoritative over this. */
export const ADJUSTMENT_IS_EARNING: Record<AdjustmentType, boolean> = {
  CORRECTION: true,
  RETRO: true,
  BONUS: true,
  REIMBURSEMENT: true,
  RECOVERY: false,
  DEDUCTION: false,
}

export const ADJUSTMENT_TYPES: AdjustmentType[] = [
  "CORRECTION",
  "RETRO",
  "BONUS",
  "REIMBURSEMENT",
  "RECOVERY",
  "DEDUCTION",
]

export const ADJUSTMENT_STATUS_LABEL: Record<AdjustmentStatus, string> = {
  PENDING_APPROVAL: "Awaiting approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  POSTED: "Posted",
  VOID: "Void",
}

export const ADJUSTMENT_STATUS_COLOR: Record<
  AdjustmentStatus,
  "amber" | "green" | "gray" | "red" | "blue"
> = {
  PENDING_APPROVAL: "amber",
  APPROVED: "blue",
  REJECTED: "red",
  POSTED: "green",
  VOID: "gray",
}

/** Not yet paid and not yet decided against — still changeable. */
export const isOpen = (s: AdjustmentStatus) =>
  s === "PENDING_APPROVAL" || s === "APPROVED"

/** Where a row came from, for the source column. `MANUAL` needs no explanation. */
export const ADJUSTMENT_SOURCE_LABEL: Record<string, string> = {
  MANUAL: "Entered manually",
  SALARY_DISPUTE: "Salary dispute",
  EXPENSE_REPORT: "Expense report",
}
