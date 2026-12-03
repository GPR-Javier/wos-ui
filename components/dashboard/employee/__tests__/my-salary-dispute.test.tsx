import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { render, screen, fireEvent, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { SalaryDispute, DisputeStatus } from "@/lib/salary-dispute-api"

// ── Mutable state + spies the mocked hooks read on every render ────────────────
const {
  createAsync,
  updateAsync,
  uploadAsync,
  resubmitAsync,
  submitMutate,
  cancelMutate,
  deleteAttachmentMutate,
  state,
} = vi.hoisted(() => ({
  // Typed with a payload arg so `mock.calls[0][0]` is inspectable.
  createAsync: vi.fn((_vars: unknown) => Promise.resolve({ id: 99 })),
  updateAsync: vi.fn((_vars: unknown) => Promise.resolve({ id: 7 })),
  uploadAsync: vi.fn((_vars: unknown) => Promise.resolve([{ id: 1 }])),
  resubmitAsync: vi.fn((_vars: unknown) => Promise.resolve({ id: 7 })),
  submitMutate: vi.fn(),
  cancelMutate: vi.fn(),
  deleteAttachmentMutate: vi.fn(),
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
    payslips: [] as {
      period: string
      net: string
      released: string
      status: string
      raw: {
        id?: number
        netPay: number | null
        periodStart?: string | null
        periodEnd?: string | null
      }
    }[],
  },
}))

// Released payslips feed the payroll-period picker.
vi.mock("@/hooks/use-employee", () => ({
  usePayslips: () => ({ data: { content: state.payslips } }),
}))

vi.mock("@/hooks/use-salary-dispute", () => ({
  useMySalaryDisputes: () => ({
    data: state.paged,
    isLoading: state.loading,
  }),
  useMyDisputeSummary: () => ({ data: state.summary }),
  useCreateSalaryDispute: () => ({
    mutateAsync: createAsync,
    isPending: false,
  }),
  useUpdateSalaryDispute: () => ({
    mutateAsync: updateAsync,
    isPending: false,
  }),
  useUploadDisputeAttachments: () => ({
    mutateAsync: uploadAsync,
    isPending: false,
  }),
  useResubmitSalaryDispute: () => ({
    mutateAsync: resubmitAsync,
    isPending: false,
  }),
  useSubmitSalaryDispute: () => ({ mutate: submitMutate, isPending: false }),
  useCancelSalaryDispute: () => ({ mutate: cancelMutate, isPending: false }),
  useDeleteDisputeAttachment: () => ({
    mutate: deleteAttachmentMutate,
    isPending: false,
  }),
}))

// Replace the Radix Select with a native-ish bridge: each SelectItem renders a button
// (data-testid `opt-<value>`) that calls the parent Select's onValueChange. Same approach as
// the leave-modal spec — Radix's pointer-driven listbox doesn't open under jsdom.
vi.mock("@/components/ui/select", async () => {
  const R = await import("react")
  const Ctx = R.createContext<(v: string) => void>(() => {})
  return {
    Select: ({
      value,
      onValueChange,
      children,
    }: {
      value: string
      onValueChange: (v: string) => void
      children: React.ReactNode
    }) =>
      R.createElement(
        Ctx.Provider,
        { value: onValueChange },
        R.createElement("div", { "data-select-value": value }, children)
      ),
    SelectTrigger: ({
      children,
      id,
    }: {
      children: React.ReactNode
      id?: string
    }) => R.createElement("div", { id }, children),
    SelectValue: () => null,
    SelectContent: ({ children }: { children: React.ReactNode }) =>
      R.createElement(R.Fragment, null, children),
    SelectItem: ({
      value,
      children,
    }: {
      value: string
      children: React.ReactNode
    }) => {
      const onValueChange = R.useContext(Ctx)
      return R.createElement(
        "button",
        {
          type: "button",
          "data-testid": `opt-${value}`,
          onClick: () => onValueChange(value),
        },
        children
      )
    },
  }
})

import { MySalaryDisputeSection } from "@/components/dashboard/employee/my-salary-dispute"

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
      <MySalaryDisputeSection />
    </QueryClientProvider>
  )
}

/** Opens the row's detail dialog. */
function openDetail() {
  fireEvent.click(screen.getAllByTestId("dispute-row")[0])
}

