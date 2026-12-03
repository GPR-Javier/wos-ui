import type { AdjustmentType } from "./salary-adjustment-api"
import { api } from "./api"
import type { PageResponse } from "./admin-api"

export type DisputeCategory =
  | "MISSING_SALARY"
  | "INCORRECT_AMOUNT"
  | "MISSING_OVERTIME"
  | "MISSING_ALLOWANCE"
  | "WRONG_DEDUCTION"
  | "TAX_ISSUE"
  | "ATTENDANCE_DISCREPANCY"
  | "HOLIDAY_PAY_ISSUE"
  | "OTHER"

export type DisputeStatus =
  | "DRAFT"
  | "PENDING"
  | "UNDER_REVIEW"
  | "PENDING_DOCUMENTS"
  | "APPROVED"
  | "REJECTED"
  | "CLOSED"
  | "CANCELLED"

export interface DisputeAttachment {
  id: number
  fileName: string
  contentType: string | null
  sizeBytes: number | null
  /** Proxy-relative download path — usable directly as an href; the session cookie travels with it. */
  url: string
  uploadedAt: string | null
}

export interface DisputeSummary {
  /** Count per status — every status present, zeroes included. */
  byStatus: Record<DisputeStatus, number>
  total: number
  /** PENDING + UNDER_REVIEW + PENDING_DOCUMENTS. */
  open: number
  openDiscrepancy: number
}

export interface SalaryDispute {
  id: number
  userId: number
  userName: string
  userEmail: string
  payrollPeriod: string // e.g. "May 1-15, 2025"
  salaryReleaseDate: string // ISO date
  disputeCategory: DisputeCategory
  expectedAmount: number
  receivedAmount: number
  discrepancyAmount: number // computed: expectedAmount - receivedAmount
  reason: string
  status: DisputeStatus
  resolutionNotes: string | null
  reviewedBy: number | null
  reviewedByName: string | null
  reviewedAt: string | null
  /** Download URLs, in upload order. Mirrors `attachments[].url`. */
  attachmentUrls: string[]
  attachments: DisputeAttachment[]
  /**
   * The pay adjustment the approval created in payroll. Non-null is the proof the decision reached
   * payroll; null on an approved dispute means it was settled outside it.
   */
  adjustmentId: number | null
  /** What was actually approved — may differ from the discrepancy the employee claimed. */
  adjustmentAmount: number | null
  createdAt: string
  updatedAt: string
}

export interface CreateDisputePayload {
  payrollPeriod: string
  salaryReleaseDate: string
  disputeCategory: DisputeCategory
  expectedAmount: number
  receivedAmount: number
  reason: string
  isDraft?: boolean
}

/** An edit never moves the dispute's status — `submit` and `resubmit` do that explicitly. */
export type UpdateDisputePayload = Omit<CreateDisputePayload, "isDraft">

export interface ReviewDisputePayload {
  resolutionNotes?: string | null
}

/**
 * Approval, which is where the money is decided too — approving and not paying was the gap this
 * closed. Everything but the note is optional: omitting them pays the claimed discrepancy as a
 * `CORRECTION`.
 */
export interface ApproveDisputePayload {
  resolutionNotes?: string | null
  /** Defaults to `discrepancyAmount` server-side. */
  adjustmentAmount?: number | null
  /** An `AdjustmentType`; `CORRECTION` unless the amount is negative, which implies `RECOVERY`. */
  adjustmentType?: AdjustmentType | null
  /** Approve without any pay adjustment — for a dispute settled outside payroll. */
  skipAdjustment?: boolean
}

