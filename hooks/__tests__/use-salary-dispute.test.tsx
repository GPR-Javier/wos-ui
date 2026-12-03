import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

// Mock the whole dispute API surface — each fn resolves so mutations settle and queries run
// their queryFn. The hooks are the unit under test; the client is covered separately.
vi.mock("@/lib/salary-dispute-api", () => ({
  salaryDisputeApi: {
    listMine: vi.fn(() =>
      Promise.resolve({ content: [], totalElements: 0, totalPages: 0 })
    ),
    listAll: vi.fn(() =>
      Promise.resolve({ content: [], totalElements: 0, totalPages: 0 })
    ),
    mySummary: vi.fn(() =>
      Promise.resolve({ byStatus: {}, total: 0, open: 0, openDiscrepancy: 0 })
    ),
    summary: vi.fn(() =>
      Promise.resolve({ byStatus: {}, total: 0, open: 0, openDiscrepancy: 0 })
    ),
    createMine: vi.fn(() => Promise.resolve({ id: 1 })),
    updateMine: vi.fn(() => Promise.resolve({ id: 1 })),
    submitMine: vi.fn(() => Promise.resolve({ id: 1 })),
    resubmitMine: vi.fn(() => Promise.resolve({ id: 1 })),
    cancelMine: vi.fn(() => Promise.resolve({ id: 1 })),
    uploadAttachments: vi.fn(() => Promise.resolve([{ id: 5 }])),
    deleteAttachment: vi.fn(() => Promise.resolve(undefined)),
    markUnderReview: vi.fn(() => Promise.resolve({ id: 1 })),
    requestDocuments: vi.fn(() => Promise.resolve({ id: 1 })),
    approve: vi.fn(() => Promise.resolve({ id: 1 })),
    reject: vi.fn(() => Promise.resolve({ id: 1 })),
    close: vi.fn(() => Promise.resolve({ id: 1 })),
  },
}))

import { salaryDisputeApi } from "@/lib/salary-dispute-api"
import {
  useMySalaryDisputes,
  useAllSalaryDisputes,
  useMyDisputeSummary,
  useDisputeSummary,
  useCreateSalaryDispute,
  useUpdateSalaryDispute,
  useSubmitSalaryDispute,
  useResubmitSalaryDispute,
  useCancelSalaryDispute,
  useUploadDisputeAttachments,
  useDeleteDisputeAttachment,
  useMarkDisputeUnderReview,
  useRequestDisputeDocuments,
  useApproveSalaryDispute,
  useRejectSalaryDispute,
  useCloseSalaryDispute,
} from "@/hooks/use-salary-dispute"

const mockApi = salaryDisputeApi as unknown as Record<
  string,
  ReturnType<typeof vi.fn>
>
const KEY = { queryKey: ["salary-disputes"] }

function setup() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  const invalidateSpy = vi.spyOn(qc, "invalidateQueries")
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  return { qc, invalidateSpy, wrapper }
}