beforeEach(() => {
  vi.clearAllMocks()
  state.loading = false
  state.payslips = []
  state.paged = { content: [dispute()], totalElements: 1, totalPages: 1 }
  state.summary = {
    byStatus: {
      PENDING: 3,
      UNDER_REVIEW: 2,
      PENDING_DOCUMENTS: 1,
      APPROVED: 4,
    },
    total: 10,
    open: 6,
    openDiscrepancy: 12500,
  }
})

describe("stat cards", () => {
  it("reads the server summary, not the current page of rows", () => {
    renderSection()
    // Only one row is rendered, yet the cards show the server-side totals.
    expect(screen.getByText("3", { selector: ".text-warning" })).toBeTruthy() // PENDING
    expect(screen.getByText("4", { selector: ".text-success" })).toBeTruthy() // APPROVED
    // UNDER_REVIEW + PENDING_DOCUMENTS are counted together as "being processed".
    expect(screen.getByText("3", { selector: ".text-blue-500" })).toBeTruthy()
    expect(screen.getByText("₱12.5K")).toBeInTheDocument()
  })

  it("shows ₱0 in green when nothing is open", () => {
    state.summary = {
      byStatus: {},
      total: 0,
      open: 0,
      openDiscrepancy: 0,
    }
    renderSection()
    expect(screen.getByText("₱0")).toBeInTheDocument()
  })
})

describe("status filters", () => {
  it("offers the states the lifecycle can actually reach, including cancelled", () => {
    renderSection()
    ;[
      "All",
      "Draft",
      "Pending",
      "Under Review",
      "Docs Requested",
      "Approved",
      "Rejected",
      "Cancelled",
    ].forEach((label) => {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument()
    })
  })
})

/**
 * Fills every field the form requires. The backend validates all of them even for a draft, so
 * both footer buttons gate on the full set.
 */
function fillForm(period = "Jun 1-15, 2025") {
  fireEvent.change(screen.getByPlaceholderText("e.g. May 1–15, 2025"), {
    target: { value: period },
  })
  const [expected, received] = screen.getAllByPlaceholderText("0.00")
  fireEvent.change(expected, { target: { value: "24000" } })
  fireEvent.change(received, { target: { value: "21500" } })
  fireEvent.change(
    screen.getByPlaceholderText(/Explain the discrepancy in detail/),
    { target: { value: "Night differential missing" } }
  )
  const dateInput = document.querySelector(
    'input[type="date"]'
  ) as HTMLInputElement
  fireEvent.change(dateInput, { target: { value: "2026-06-20" } })
  fireEvent.click(screen.getByTestId("opt-MISSING_OVERTIME"))
}

describe("filing a dispute", () => {
  it("creates, then uploads the staged files against the new id", async () => {
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fillForm()
    const file = new File(["x"], "payslip.pdf", { type: "application/pdf" })
    fireEvent.change(screen.getByTestId("dispute-file-input"), {
      target: { files: [file] },
    })
    expect(screen.getByText("payslip.pdf")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Save as Draft" }))

    await vi.waitFor(() => expect(createAsync).toHaveBeenCalled())
    expect(createAsync.mock.calls[0][0]).toMatchObject({
      payrollPeriod: "Jun 1-15, 2025",
      isDraft: true,
    })
    // Attachments need an id, so they go up only after the dispute exists.
    await vi.waitFor(() =>
      expect(uploadAsync).toHaveBeenCalledWith({ id: 99, files: [file] })
    )
  })

  it("skips the upload call when no file was staged", async () => {
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fillForm()
    fireEvent.click(screen.getByRole("button", { name: "Save as Draft" }))
    await vi.waitFor(() => expect(createAsync).toHaveBeenCalled())
    expect(uploadAsync).not.toHaveBeenCalled()
  })

  it("keeps both footer buttons inert until every required field is filled", () => {
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    // A period and a reason alone used to enable "Save as Draft", which then did nothing
    // because the category was still unset.
    fireEvent.change(screen.getByPlaceholderText("e.g. May 1–15, 2025"), {
      target: { value: "Jun 1-15, 2025" },
    })
    fireEvent.change(
      screen.getByPlaceholderText(/Explain the discrepancy in detail/),
      { target: { value: "reason" } }
    )
    expect(screen.getByRole("button", { name: "Save as Draft" })).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "Submit Dispute" })
    ).toBeDisabled()
  })

  it("lets a staged file be removed before submitting", () => {
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    const file = new File(["x"], "payslip.pdf")
    fireEvent.change(screen.getByTestId("dispute-file-input"), {
      target: { files: [file] },
    })
    fireEvent.click(screen.getByRole("button", { name: "Remove payslip.pdf" }))
    expect(screen.queryByText("payslip.pdf")).not.toBeInTheDocument()
  })
})

