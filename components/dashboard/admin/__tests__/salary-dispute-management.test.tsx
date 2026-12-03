import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { render, screen, fireEvent, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { SalaryDispute, DisputeStatus } from "@/lib/salary-dispute-api"

const {
  reviewMutate,
  requestDocsMutate,
  approveMutate,
  rejectMutate,
  closeMutate,
  state,
} = vi.hoisted(() => ({
  reviewMutate: vi.fn(),
  requestDocsMutate: vi.fn(),
  approveMutate: vi.fn(),
  rejectMutate: vi.fn(),
  closeMutate: vi.fn(),
  state: {
    paged: undefined as
      | { content: SalaryDispute[]; totalElements: number; totalPages: number }
      | undefined,
    summary: undefined as
      | {
          byStatus: Partial<Record<DisputeStatus, number>>
          total: number
          open: number
          openDiscrepancy: number
        }
      | undefined,
    loading: false,
    lastListParams: undefined as unknown,
  },
}))

vi.mock("@/hooks/use-salary-dispute", () => ({
  useAllSalaryDisputes: (params: unknown) => {
    state.lastListParams = params
    return { data: state.paged, isLoading: state.loading }
  },
  useDisputeSummary: () => ({ data: state.summary }),
  useMarkDisputeUnderReview: () => ({
    mutate: reviewMutate,
    isPending: false,
  }),
  useRequestDisputeDocuments: () => ({
    mutate: requestDocsMutate,
    isPending: false,
  }),
  useApproveSalaryDispute: () => ({ mutate: approveMutate, isPending: false }),
  useRejectSalaryDispute: () => ({ mutate: rejectMutate, isPending: false }),
  useCloseSalaryDispute: () => ({ mutate: closeMutate, isPending: false }),
}))

import { SalaryDisputeManagementSection } from "@/components/dashboard/admin/salary-dispute-management"

function dispute(over: Partial<SalaryDispute> = {}): SalaryDispute {
  return {
    id: 7,
    userId: 1,
    userName: "Juan Cruz",
    userEmail: "juan@gpr.com",
    payrollPeriod: "May 1-15, 2025",
    salaryReleaseDate: "2025-05-20",
    disputeCategory: "MISSING_OVERTIME",
    expectedAmount: 24000,
    receivedAmount: 21500,
    discrepancyAmount: 2500,
    reason: "Approved OT for May 8 was not paid",
    status: "PENDING",
    resolutionNotes: null,
    reviewedBy: null,
    reviewedByName: null,
    reviewedAt: null,
    attachmentUrls: [],
    attachments: [],
    adjustmentId: null,
    adjustmentAmount: null,
    createdAt: "2026-05-21T09:00:00",
    updatedAt: "2026-05-21T09:00:00",
    ...over,
  }
}

function renderSection() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <SalaryDisputeManagementSection />
    </QueryClientProvider>
  )
}

function rowActions() {
  return within(screen.getByRole("table")).getAllByRole("row")[1]
}

beforeEach(() => {
  vi.clearAllMocks()
  state.loading = false
  state.paged = { content: [dispute()], totalElements: 1, totalPages: 1 }
  state.summary = {
    byStatus: { PENDING: 5, UNDER_REVIEW: 2, PENDING_DOCUMENTS: 1 },
    total: 12,
    open: 8,
    openDiscrepancy: 48000,
  }
})

describe("stat cards", () => {
  it("uses the server aggregate rather than counting the fetched page", () => {
    renderSection()
    expect(screen.getByText("12")).toBeInTheDocument() // total, all time
    expect(screen.getByText("5", { selector: ".text-warning" })).toBeTruthy()
    // UNDER_REVIEW + PENDING_DOCUMENTS
    expect(screen.getByText("3", { selector: ".text-blue-500" })).toBeTruthy()
    // ₱48.0K — the figure is split across the value and a trailing "K" span.
    expect(
      screen.getByText((_t, el) => el?.textContent === "₱48.0K")
    ).toBeTruthy()
  })

  it("badges the pending filter with the server count", () => {
    renderSection()
    const pendingTab = screen.getByRole("button", { name: /^Pending/ })
    expect(within(pendingTab).getByText("5")).toBeInTheDocument()
  })
})

