import { describe, it, expect, beforeEach, vi } from "vitest"

// Mock the axios `api` instance — every method resolves with a canned axios-like response.
vi.mock("@/lib/api", () => {
  const api = {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: undefined })),
  }
  return { api }
})

import { api } from "@/lib/api"
import {
  salaryDisputeApi,
  formatFileSize,
  DISPUTE_CATEGORIES,
  DISPUTE_CATEGORY_LABEL,
  DISPUTE_CATEGORY_COLOR,
  type CreateDisputePayload,
} from "@/lib/salary-dispute-api"

const mockApi = api as unknown as {
  get: ReturnType<typeof vi.fn>
  post: ReturnType<typeof vi.fn>
  put: ReturnType<typeof vi.fn>
  delete: ReturnType<typeof vi.fn>
}

/** Deep-scan any value for a `companyId` key — the client must never leak one. */
function containsCompanyId(value: unknown): boolean {
  if (value == null || typeof value !== "object") return false
  if (Object.prototype.hasOwnProperty.call(value, "companyId")) return true
  return Object.values(value as Record<string, unknown>).some(containsCompanyId)
}

const payload: CreateDisputePayload = {
  payrollPeriod: "May 1-15, 2025",
  salaryReleaseDate: "2025-05-20",
  disputeCategory: "MISSING_OVERTIME",
  expectedAmount: 24000,
  receivedAmount: 21500,
  reason: "Approved OT for May 8 was not paid",
  isDraft: false,
}