describe("detail dialog actions", () => {
  it("offers cancel + edit on a pending dispute", () => {
    renderSection()
    openDetail()
    expect(
      screen.getByRole("button", { name: "Cancel Dispute" })
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Edit/ })).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /Submit Documents/ })
    ).not.toBeInTheDocument()
  })

  it("submits a draft straight from the detail dialog", () => {
    state.paged = {
      content: [dispute({ status: "DRAFT" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: /Submit Dispute/ }))
    expect(submitMutate).toHaveBeenCalledWith(7, expect.anything())
  })

  it("cancels a pending dispute", () => {
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: "Cancel Dispute" }))
    expect(cancelMutate).toHaveBeenCalledWith(7, expect.anything())
  })

  it("hides every write action once a decision has been made", () => {
    state.paged = {
      content: [dispute({ status: "APPROVED" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    expect(
      screen.queryByRole("button", { name: "Cancel Dispute" })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /Edit/ })
    ).not.toBeInTheDocument()
  })

  /** "Approved" on its own leaves the employee's real question — how much — unanswered. */
  it("tells an approved employee what will land on their payslip", () => {
    state.paged = {
      content: [
        dispute({
          status: "APPROVED",
          adjustmentId: 555,
          adjustmentAmount: 2500,
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    // Scoped to the banner — the claimed discrepancy row carries the same figure.
    const banner = screen.getByText(/will be applied to your next payslip/)
    expect(banner.textContent).toContain("₱2,500.00")
  })

  it("says nothing about a payslip when the dispute was settled outside payroll", () => {
    state.paged = {
      content: [dispute({ status: "APPROVED", adjustmentId: null })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    expect(
      screen.queryByText(/will be applied to your next payslip/)
    ).not.toBeInTheDocument()
  })

  it("opens the edit form prefilled from the dispute", () => {
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }))
    expect(screen.getByText("Edit Salary Dispute")).toBeInTheDocument()
    expect(screen.getByDisplayValue("May 1-15, 2025")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Save Changes" })
    ).toBeInTheDocument()
  })

  it("saves an edit through updateMine rather than creating a second dispute", async () => {
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }))
    fireEvent.change(screen.getByDisplayValue("May 1-15, 2025"), {
      target: { value: "May 16-31, 2025" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }))
    await vi.waitFor(() => expect(updateAsync).toHaveBeenCalled())
    expect(updateAsync.mock.calls[0][0]).toMatchObject({
      id: 7,
      body: { payrollPeriod: "May 16-31, 2025" },
    })
    expect(createAsync).not.toHaveBeenCalled()
  })
})

describe("answering a documents request", () => {
  const needsDocs = () =>
    dispute({
      status: "PENDING_DOCUMENTS",
      resolutionNotes: "Send the approved OT form",
    })

  it("surfaces the ask and the respond action", () => {
    state.paged = {
      content: [needsDocs()],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    expect(screen.getByText("Send the approved OT form")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /Submit Documents/ }))
    expect(screen.getByText("Submit Documents")).toBeInTheDocument()
  })

  it("blocks the resubmit until a document exists, then uploads and resubmits", async () => {
    state.paged = {
      content: [needsDocs()],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: /Submit Documents/ }))

    const send = screen.getByRole("button", { name: "Submit for Review" })
    expect(send).toBeDisabled()

    const file = new File(["x"], "ot-form.pdf")
    fireEvent.change(screen.getByTestId("dispute-file-input"), {
      target: { files: [file] },
    })
    fireEvent.change(
      screen.getByPlaceholderText(/Anything the reviewer should know/),
      { target: { value: "Signed copy" } }
    )
    expect(send).not.toBeDisabled()
    fireEvent.click(send)

    await vi.waitFor(() =>
      expect(uploadAsync).toHaveBeenCalledWith({ id: 7, files: [file] })
    )
    await vi.waitFor(() =>
      expect(resubmitAsync).toHaveBeenCalledWith({
        id: 7,
        message: "Signed copy",
      })
    )
  })

  it("allows a resubmit with no new file when one is already stored", () => {
    state.paged = {
      content: [
        dispute({
          status: "PENDING_DOCUMENTS",
          attachments: [
            {
              id: 1,
              fileName: "ot-form.pdf",
              contentType: "application/pdf",
              sizeBytes: 2048,
              url: "/api/hr/salary-disputes/7/attachments/1",
              uploadedAt: "2026-05-22T10:00:00",
            },
          ],
          attachmentUrls: ["/api/hr/salary-disputes/7/attachments/1"],
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: /Submit Documents/ }))
    expect(
      screen.getByRole("button", { name: "Submit for Review" })
    ).not.toBeDisabled()
  })
})

