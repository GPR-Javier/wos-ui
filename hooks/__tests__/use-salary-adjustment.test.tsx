import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

// Mock the whole adjustment API surface — each fn resolves so mutations settle and queries run
// their queryFn. The hooks are the unit under test; the client is covered separately.
vi.mock("@/lib/salary-adjustment-api", () => ({
  salaryAdjustmentApi: {
    list: vi.fn(() =>
      Promise.resolve({ content: [], totalElements: 0, totalPages: 0 })
    ),
    summary: vi.fn(() =>
      Promise.resolve({
        pendingCount: 0,
        pendingNet: 0,
        postedCount: 0,
        postedNet: 0,
      })
    ),
    get: vi.fn(() => Promise.resolve({ id: 1 })),
    create: vi.fn(() => Promise.resolve({ id: 1 })),
    update: vi.fn(() => Promise.resolve({ id: 1 })),
    approve: vi.fn(() => Promise.resolve({ id: 1 })),
    reject: vi.fn(() => Promise.resolve({ id: 1 })),
    void: vi.fn(() => Promise.resolve({ id: 1 })),
  },
}))

import { salaryAdjustmentApi } from "@/lib/salary-adjustment-api"
import {
  useAdjustmentSummary,
  useApproveSalaryAdjustment,
  useCreateSalaryAdjustment,
  useRejectSalaryAdjustment,
  useSalaryAdjustments,
  useUpdateSalaryAdjustment,
  useVoidSalaryAdjustment,
} from "@/hooks/use-salary-adjustment"

const mockApi = salaryAdjustmentApi as unknown as Record<
  string,
  ReturnType<typeof vi.fn>
>

/**
 * Shared with `use-salary-dispute`, which invalidates the same key on approval — approving a
 * dispute creates an adjustment, so the two have to agree on the key or the list goes stale.
 */
const KEY = { queryKey: ["salary-adjustments"] }

function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const invalidateSpy = vi.spyOn(qc, "invalidateQueries")
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  return { qc, invalidateSpy, wrapper }
}

describe("query hooks", () => {
  beforeEach(() => vi.clearAllMocks())

  it("useSalaryAdjustments forwards its filters", async () => {
    const { wrapper } = setup()
    const params = { status: "PENDING_APPROVAL" as const, page: 0, size: 20 }
    renderHook(() => useSalaryAdjustments(params), { wrapper })
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledWith(params))
  })

  it("useSalaryAdjustments defaults to no filters", async () => {
    const { wrapper } = setup()
    renderHook(() => useSalaryAdjustments(), { wrapper })
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledWith({}))
  })

  /** Separate from the list so filtering or paging the table can't move the stat cards. */
  it("useAdjustmentSummary is its own query", async () => {
    const { wrapper } = setup()
    renderHook(() => useAdjustmentSummary(), { wrapper })
    await waitFor(() => expect(mockApi.summary).toHaveBeenCalled())
  })
})

describe("mutation hooks", () => {
  beforeEach(() => vi.clearAllMocks())

  it("useCreateSalaryAdjustment posts the payload and refetches", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useCreateSalaryAdjustment(), {
      wrapper,
    })
    // One adjustment carrying its parts — not one record per pay line.
    const body = {
      userId: 42,
      reason: "Referral",
      lines: [{ label: "Referral", type: "BONUS" as const, amount: 5000 }],
    }
    result.current.mutate(body)
    await waitFor(() => expect(mockApi.create).toHaveBeenCalledWith(body))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useUpdateSalaryAdjustment splits id from body", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useUpdateSalaryAdjustment(), {
      wrapper,
    })
    const body = {
      reason: "Underpaid OT",
      lines: [
        { label: "Underpaid OT", type: "CORRECTION" as const, amount: 1800 },
      ],
    }
    result.current.mutate({ id: 9, body })
    await waitFor(() => expect(mockApi.update).toHaveBeenCalledWith(9, body))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  /**
   * Approving is what releases money to a run, so the screen showing the employee's current pay
   * must refetch too rather than sit on a figure that no longer includes what they are now owed.
   */
  it("useApproveSalaryAdjustment refetches the adjustments and the pay package", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useApproveSalaryAdjustment(), {
      wrapper,
    })
    result.current.mutate({ id: 9, note: "Agreed" })
    await waitFor(() =>
      expect(mockApi.approve).toHaveBeenCalledWith(9, "Agreed")
    )
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["pay-package"],
      })
    )
  })

  it("useRejectSalaryAdjustment sends the required note", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useRejectSalaryAdjustment(), {
      wrapper,
    })
    result.current.mutate({ id: 9, note: "Budget not approved" })
    await waitFor(() =>
      expect(mockApi.reject).toHaveBeenCalledWith(9, "Budget not approved")
    )
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })

  it("useVoidSalaryAdjustment takes a bare id", async () => {
    const { wrapper, invalidateSpy } = setup()
    const { result } = renderHook(() => useVoidSalaryAdjustment(), { wrapper })
    result.current.mutate(9)
    await waitFor(() => expect(mockApi.void).toHaveBeenCalledWith(9))
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith(KEY))
  })
})
