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
  ADJUSTMENT_IS_EARNING,
  ADJUSTMENT_STATUS_COLOR,
  ADJUSTMENT_STATUS_LABEL,
  ADJUSTMENT_TYPES,
  ADJUSTMENT_TYPE_HINT,
  ADJUSTMENT_TYPE_LABEL,
  isOpen,
  salaryAdjustmentApi,
  type CreateAdjustmentPayload,
} from "@/lib/salary-adjustment-api"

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

/** One adjustment carrying its parts — one decision, approved and tracked once. */
const payload: CreateAdjustmentPayload = {
  userId: 42,
  reason: "Q4 performance bonus",
  lines: [{ label: "Q4 performance bonus", type: "BONUS", amount: 5000 }],
}

describe("salaryAdjustmentApi client", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  /**
   * Adjustments are owned by wos-payroll, not wos-hr — the payslip builder is what consumes them.
   * A `/hr` prefix here would be proxied to the wrong service and 404.
   */
  it("routes every call to the payroll service", async () => {
    await salaryAdjustmentApi.list()
    await salaryAdjustmentApi.summary()
    await salaryAdjustmentApi.get(1)
    await salaryAdjustmentApi.create(payload)
    await salaryAdjustmentApi.update(1, {
      reason: "x",
      lines: [{ label: "x", type: "BONUS", amount: 1 }],
    })
    await salaryAdjustmentApi.approve(1)
    await salaryAdjustmentApi.reject(1, "no")
    await salaryAdjustmentApi.void(1)

    const paths = [
      ...mockApi.get.mock.calls,
      ...mockApi.post.mock.calls,
      ...mockApi.put.mock.calls,
    ].map((c) => c[0] as string)

    expect(paths.length).toBe(8)
    paths.forEach((p) => expect(p.startsWith("/payroll/")).toBe(true))
  })

  it("list defaults to the first page and merges caller filters", async () => {
    await salaryAdjustmentApi.list({
      status: "PENDING_APPROVAL",
      type: "RECOVERY",
    })
    expect(mockApi.get).toHaveBeenCalledWith("/payroll/salary-adjustments", {
      params: {
        page: 0,
        size: 20,
        status: "PENDING_APPROVAL",
        type: "RECOVERY",
      },
    })
  })

  it("create POSTs the payload unchanged", async () => {
    await salaryAdjustmentApi.create(payload)
    expect(mockApi.post).toHaveBeenCalledWith(
      "/payroll/salary-adjustments",
      payload
    )
  })

  it("update PUTs to the row and void POSTs to its action", async () => {
    const body = {
      reason: "Underpaid OT",
      lines: [
        { label: "Underpaid OT", type: "CORRECTION" as const, amount: 120.5 },
      ],
    }
    await salaryAdjustmentApi.update(9, body)
    expect(mockApi.put).toHaveBeenCalledWith(
      "/payroll/salary-adjustments/9",
      body
    )

    await salaryAdjustmentApi.void(9)
    expect(mockApi.post).toHaveBeenCalledWith(
      "/payroll/salary-adjustments/9/void"
    )
  })

  it("approve posts the optional note, nulled when omitted", async () => {
    await salaryAdjustmentApi.approve(9)
    expect(mockApi.post).toHaveBeenCalledWith(
      "/payroll/salary-adjustments/9/approve",
      { note: null }
    )
  })

  it("reject posts the required note", async () => {
    await salaryAdjustmentApi.reject(9, "Budget not approved")
    expect(mockApi.post).toHaveBeenCalledWith(
      "/payroll/salary-adjustments/9/reject",
      { note: "Budget not approved" }
    )
  })

  it("never sends a companyId — the tenant comes from the session", async () => {
    await salaryAdjustmentApi.create(payload)
    await salaryAdjustmentApi.list({ userId: 42 })
    const bodies = [
      ...mockApi.post.mock.calls.map((c) => c[1]),
      ...mockApi.get.mock.calls.map((c) => c[1]),
    ]
    expect(bodies.some(containsCompanyId)).toBe(false)
  })
})

describe("display helpers", () => {
  it("labels, hints and a direction for every type", () => {
    ADJUSTMENT_TYPES.forEach((t) => {
      expect(ADJUSTMENT_TYPE_LABEL[t]).toBeTruthy()
      expect(ADJUSTMENT_TYPE_HINT[t]).toBeTruthy()
      expect(typeof ADJUSTMENT_IS_EARNING[t]).toBe("boolean")
    })
  })

  /**
   * Mirrors `AdjustmentType.earning()` in wos-payroll. If the two drift, the dialog promises to
   * add money the backend then deducts.
   */
  it("agrees with the backend on which types are earnings", () => {
    expect(ADJUSTMENT_IS_EARNING).toEqual({
      CORRECTION: true,
      RETRO: true,
      BONUS: true,
      REIMBURSEMENT: true,
      RECOVERY: false,
      DEDUCTION: false,
    })
  })

  it("labels and colours every status", () => {
    ;(
      ["PENDING_APPROVAL", "APPROVED", "REJECTED", "POSTED", "VOID"] as const
    ).forEach((s) => {
      expect(ADJUSTMENT_STATUS_LABEL[s]).toBeTruthy()
      expect(ADJUSTMENT_STATUS_COLOR[s]).toBeTruthy()
    })
  })

  /** Open means still changeable: not paid, not decided against. */
  it("treats only the undecided and the unpaid as open", () => {
    expect(isOpen("PENDING_APPROVAL")).toBe(true)
    expect(isOpen("APPROVED")).toBe(true)
    expect(isOpen("POSTED")).toBe(false)
    expect(isOpen("REJECTED")).toBe(false)
    expect(isOpen("VOID")).toBe(false)
  })
})