describe("salaryDisputeApi client", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // ── Employee writes ──

  it("createMine POSTs to /hr/salary-disputes with the payload body", async () => {
    await salaryDisputeApi.createMine(payload)
    expect(mockApi.post).toHaveBeenCalledWith("/hr/salary-disputes", payload)
  })

  it("updateMine PUTs to /hr/salary-disputes/{id}", async () => {
    const { isDraft: _isDraft, ...body } = payload
    await salaryDisputeApi.updateMine(42, body)
    expect(mockApi.put).toHaveBeenCalledWith("/hr/salary-disputes/42", body)
  })

  it("submitMine POSTs to /hr/salary-disputes/{id}/submit", async () => {
    await salaryDisputeApi.submitMine(3)
    expect(mockApi.post).toHaveBeenCalledWith("/hr/salary-disputes/3/submit")
  })

  it("resubmitMine POSTs the message to /hr/salary-disputes/{id}/resubmit", async () => {
    await salaryDisputeApi.resubmitMine(5, "Payslip attached")
    expect(mockApi.post).toHaveBeenCalledWith(
      "/hr/salary-disputes/5/resubmit",
      { message: "Payslip attached" }
    )
  })

  it("resubmitMine sends an explicit null when no message is given", async () => {
    await salaryDisputeApi.resubmitMine(5)
    expect(mockApi.post).toHaveBeenCalledWith(
      "/hr/salary-disputes/5/resubmit",
      { message: null }
    )
  })

  it("cancelMine POSTs to /hr/salary-disputes/{id}/cancel", async () => {
    await salaryDisputeApi.cancelMine(9)
    expect(mockApi.post).toHaveBeenCalledWith("/hr/salary-disputes/9/cancel")
  })

  // ── Reads ──

  it("listMine defaults page/size and forwards filters", async () => {
    mockApi.get.mockResolvedValueOnce({ data: { content: [] } })
    await salaryDisputeApi.listMine({ status: "PENDING" })
    expect(mockApi.get).toHaveBeenCalledWith("/hr/salary-disputes/me", {
      params: { page: 0, size: 20, status: "PENDING" },
    })
  })

  it("listAll defaults page/size and forwards the employee search", async () => {
    mockApi.get.mockResolvedValueOnce({ data: { content: [] } })
    await salaryDisputeApi.listAll({ search: "cruz", page: 2 })
    expect(mockApi.get).toHaveBeenCalledWith("/hr/salary-disputes", {
      params: { page: 2, size: 20, search: "cruz" },
    })
  })

  it("summary endpoints hit the aggregate routes, not the listings", async () => {
    await salaryDisputeApi.mySummary()
    await salaryDisputeApi.summary()
    expect(mockApi.get).toHaveBeenNthCalledWith(
      1,
      "/hr/salary-disputes/me/summary"
    )
    expect(mockApi.get).toHaveBeenNthCalledWith(
      2,
      "/hr/salary-disputes/summary"
    )
  })

  // ── Admin review actions ──

  it.each([
    ["markUnderReview", "review"],
    ["reject", "reject"],
    ["close", "close"],
  ] as const)("%s POSTs to the %s route with notes", async (fn, route) => {
    await salaryDisputeApi[fn](11, "ok")
    expect(mockApi.post).toHaveBeenCalledWith(
      `/hr/salary-disputes/11/${route}`,
      { resolutionNotes: "ok" }
    )
  })

  it.each([["markUnderReview"], ["reject"], ["close"]] as const)(
    "%s coerces an omitted note to null",
    async (fn) => {
      await salaryDisputeApi[fn](11)
      expect(mockApi.post.mock.calls[0][1]).toEqual({ resolutionNotes: null })
    }
  )

  // Approve takes an object, not a bare note: it decides the pay adjustment as well as the
  // outcome, so the amount and type travel with it.
  it("approve POSTs the note and the adjustment it should create", async () => {
    await salaryDisputeApi.approve(11, {
      resolutionNotes: "ok",
      adjustmentAmount: 2500,
      adjustmentType: "CORRECTION",
    })
    expect(mockApi.post).toHaveBeenCalledWith(
      "/hr/salary-disputes/11/approve",
      {
        resolutionNotes: "ok",
        adjustmentAmount: 2500,
        adjustmentType: "CORRECTION",
        skipAdjustment: false,
      }
    )
  })

  it("approve nulls an omitted amount and type so the backend falls back to the discrepancy", async () => {
    await salaryDisputeApi.approve(11)
    expect(mockApi.post.mock.calls[0][1]).toEqual({
      resolutionNotes: null,
      adjustmentAmount: null,
      adjustmentType: null,
      skipAdjustment: false,
    })
  })

  it("approve passes skipAdjustment through for a dispute settled outside payroll", async () => {
    await salaryDisputeApi.approve(11, { skipAdjustment: true })
    expect(mockApi.post.mock.calls[0][1]).toMatchObject({
      skipAdjustment: true,
    })
  })

  it("requestDocuments POSTs the required note", async () => {
    await salaryDisputeApi.requestDocuments(12, "Send the payslip PDF")
    expect(mockApi.post).toHaveBeenCalledWith(
      "/hr/salary-disputes/12/request-documents",
      { resolutionNotes: "Send the payslip PDF" }
    )
  })

  // ── Attachments ──

  it("uploadAttachments posts multipart form data with every file under `files`", async () => {
    mockApi.post.mockResolvedValueOnce({ data: [] })
    const a = new File(["a"], "payslip.pdf", { type: "application/pdf" })
    const b = new File(["b"], "screenshot.png", { type: "image/png" })
    await salaryDisputeApi.uploadAttachments(7, [a, b])

    const [url, body, config] = mockApi.post.mock.calls[0]
    expect(url).toBe("/hr/salary-disputes/7/attachments")
    expect(body).toBeInstanceOf(FormData)
    expect((body as FormData).getAll("files")).toHaveLength(2)
    // The browser must set the multipart boundary itself.
    expect(config).toEqual({ headers: { "Content-Type": undefined } })
  })

  it("listAttachments GETs the dispute's attachment list", async () => {
    mockApi.get.mockResolvedValueOnce({ data: [] })
    await salaryDisputeApi.listAttachments(7)
    expect(mockApi.get).toHaveBeenCalledWith(
      "/hr/salary-disputes/7/attachments"
    )
  })

  it("deleteAttachment DELETEs one attachment", async () => {
    await salaryDisputeApi.deleteAttachment(7, 3)
    expect(mockApi.delete).toHaveBeenCalledWith(
      "/hr/salary-disputes/7/attachments/3"
    )
  })

  // ── Tenancy ──

  it("never sends a companyId — the tenant comes from the session", async () => {
    await salaryDisputeApi.createMine(payload)
    await salaryDisputeApi.approve(1, { resolutionNotes: "note" })
    const bodies = mockApi.post.mock.calls.map((c) => c[1])
    expect(bodies.some(containsCompanyId)).toBe(false)
  })
})

describe("display helpers", () => {
  it("labels and colours every category", () => {
    DISPUTE_CATEGORIES.forEach((c) => {
      expect(DISPUTE_CATEGORY_LABEL[c]).toBeTruthy()
      expect(DISPUTE_CATEGORY_COLOR[c]).toBeTruthy()
    })
  })

  it.each([
    [0, "0 B"],
    [512, "512 B"],
    [2048, "2 KB"],
    [1024 * 1024, "1.0 MB"],
    [1024 * 1024 * 2.5, "2.5 MB"],
  ])("formats %i bytes as %s", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected)
  })

  it("renders nothing for a missing or negative size", () => {
    expect(formatFileSize(null)).toBe("")
    expect(formatFileSize(undefined)).toBe("")
    expect(formatFileSize(-1)).toBe("")
  })
})