describe("employee search", () => {
  it("passes the search term to the server query", () => {
    renderSection()
    fireEvent.change(
      screen.getByPlaceholderText(/Search by employee name or email/),
      { target: { value: "cruz" } }
    )
    expect(state.lastListParams).toMatchObject({ search: "cruz", page: 0 })
  })

  it("sends undefined rather than an empty string when cleared", () => {
    renderSection()
    const box = screen.getByPlaceholderText(/Search by employee name or email/)
    fireEvent.change(box, { target: { value: "cruz" } })
    fireEvent.change(box, { target: { value: "" } })
    expect(state.lastListParams).toMatchObject({ search: undefined })
  })
})

describe("row actions per status", () => {
  it("offers review / request-docs / approve / reject on a pending dispute", () => {
    renderSection()
    const row = rowActions()
    expect(within(row).getByTitle("View details")).toBeInTheDocument()
    expect(within(row).getByTitle("Mark under review")).toBeInTheDocument()
    expect(within(row).getByTitle("Request documents")).toBeInTheDocument()
    expect(within(row).getByTitle("Approve")).toBeInTheDocument()
    expect(within(row).getByTitle("Reject")).toBeInTheDocument()
    expect(within(row).queryByTitle("Close dispute")).not.toBeInTheDocument()
  })

  it("drops the review action once it is already under review", () => {
    state.paged = {
      content: [dispute({ status: "UNDER_REVIEW" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    const row = rowActions()
    expect(
      within(row).queryByTitle("Mark under review")
    ).not.toBeInTheDocument()
    expect(within(row).getByTitle("Approve")).toBeInTheDocument()
  })

  it.each(["APPROVED", "REJECTED"] as const)(
    "offers close — and only close — on a %s dispute",
    (status) => {
      state.paged = {
        content: [dispute({ status })],
        totalElements: 1,
        totalPages: 1,
      }
      renderSection()
      const row = rowActions()
      expect(within(row).getByTitle("Close dispute")).toBeInTheDocument()
      expect(within(row).queryByTitle("Approve")).not.toBeInTheDocument()
      expect(within(row).queryByTitle("Reject")).not.toBeInTheDocument()
    }
  )

  it("offers nothing but a view on a closed dispute", () => {
    state.paged = {
      content: [dispute({ status: "CLOSED" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    const row = rowActions()
    expect(within(row).getByTitle("View details")).toBeInTheDocument()
    expect(within(row).queryByTitle("Close dispute")).not.toBeInTheDocument()
    expect(within(row).queryByTitle("Approve")).not.toBeInTheDocument()
  })
})

describe("review modal", () => {
  it("closes an approved dispute through the close mutation", () => {
    state.paged = {
      content: [dispute({ status: "APPROVED" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Close dispute"))
    expect(screen.getByRole("dialog")).toHaveTextContent("Close Dispute")
    fireEvent.change(screen.getByPlaceholderText("Closing remarks…"), {
      target: { value: "Paid in the Jun 15 run" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Close Dispute" }))
    expect(closeMutate).toHaveBeenCalledWith(
      { id: 7, resolutionNotes: "Paid in the Jun 15 run" },
      expect.anything()
    )
  })

  it("requires a note before documents can be requested", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Request documents"))
    const send = screen.getByRole("button", { name: "Request Documents" })
    expect(send).toBeDisabled()
    fireEvent.change(
      screen.getByPlaceholderText(/Specify which documents are required/),
      { target: { value: "Signed OT form" } }
    )
    expect(send).not.toBeDisabled()
    fireEvent.click(send)
    expect(requestDocsMutate).toHaveBeenCalledWith(
      { id: 7, resolutionNotes: "Signed OT form" },
      expect.anything()
    )
  })

  it("approves with the claimed discrepancy pre-filled as a correction", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Approve"))
    const submit = screen.getByRole("button", {
      name: "Approve & Create Adjustment",
    })
    // The amount is editable, but defaults to what the employee claimed (2500 on the fixture).
    expect(screen.getByDisplayValue("2500")).toBeInTheDocument()
    fireEvent.click(submit)
    expect(approveMutate).toHaveBeenCalledWith(
      {
        id: 7,
        resolutionNotes: null,
        adjustmentAmount: 2500,
        adjustmentType: "CORRECTION",
        skipAdjustment: false,
      },
      expect.anything()
    )
  })

  it("approves an edited amount rather than the claim", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Approve"))
    fireEvent.change(screen.getByDisplayValue("2500"), {
      target: { value: "1800" },
    })
    fireEvent.click(
      screen.getByRole("button", { name: "Approve & Create Adjustment" })
    )
    expect(approveMutate).toHaveBeenCalledWith(
      expect.objectContaining({ adjustmentAmount: 1800 }),
      expect.anything()
    )
  })

  /** For a dispute already settled in cash — posting one would pay the employee twice. */
  it("can approve without an adjustment when settled outside payroll", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Approve"))
    fireEvent.click(screen.getByLabelText(/Settled outside payroll/))
    fireEvent.click(screen.getByRole("button", { name: "Approve Dispute" }))
    expect(approveMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        skipAdjustment: true,
        adjustmentAmount: null,
        adjustmentType: null,
      }),
      expect.anything()
    )
  })

  it("blocks approval while the amount is not a number", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Approve"))
    fireEvent.change(screen.getByDisplayValue("2500"), {
      target: { value: "" },
    })
    expect(
      screen.getByRole("button", { name: "Approve & Create Adjustment" })
    ).toBeDisabled()
  })

  it("marks a pending dispute under review", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Mark under review"))
    fireEvent.click(screen.getByRole("button", { name: "Mark Under Review" }))
    expect(reviewMutate).toHaveBeenCalledWith(
      { id: 7, resolutionNotes: null },
      expect.anything()
    )
  })

  it("rejects a dispute", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("Reject"))
    fireEvent.click(screen.getByRole("button", { name: "Reject Dispute" }))
    expect(rejectMutate).toHaveBeenCalled()
  })

  it("links each attachment to its download endpoint", () => {
    state.paged = {
      content: [
        dispute({
          attachments: [
            {
              id: 3,
              fileName: "ot-form.pdf",
              contentType: "application/pdf",
              sizeBytes: 1024 * 1024,
              url: "/api/hr/salary-disputes/7/attachments/3",
              uploadedAt: "2026-05-22T10:00:00",
            },
          ],
          attachmentUrls: ["/api/hr/salary-disputes/7/attachments/3"],
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("View details"))
    expect(screen.getByText("Attachments (1)")).toBeInTheDocument()
    const link = screen.getByRole("link", { name: /ot-form\.pdf/ })
    expect(link).toHaveAttribute(
      "href",
      "/api/hr/salary-disputes/7/attachments/3"
    )
    expect(screen.getByText("1.0 MB")).toBeInTheDocument()
  })

  it("shows no notes field in view mode", () => {
    renderSection()
    fireEvent.click(within(rowActions()).getByTitle("View details"))
    expect(screen.getByText("Dispute Details")).toBeInTheDocument()
    expect(screen.queryByText("Resolution Notes")).not.toBeInTheDocument()
  })
})

describe("empty state", () => {
  it("says so when the queue is clear", () => {
    state.paged = { content: [], totalElements: 0, totalPages: 0 }
    renderSection()
    expect(screen.getByText("No salary disputes found.")).toBeInTheDocument()
  })
})