export const salaryDisputeApi = {
  // Employee
  createMine: (body: CreateDisputePayload) =>
    api.post<SalaryDispute>("/hr/salary-disputes", body).then((r) => r.data),

  updateMine: (id: number, body: UpdateDisputePayload) =>
    api
      .put<SalaryDispute>(`/hr/salary-disputes/${id}`, body)
      .then((r) => r.data),

  listMine: (
    params: { status?: DisputeStatus; page?: number; size?: number } = {}
  ) =>
    api
      .get<PageResponse<SalaryDispute>>("/hr/salary-disputes/me", {
        params: { page: 0, size: 20, ...params },
      })
      .then((r) => r.data),

  mySummary: () =>
    api
      .get<DisputeSummary>("/hr/salary-disputes/me/summary")
      .then((r) => r.data),

  /** Submits a saved draft for review. */
  submitMine: (id: number) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/submit`)
      .then((r) => r.data),

  /** Answers a documents request — requires at least one attachment on the dispute. */
  resubmitMine: (id: number, message?: string | null) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/resubmit`, {
        message: message ?? null,
      })
      .then((r) => r.data),

  cancelMine: (id: number) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/cancel`)
      .then((r) => r.data),

  // Attachments — shared by both sides; the backend decides who may write.
  uploadAttachments: (id: number, files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append("files", f))
    // Let the browser set the multipart boundary — an explicit JSON content-type
    // (the api instance default) would make Spring reject the body.
    return api
      .post<
        DisputeAttachment[]
      >(`/hr/salary-disputes/${id}/attachments`, form, { headers: { "Content-Type": undefined } })
      .then((r) => r.data)
  },

  listAttachments: (id: number) =>
    api
      .get<DisputeAttachment[]>(`/hr/salary-disputes/${id}/attachments`)
      .then((r) => r.data),

  deleteAttachment: (id: number, attachmentId: number) =>
    api
      .delete<void>(`/hr/salary-disputes/${id}/attachments/${attachmentId}`)
      .then((r) => r.data),

  // Admin / Payroll
  summary: () =>
    api.get<DisputeSummary>("/hr/salary-disputes/summary").then((r) => r.data),

  listAll: (
    params: {
      status?: DisputeStatus
      search?: string
      page?: number
      size?: number
    } = {}
  ) =>
    api
      .get<PageResponse<SalaryDispute>>("/hr/salary-disputes", {
        params: { page: 0, size: 20, ...params },
      })
      .then((r) => r.data),

  markUnderReview: (id: number, resolutionNotes?: string | null) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/review`, {
        resolutionNotes: resolutionNotes ?? null,
      })
      .then((r) => r.data),

  requestDocuments: (id: number, resolutionNotes: string) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/request-documents`, {
        resolutionNotes,
      })
      .then((r) => r.data),

  /** Approves and, unless `skipAdjustment`, creates the pay adjustment in the same call. */
  approve: (id: number, body: ApproveDisputePayload = {}) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/approve`, {
        resolutionNotes: body.resolutionNotes ?? null,
        adjustmentAmount: body.adjustmentAmount ?? null,
        adjustmentType: body.adjustmentType ?? null,
        skipAdjustment: body.skipAdjustment ?? false,
      })
      .then((r) => r.data),

  reject: (id: number, resolutionNotes?: string | null) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/reject`, {
        resolutionNotes: resolutionNotes ?? null,
      })
      .then((r) => r.data),

  close: (id: number, resolutionNotes?: string | null) =>
    api
      .post<SalaryDispute>(`/hr/salary-disputes/${id}/close`, {
        resolutionNotes: resolutionNotes ?? null,
      })
      .then((r) => r.data),
}

// ── Display helpers ────────────────────────────────────────────────────────

export const DISPUTE_CATEGORY_LABEL: Record<DisputeCategory, string> = {
  MISSING_SALARY: "Missing Salary",
  INCORRECT_AMOUNT: "Incorrect Amount",
  MISSING_OVERTIME: "Missing Overtime Pay",
  MISSING_ALLOWANCE: "Missing Allowance",
  WRONG_DEDUCTION: "Wrong Deduction",
  TAX_ISSUE: "Tax Issue",
  ATTENDANCE_DISCREPANCY: "Attendance Discrepancy",
  HOLIDAY_PAY_ISSUE: "Holiday Pay Issue",
  OTHER: "Other",
}

export const DISPUTE_CATEGORY_COLOR: Record<
  DisputeCategory,
  "red" | "amber" | "blue" | "purple" | "green" | "gray" | "cyan"
> = {
  MISSING_SALARY: "red",
  INCORRECT_AMOUNT: "red",
  MISSING_OVERTIME: "amber",
  MISSING_ALLOWANCE: "amber",
  WRONG_DEDUCTION: "purple",
  TAX_ISSUE: "blue",
  ATTENDANCE_DISCREPANCY: "cyan",
  HOLIDAY_PAY_ISSUE: "green",
  OTHER: "gray",
}

/** "412 KB" / "1.3 MB" — attachment rows show a size next to the filename. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || bytes < 0) return ""
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

export const DISPUTE_CATEGORIES: DisputeCategory[] = [
  "MISSING_SALARY",
  "INCORRECT_AMOUNT",
  "MISSING_OVERTIME",
  "MISSING_ALLOWANCE",
  "WRONG_DEDUCTION",
  "TAX_ISSUE",
  "ATTENDANCE_DISCREPANCY",
  "HOLIDAY_PAY_ISSUE",
  "OTHER",
]