describe("stored attachments", () => {
  const withFile = () =>
    dispute({
      attachments: [
        {
          id: 1,
          fileName: "payslip.pdf",
          contentType: "application/pdf",
          sizeBytes: 2048,
          url: "/api/hr/salary-disputes/7/attachments/1",
          uploadedAt: "2026-05-22T10:00:00",
        },
      ],
      attachmentUrls: ["/api/hr/salary-disputes/7/attachments/1"],
    })

  it("badges the row with the attachment count", () => {
    state.paged = { content: [withFile()], totalElements: 1, totalPages: 1 }
    renderSection()
    const row = screen.getByTestId("dispute-row")
    expect(within(row).getByTitle("1 attachment(s)")).toBeInTheDocument()
  })

  it("links to the download endpoint and shows a human size", () => {
    state.paged = { content: [withFile()], totalElements: 1, totalPages: 1 }
    renderSection()
    openDetail()
    const link = screen.getByRole("link", { name: /payslip\.pdf/ })
    expect(link).toHaveAttribute(
      "href",
      "/api/hr/salary-disputes/7/attachments/1"
    )
    expect(screen.getByText("2 KB")).toBeInTheDocument()
  })

  it("removes a stored attachment while the dispute is still editable", () => {
    state.paged = { content: [withFile()], totalElements: 1, totalPages: 1 }
    renderSection()
    openDetail()
    fireEvent.click(screen.getByRole("button", { name: "Remove payslip.pdf" }))
    expect(deleteAttachmentMutate).toHaveBeenCalledWith({
      id: 7,
      attachmentId: 1,
    })
  })

  it("hides the remove control once the dispute is decided", () => {
    state.paged = {
      content: [{ ...withFile(), status: "APPROVED" as DisputeStatus }],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    openDetail()
    expect(
      screen.queryByRole("button", { name: "Remove payslip.pdf" })
    ).not.toBeInTheDocument()
  })
})

describe("empty + loading states", () => {
  it("shows a skeleton while loading", () => {
    state.loading = true
    state.paged = undefined
    const { container } = renderSection()
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0
    )
  })

  it("invites a first filing when there is nothing to show", () => {
    state.paged = { content: [], totalElements: 0, totalPages: 0 }
    renderSection()
    expect(screen.getByText("No salary disputes found.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /File a dispute/ }))
    expect(screen.getByText("File Salary Dispute")).toBeInTheDocument()
  })
})

describe("payroll period picker", () => {
  // A semi-monthly company runs "August 2026" twice — same run name, different cut-offs. The
  // picker must key on the payslip id and label by the period it actually covers.
  const payslips = [
    {
      period: "August 2026",
      net: "₱23,182.25",
      released: "2026-08-13T19:10:06",
      status: "released",
      raw: {
        id: 2,
        netPay: 23182.25,
        periodStart: "2026-08-16",
        periodEnd: "2026-08-31",
      },
    },
    {
      period: "August 2026",
      net: "₱31,732.25",
      released: "2026-08-13T19:31:04",
      status: "released",
      raw: {
        id: 11,
        netPay: 31732.25,
        periodStart: "2026-08-01",
        periodEnd: "2026-08-15",
      },
    },
  ]

  it("labels each option by its cut-off, not the ambiguous run name", () => {
    state.payslips = payslips
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(screen.getByTestId("opt-2")).toHaveTextContent("Aug 16–31, 2026")
    expect(screen.getByTestId("opt-11")).toHaveTextContent("Aug 1–15, 2026")
    // Both runs are named "August 2026"; neither option may read as just that.
    expect(screen.queryByTestId("opt-August 2026")).not.toBeInTheDocument()
  })

  it("shows each payslip's net pay alongside the period", () => {
    state.payslips = payslips
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(screen.getByTestId("opt-2")).toHaveTextContent("₱23,182.25")
    expect(screen.getByTestId("opt-11")).toHaveTextContent("₱31,732.25")
  })

  it("spans months when a cut-off crosses one", () => {
    state.payslips = [
      {
        ...payslips[0],
        raw: {
          ...payslips[0].raw,
          periodStart: "2026-08-26",
          periodEnd: "2026-09-10",
        },
      },
    ]
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(screen.getByTestId("opt-2")).toHaveTextContent(
      "Aug 26 – Sep 10, 2026"
    )
  })

  it("falls back to the run name when a payslip has no period dates", () => {
    state.payslips = [{ ...payslips[0], raw: { id: 2, netPay: 23182.25 } }]
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(screen.getByTestId("opt-2")).toHaveTextContent("August 2026")
  })

  it("files the chosen cut-off, its release date and its net pay", async () => {
    state.payslips = payslips
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fireEvent.click(screen.getByTestId("opt-11"))

    const dateInput = document.querySelector(
      'input[type="date"]'
    ) as HTMLInputElement
    expect(dateInput.value).toBe("2026-08-13")
    const [, received] = screen.getAllByPlaceholderText("0.00")
    expect((received as HTMLInputElement).value).toBe("31732.25")

    fireEvent.change(screen.getAllByPlaceholderText("0.00")[0], {
      target: { value: "35000" },
    })
    fireEvent.change(
      screen.getByPlaceholderText(/Explain the discrepancy in detail/),
      { target: { value: "OT missing" } }
    )
    fireEvent.click(screen.getByTestId("opt-MISSING_OVERTIME"))
    fireEvent.click(screen.getByRole("button", { name: "Submit Dispute" }))

    await vi.waitFor(() => expect(createAsync).toHaveBeenCalled())
    expect(createAsync.mock.calls[0][0]).toMatchObject({
      payrollPeriod: "Aug 1–15, 2026",
      salaryReleaseDate: "2026-08-13",
      receivedAmount: 31732.25,
      expectedAmount: 35000,
    })
  })

  it("never prefills a release date that is still in the future", () => {
    const future = new Date(Date.now() + 7 * 864e5).toISOString()
    state.payslips = [{ ...payslips[0], released: future }]
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fireEvent.click(screen.getByTestId("opt-2"))
    const dateInput = document.querySelector(
      'input[type="date"]'
    ) as HTMLInputElement
    expect(dateInput.value).toBe("")
  })

  it("ignores runs that have not been released yet", () => {
    state.payslips = [{ ...payslips[0], status: "upcoming" }]
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(screen.queryByTestId("opt-2")).not.toBeInTheDocument()
    expect(
      screen.getByPlaceholderText("e.g. May 1–15, 2025")
    ).toBeInTheDocument()
  })

  it("falls back to free text when the employee has no payslips at all", () => {
    state.payslips = []
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    expect(
      screen.getByPlaceholderText("e.g. May 1–15, 2025")
    ).toBeInTheDocument()
  })

  it('offers "Another period…" for a run this system never processed', () => {
    state.payslips = payslips
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fireEvent.click(screen.getByTestId("opt-__manual__"))
    const manual = screen.getByPlaceholderText("e.g. May 1–15, 2025")
    fireEvent.change(manual, { target: { value: "Apr 2024 back pay" } })
    expect((manual as HTMLInputElement).value).toBe("Apr 2024 back pay")
  })

  it("can switch back from free text to the picker", () => {
    state.payslips = payslips
    renderSection()
    fireEvent.click(screen.getByTestId("file-dispute"))
    fireEvent.click(screen.getByTestId("opt-__manual__"))
    fireEvent.click(
      screen.getByRole("button", { name: "Pick from my payslips instead" })
    )
    expect(screen.getByTestId("opt-2")).toBeInTheDocument()
  })

  it("keeps an edited dispute's unlisted period as free text", () => {
    state.payslips = payslips
    renderSection()
    openDetail() // the fixture's period matches no payslip
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }))
    expect(screen.getByDisplayValue("May 1-15, 2025")).toBeInTheDocument()
  })
})