describe("salary dispute query hooks", () => {
  beforeEach(() => vi.clearAllMocks())

  it("useMySalaryDisputes forwards its params to listMine", async () => {
    const { wrapper } = setup()
    const params = { status: "PENDING" as const, page: 0, size: 20 }
    renderHook(() => useMySalaryDisputes(params), { wrapper })
    await waitFor(() => expect(mockApi.listMine).toHaveBeenCalledWith(params))
  })

  it("useMySalaryDisputes defaults to no params", async () => {
    const { wrapper } = setup()
    renderHook(() => useMySalaryDisputes(), { wrapper })
    await waitFor(() => expect(mockApi.listMine).toHaveBeenCalledWith({}))
  })

  it("useAllSalaryDisputes forwards the admin filters", async () => {
    const { wrapper } = setup()
    const params = { status: "UNDER_REVIEW" as const, search: "cruz" }
    renderHook(() => useAllSalaryDisputes(params), { wrapper })
    await waitFor(() => expect(mockApi.listAll).toHaveBeenCalledWith(params))
  })

  it("useAllSalaryDisputes defaults to no params", async () => {
    const { wrapper } = setup()
    renderHook(() => useAllSalaryDisputes(), { wrapper })
    await waitFor(() => expect(mockApi.listAll).toHaveBeenCalledWith({}))
  })

  it("the two summary hooks use distinct cache keys and endpoints", async () => {
    const { wrapper } = setup()
    const mine = renderHook(() => useMyDisputeSummary(), { wrapper })
    const all = renderHook(() => useDisputeSummary(), { wrapper })
    await waitFor(() => expect(mockApi.mySummary).toHaveBeenCalled())
    await waitFor(() => expect(mockApi.summary).toHaveBeenCalled())
    // Separate caches: an employee's own totals must not be served to the admin screen.
    await waitFor(() => expect(mine.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(all.result.current.isSuccess).toBe(true))
  })
})

describe("salary dispute mutation hooks", () => {
  beforeEach(() => vi.clearAllMocks())

  const body = {
    payrollPeriod: "May 1-15, 2025",
    salaryReleaseDate: "2025-05-20",
    disputeCategory: "INCORRECT_AMOUNT" as const,
    expectedAmount: 100,
    receivedAmount: 90,
    reason: "short",
  }

  it("useCreateSalaryDispute passes the payload and invalidates the feed", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useCreateSalaryDispute(), { wrapper })
    result.current.mutate({ ...body, isDraft: false })
    await waitFor(() =>
      expect(mockApi.createMine).toHaveBeenCalledWith({
        ...body,
        isDraft: false,
      })
    )
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useUpdateSalaryDispute splits id from body", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useUpdateSalaryDispute(), { wrapper })
    result.current.mutate({ id: 4, body })
    await waitFor(() =>
      expect(mockApi.updateMine).toHaveBeenCalledWith(4, body)
    )
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useSubmitSalaryDispute submits a draft by id", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useSubmitSalaryDispute(), { wrapper })
    result.current.mutate(8)
    await waitFor(() => expect(mockApi.submitMine).toHaveBeenCalledWith(8))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useResubmitSalaryDispute forwards the optional message", async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useResubmitSalaryDispute(), { wrapper })
    result.current.mutate({ id: 8, message: "attached" })
    await waitFor(() =>
      expect(mockApi.resubmitMine).toHaveBeenCalledWith(8, "attached")
    )
  })

  it("useCancelSalaryDispute cancels by id", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useCancelSalaryDispute(), { wrapper })
    result.current.mutate(2)
    await waitFor(() => expect(mockApi.cancelMine).toHaveBeenCalledWith(2))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useUploadDisputeAttachments passes the file list through", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useUploadDisputeAttachments(), {
      wrapper,
    })
    const files = [new File(["x"], "p.pdf")]
    result.current.mutate({ id: 3, files })
    await waitFor(() =>
      expect(mockApi.uploadAttachments).toHaveBeenCalledWith(3, files)
    )
    // A new attachment changes what the detail dialog and row badge show.
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useDeleteDisputeAttachment deletes by dispute + attachment id", async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useDeleteDisputeAttachment(), {
      wrapper,
    })
    result.current.mutate({ id: 3, attachmentId: 9 })
    await waitFor(() =>
      expect(mockApi.deleteAttachment).toHaveBeenCalledWith(3, 9)
    )
  })

  it.each([
    ["useMarkDisputeUnderReview", useMarkDisputeUnderReview, "markUnderReview"],
    ["useRejectSalaryDispute", useRejectSalaryDispute, "reject"],
    ["useCloseSalaryDispute", useCloseSalaryDispute, "close"],
  ] as const)("%s calls %s with id + notes", async (_name, hook, fn) => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => hook(), { wrapper })
    result.current.mutate({ id: 6, resolutionNotes: "note" })
    await waitFor(() => expect(mockApi[fn]).toHaveBeenCalledWith(6, "note"))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useApproveSalaryDispute splits the id out and passes the adjustment through", async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useApproveSalaryDispute(), { wrapper })
    result.current.mutate({
      id: 6,
      resolutionNotes: "note",
      adjustmentAmount: 2500,
      adjustmentType: "CORRECTION",
    })
    await waitFor(() =>
      expect(mockApi.approve).toHaveBeenCalledWith(6, {
        resolutionNotes: "note",
        adjustmentAmount: 2500,
        adjustmentType: "CORRECTION",
      })
    )
  })

  /**
   * Approving creates an adjustment in payroll, so the adjustments list has to be refetched too —
   * otherwise the Salary Adjustments screen sits there missing the row it just caused.
   */
  it("useApproveSalaryDispute also invalidates the adjustments list", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useApproveSalaryDispute(), { wrapper })
    result.current.mutate({ id: 6 })
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["salary-adjustments"],
      })
    )
  })

  it("useRequestDisputeDocuments calls requestDocuments with the required note", async () => {
    const { wrapper } = setup()
    const { result } = renderHook(() => useRequestDisputeDocuments(), {
      wrapper,
    })
    result.current.mutate({ id: 6, resolutionNotes: "Send the payslip" })
    await waitFor(() =>
      expect(mockApi.requestDocuments).toHaveBeenCalledWith(
        6,
        "Send the payslip"
      )
    )
  })
})
