import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { render, screen, fireEvent, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type {
  AdjustmentSummary,
  SalaryAdjustment,
} from "@/lib/salary-adjustment-api"

const {
  createMutate,
  updateMutate,
  voidMutate,
  approveMutate,
  rejectMutate,
  changeSalaryMutate,
  state,
} = vi.hoisted(() => ({
  createMutate: vi.fn(),
  updateMutate: vi.fn(),
  voidMutate: vi.fn(),
  approveMutate: vi.fn(),
  rejectMutate: vi.fn(),
  changeSalaryMutate: vi.fn(),
  state: {
    payPackage: undefined as Record<string, unknown> | undefined,
    paged: undefined as
      | {
          content: SalaryAdjustment[]
          totalElements: number
          totalPages: number
        }
      | undefined,
    summary: undefined as AdjustmentSummary | undefined,
    loading: false,
    lastListParams: undefined as unknown,
  },
}))

vi.mock("@/hooks/use-salary-adjustment", () => ({
  useSalaryAdjustments: (params: unknown) => {
    state.lastListParams = params
    return { data: state.paged, isLoading: state.loading }
  },
  useAdjustmentSummary: () => ({ data: state.summary }),
  // One pass over a pay package is now ONE adjustment carrying several parts.
  useCreateSalaryAdjustment: () => ({
    mutate: createMutate,
    isPending: false,
    error: null,
  }),
  useApproveSalaryAdjustment: () => ({
    mutate: approveMutate,
    isPending: false,
    error: null,
  }),
  useRejectSalaryAdjustment: () => ({
    mutate: rejectMutate,
    isPending: false,
    error: null,
  }),
  useUpdateSalaryAdjustment: () => ({
    mutate: updateMutate,
    isPending: false,
    error: null,
  }),
  useVoidSalaryAdjustment: () => ({ mutate: voidMutate, isPending: false }),
  // Current pay comes resolved from payroll — contract first, then the position salary grade —
  // rather than being re-derived here, which is what used to show ₱0.00 for a graded employee.
  usePayPackage: (userId: number | null) => ({
    data: userId ? state.payPackage : undefined,
    isLoading: false,
  }),
}))

vi.mock("@/hooks/use-contract", () => ({
  useChangeSalary: () => ({
    mutate: changeSalaryMutate,
    isPending: false,
    error: null,
  }),
}))

vi.mock("@/hooks/use-hr", () => ({
  useHrEmployees: () => ({
    data: {
      content: [
        {
          id: 42,
          employeeId: "EMP-042",
          firstName: "Juan",
          lastName: "Cruz",
          email: "juan@gpr.com",
          department: "Teaching",
          position: "Teacher",
          status: "active",
          startDate: "2024-01-01",
        },
      ],
    },
    isLoading: false,
  }),
}))

import { SalaryAdjustmentManagementSection } from "@/components/dashboard/admin/salary-adjustment-management"

function adjustment(over: Partial<SalaryAdjustment> = {}): SalaryAdjustment {
  return {
    id: 3,
    userId: 42,
    userName: "Juan Cruz",
    userEmail: "juan@gpr.com",
    type: "CORRECTION",
    netAmount: 2500,
    lines: [
      {
        label: "Salary dispute May 1-15, 2025",
        type: "CORRECTION",
        earning: true,
        amount: 2500,
      },
    ],
    reason: "Salary dispute May 1-15, 2025",
    status: "PENDING_APPROVAL",
    sourceType: "SALARY_DISPUTE",
    sourceId: 7,
    payrollRunId: null,
    payrollRunPeriod: null,
    payslipId: null,
    postedAt: null,
    approvedByUserId: null,
    approvedByName: null,
    approvedAt: null,
    decisionNote: null,
    createdByUserId: 1,
    createdAt: "2026-12-01T09:00:00",
    ...over,
  }
}

function renderSection() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <SalaryAdjustmentManagementSection />
    </QueryClientProvider>
  )
}

function firstRow() {
  return within(screen.getByRole("table")).getAllByRole("row")[1]
}

beforeEach(() => {
  vi.clearAllMocks()
  state.loading = false
  state.paged = { content: [adjustment()], totalElements: 1, totalPages: 1 }
  state.summary = {
    awaitingApprovalCount: 3,
    awaitingApprovalNet: 4200,
    approvedCount: 2,
    approvedNet: 1500,
    postedCount: 11,
    postedNet: 38000,
  }
  state.payPackage = {
    userId: 42,
    basicAmount: 50000,
    period: "monthly",
    monthlyEquivalent: 50000,
    source: "Contract (monthly)",
    contractId: 12,
    contractNumber: "EC-0012",
    effectiveFrom: "2025-01-01",
    allowances: [],
    deductions: [],
    problem: null,
  }
})

describe("listing", () => {
  it("opens on the queue that needs a decision, not the one awaiting a run", () => {
    renderSection()
    expect(state.lastListParams).toMatchObject({ status: "PENDING_APPROVAL" })
  })

  it("shows where a row came from, so a dispute payout is traceable", () => {
    renderSection()
    // Exact, so this matches the Source cell and not the reason text that begins the same way.
    expect(within(firstRow()).getByText("Salary dispute")).toBeInTheDocument()
    expect(within(firstRow()).getByText(/#7/)).toBeInTheDocument()
  })

  it("signs the amount so a deduction cannot be read as a credit", () => {
    state.paged = {
      content: [
        adjustment({
          id: 4,
          type: "RECOVERY",
          netAmount: -1500,
          lines: [
            {
              label: "Overpayment recovery",
              type: "RECOVERY",
              earning: false,
              amount: 1500,
            },
          ],
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    expect(within(firstRow()).getByText("−₱1,500.00")).toBeInTheDocument()
  })

  /**
   * A posted adjustment is money already on a payslip — editing it would make that payslip
   * disagree with itself, so the actions are gone and only the paid date remains.
   */
  it("offers no edit or void on a posted row", () => {
    state.paged = {
      content: [
        adjustment({
          status: "POSTED",
          payrollRunId: 9,
          payrollRunPeriod: "Dec 1-15, 2026",
          postedAt: "2026-12-16T02:00:00",
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    expect(within(firstRow()).queryByTitle("Edit")).toBeNull()
    expect(within(firstRow()).queryByTitle("Void")).toBeNull()
    expect(within(firstRow()).getByText(/Paid/)).toBeInTheDocument()
  })

  /** The decision is the gate the whole lifecycle exists for. */
  it("offers approve and reject only while a decision is owed", () => {
    renderSection()
    expect(within(firstRow()).getByTitle("Approve")).toBeInTheDocument()
    expect(within(firstRow()).getByTitle("Reject")).toBeInTheDocument()
  })

  it("offers no decision on an already-approved row, but still lets it be voided", () => {
    state.paged = {
      content: [adjustment({ status: "APPROVED" })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    expect(within(firstRow()).queryByTitle("Approve")).toBeNull()
    expect(within(firstRow()).queryByTitle("Edit")).toBeNull()
    // Still unpaid, so it can be withdrawn right up until a run takes it.
    expect(within(firstRow()).getByTitle("Void")).toBeInTheDocument()
  })

  it("shows why a rejected row was turned down", () => {
    state.paged = {
      content: [
        adjustment({ status: "REJECTED", decisionNote: "Budget not approved" }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    expect(
      within(firstRow()).getByText("Budget not approved")
    ).toBeInTheDocument()
  })

  /** A mixed adjustment has no single type; claiming one would mislabel it. */
  it("labels a mixed adjustment as mixed", () => {
    state.paged = {
      content: [
        adjustment({
          type: null,
          netAmount: 2200,
          lines: [
            { label: "Raise", type: "CORRECTION", earning: true, amount: 2500 },
            {
              label: "Equipment",
              type: "DEDUCTION",
              earning: false,
              amount: 300,
            },
          ],
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    expect(within(firstRow()).getByText("Mixed")).toBeInTheDocument()
    // The parts are summarised in the row, so it explains itself unopened.
    expect(
      within(firstRow()).getByText(/Raise \+₱2,500.00/)
    ).toBeInTheDocument()
    expect(
      within(firstRow()).getByText(/Equipment −₱300.00/)
    ).toBeInTheDocument()
  })

  it("tells an empty queue where adjustments come from", () => {
    state.paged = { content: [], totalElements: 0, totalPages: 0 }
    renderSection()
    expect(
      screen.getByText(/Approving a salary dispute creates one/)
    ).toBeInTheDocument()
  })
})

/**
 * Building an adjustment: nudge the employee's actual pay lines, and each nudge becomes a *part*
 * of one adjustment — one decision, approved and tracked once, while the payslip still prints
 * each part under its own label.
 */
describe("create dialog", () => {
  function openCreate() {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /New adjustment/ }))
  }

  function pickEmployee() {
    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/), {
      target: { value: "Juan" },
    })
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Juan Cruz"))
  }

  /**
   * Nudge a pay line, staging one part. The popover defaults to percent — of the line's own value
   * — so `exact` is needed for a flat peso figure.
   */
  function nudge(
    line: string,
    value: string,
    opts: { down?: boolean; exact?: boolean } = {}
  ) {
    fireEvent.click(
      screen.getByTitle(`${opts.down ? "Decrease" : "Increase"} ${line}`)
    )
    fireEvent.change(screen.getByPlaceholderText("0"), { target: { value } })
    if (opts.exact) fireEvent.click(screen.getByTitle("Exact amount"))
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
  }

  function setReason(text: string) {
    fireEvent.change(screen.getByPlaceholderText(/Annual merit increase/), {
      target: { value: text },
    })
  }

  const submit = () =>
    screen.getByRole("button", { name: "Submit for approval" })

  it("will not submit with nothing staged", () => {
    openCreate()
    pickEmployee()
    expect(submit()).toBeDisabled()
  })

  it("says where parts come from before any are staged", () => {
    openCreate()
    pickEmployee()
    expect(
      screen.getByText(/Use the \+ and − above to adjust a pay line/)
    ).toBeInTheDocument()
  })

  it("stages a part from a nudge, with its amount and a default label", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "10") // 10% of ₱50,000

    expect(screen.getByText(/This adjustment \(1 part\)/)).toBeInTheDocument()
    expect(screen.getByDisplayValue("5000")).toBeInTheDocument()
    expect(screen.getByDisplayValue("Increase — basic pay")).toBeInTheDocument()
  })

  /** The whole point of parts: one record, however many pay lines it touches. */
  it("sends several parts as ONE adjustment", () => {
    state.payPackage = {
      ...state.payPackage,
      allowances: [{ name: "Transportation", amount: 3000 }],
    }
    openCreate()
    pickEmployee()
    nudge("basic pay", "10") // +₱5,000
    nudge("Transportation", "10", { down: true }) // −₱300
    setReason("Annual merit increase")

    expect(screen.getByText(/This adjustment \(2 parts\)/)).toBeInTheDocument()
    fireEvent.click(submit())

    expect(createMutate).toHaveBeenCalledWith(
      {
        userId: 42,
        reason: "Annual merit increase",
        lines: [
          {
            label: "Increase — basic pay",
            type: "CORRECTION",
            amount: 5000,
          },
          {
            label: "Decrease — Transportation",
            type: "DEDUCTION",
            amount: 300,
          },
        ],
      },
      expect.anything()
    )
  })

  /** Building one only proposes it — agreeing is a separate act by someone with the authority. */
  it("submits for approval rather than creating outright", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    setReason("Merit increase")
    expect(submit()).toBeInTheDocument()
  })

  it("will not submit without saying what the adjustment is for", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    expect(submit()).toBeDisabled()

    setReason("Merit increase")
    expect(submit()).not.toBeDisabled()
  })

  /** A nudge can only infer direction; only the person deciding knows if it's a bonus. */
  it("lets the type be changed on a staged part", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    setReason("Q4 bonus")

    fireEvent.change(screen.getByDisplayValue("Correction"), {
      target: { value: "BONUS" },
    })
    fireEvent.click(submit())
    expect(createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [expect.objectContaining({ type: "BONUS" })],
      }),
      expect.anything()
    )
  })

  it("lets a part's label be rewritten — it is the payslip line", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    setReason("Q4 bonus")

    fireEvent.change(screen.getByDisplayValue("Increase — basic pay"), {
      target: { value: "Performance bonus" },
    })
    fireEvent.click(submit())
    expect(createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [expect.objectContaining({ label: "Performance bonus" })],
      }),
      expect.anything()
    )
  })

  it("blocks submission while a part has no label", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    setReason("Merit increase")

    fireEvent.change(screen.getByDisplayValue("Increase — basic pay"), {
      target: { value: "  " },
    })
    expect(submit()).toBeDisabled()
  })

  /**
   * One part per pay line. Two parts against basic pay produce two identically labelled rows on
   * the payslip, which reads as a mistake even when it is not.
   */
  it("closes a pay line once it has a part, and reopens it when that part goes", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })

    expect(screen.queryByTitle("Increase basic pay")).toBeNull()
    expect(screen.queryByTitle("Decrease basic pay")).toBeNull()
    expect(screen.getByText("adjusted below")).toBeInTheDocument()

    fireEvent.click(screen.getByTitle("Remove"))
    expect(screen.getByTitle("Increase basic pay")).toBeInTheDocument()
    expect(screen.queryByText("adjusted below")).toBeNull()
  })

  it("leaves the other pay lines open", () => {
    state.payPackage = {
      ...state.payPackage,
      allowances: [{ name: "Transportation", amount: 3000 }],
    }
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    expect(screen.getByTitle("Increase Transportation")).toBeInTheDocument()
  })
  it("drops a staged part", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    fireEvent.click(screen.getByTitle("Remove"))
    expect(screen.queryByText(/This adjustment \(/)).toBeNull()
    expect(submit()).toBeDisabled()
  })

  /** Staged parts were sized against the previous employee's figures. */
  it("clears staged parts when the employee changes", () => {
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true })
    expect(screen.getByText(/This adjustment \(1 part\)/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Change" }))
    expect(screen.queryByText(/This adjustment \(/)).toBeNull()
  })

  it("nets the parts so the overall effect is visible", () => {
    state.payPackage = {
      ...state.payPackage,
      allowances: [{ name: "Transportation", amount: 3000 }],
    }
    openCreate()
    pickEmployee()
    nudge("basic pay", "5000", { exact: true }) // +₱5,000
    nudge("Transportation", "1000", { down: true, exact: true }) // −₱1,000
    // The staged header's running net, not the effect summary's delta.
    expect(
      within(screen.getByText(/This adjustment \(/).parentElement!).getByText(
        "+₱4,000.00"
      )
    ).toBeInTheDocument()
  })
})

describe("edit and void", () => {
  it("edits an awaiting-approval row's parts without re-picking the employee", () => {
    renderSection()
    fireEvent.click(within(firstRow()).getByTitle("Edit"))
    // The employee is fixed: moving an adjustment to someone else is a different decision.
    expect(screen.queryByPlaceholderText(/Search by name or email/)).toBeNull()
    fireEvent.change(screen.getByDisplayValue("2500"), {
      target: { value: "1800" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(updateMutate).toHaveBeenCalledWith(
      {
        id: 3,
        body: {
          reason: "Salary dispute May 1-15, 2025",
          lines: [
            {
              label: "Salary dispute May 1-15, 2025",
              type: "CORRECTION",
              amount: 1800,
            },
          ],
        },
      },
      expect.anything()
    )
  })

  it("warns that voiding a dispute-sourced row leaves the dispute unpaid", () => {
    renderSection()
    fireEvent.click(within(firstRow()).getByTitle("Void"))
    expect(
      screen.getByText(/leaves that dispute approved with nothing behind it/)
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Void adjustment" }))
    expect(voidMutate).toHaveBeenCalledWith(3, expect.anything())
  })

  it("skips that warning for a manually entered row", () => {
    state.paged = {
      content: [adjustment({ sourceType: "MANUAL", sourceId: null })],
      totalElements: 1,
      totalPages: 1,
    }
    renderSection()
    fireEvent.click(within(firstRow()).getByTitle("Void"))
    expect(screen.queryByText(/leaves that dispute approved/)).toBeNull()
  })
})

/**
 * An amount means nothing without the salary it sits against — ₱5,000 is a rounding error at one
 * pay grade and a month's wages at another. Both dialogs read the in-force employment contract,
 * the same record payroll resolves pay from.
 */
describe("current salary context", () => {
  function openCreateWithEmployee() {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /New adjustment/ }))
    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/), {
      target: { value: "Juan" },
    })
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Juan Cruz"))
  }

  /**
   * Rendered by the shared compensation component, the same one the offer form and the payslip
   * projection use — so an offer, a contract and a payslip read alike rather than merely similar.
   */
  it("shows the in-force package once an employee is picked", () => {
    state.payPackage = {
      ...state.payPackage,
      allowances: [{ name: "Transportation", amount: 3000 }],
    }
    openCreateWithEmployee()
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.getByText("Current pay")).toBeInTheDocument()
    expect(dialog.getByText("Basic pay")).toBeInTheDocument()
    expect(dialog.getByText("₱50,000.00")).toBeInTheDocument()
    // Allowances are part of the package, not a separate screen.
    expect(dialog.getByText("Transportation")).toBeInTheDocument()
    expect(dialog.getByText("+₱3,000.00")).toBeInTheDocument()
    // Twice: the gross row and the footer, which coincide when there are no deductions.
    expect(dialog.getAllByText("₱53,000.00")).toHaveLength(2)
    expect(dialog.getByText(/EC-0012/)).toBeInTheDocument()
  })

  it("shows nothing before an employee is picked", () => {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /New adjustment/ }))
    expect(screen.queryByText("Current salary")).toBeNull()
  })

  /**
   * The figure can come from the position's salary grade rather than the contract. Deriving this
   * on the client read only the contract and showed ₱0.00 for an employee whose payslip said
   * ₱50,000 — payroll resolves it now, and says which rule supplied it.
   */
  it("shows pay that comes from the position salary grade", () => {
    state.payPackage = {
      ...state.payPackage,
      source: "Position salary grade",
      contractId: null,
      contractNumber: null,
      allowances: [{ name: "Food", amount: 1500 }],
    }
    openCreateWithEmployee()
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.getByText("₱50,000.00")).toBeInTheDocument()
    expect(dialog.getByText("Food")).toBeInTheDocument()
    expect(dialog.getByText(/Position salary grade/)).toBeInTheDocument()
  })

  /** Payroll's own words — "no position" and "no salary anywhere" need different fixes. */
  it("passes payroll's reason through when there is no pay to show", () => {
    state.payPackage = {
      ...state.payPackage,
      basicAmount: 0,
      problem: "No primary position assigned",
    }
    openCreateWithEmployee()
    expect(screen.getByText("No primary position assigned")).toBeInTheDocument()
  })
})

describe("change salary", () => {
  function openChange() {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /Change salary/ }))
    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/), {
      target: { value: "Juan" },
    })
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Juan Cruz"))
  }

  /**
   * The new package is edited through the breakdown's green + / red − rather than a plain field,
   * so the test drives the same control a user does. Only the "New package" breakdown is editable
   * — "Current pay" above it is the before half of the comparison.
   */
  function raiseBasicBy10Percent() {
    fireEvent.click(screen.getByTitle("Increase basic pay"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
  }

  it("will not submit without an employee and a new figure", () => {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /Change salary/ }))
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Change salary",
      })
    ).toBeDisabled()
  })

  it("shows the before and after with the percentage change", () => {
    openChange()
    raiseBasicBy10Percent()
    expect(screen.getByText(/50,000.00 → ₱55,000.00/)).toBeInTheDocument()
    expect(screen.getByText("+10.0%")).toBeInTheDocument()
  })

  it("submits the new salary with today's date and no back pay", () => {
    openChange()
    raiseBasicBy10Percent()
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Change salary",
      })
    )
    expect(changeSalaryMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        newSalaryAmount: 55000,
        salaryPeriod: "monthly",
        // Not backdated, so nothing has been paid at the old rate yet.
        postRetroAdjustment: false,
      }),
      expect.anything()
    )
  })

  /** The case that quietly owes money: periods already released were paid at the old rate. */
  it("offers back pay only once the date is backdated", () => {
    openChange()
    expect(screen.queryByText(/This date is in the past/)).toBeNull()

    fireEvent.change(
      screen.getByDisplayValue(new Date().toISOString().slice(0, 10)),
      {
        target: { value: "2026-01-01" },
      }
    )
    expect(screen.getByText(/This date is in the past/)).toBeInTheDocument()

    raiseBasicBy10Percent()
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Change salary",
      })
    )
    expect(changeSalaryMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveDate: "2026-01-01",
        postRetroAdjustment: true,
      }),
      expect.anything()
    )
  })

  it("can backdate without posting back pay", () => {
    openChange()
    fireEvent.change(
      screen.getByDisplayValue(new Date().toISOString().slice(0, 10)),
      {
        target: { value: "2026-01-01" },
      }
    )
    fireEvent.click(screen.getByLabelText(/Post the difference as back pay/))
    raiseBasicBy10Percent()
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Change salary",
      })
    )
    expect(changeSalaryMutate).toHaveBeenCalledWith(
      expect.objectContaining({ postRetroAdjustment: false }),
      expect.anything()
    )
  })
})

/**
 * A modal Radix Dialog marks everything outside its own content inert. A popover that portals to
 * document.body therefore renders *outside* the dialog, looks perfectly normal, and silently
 * ignores every click — Apply did nothing.
 *
 * `fireEvent` dispatches events directly and ignores `pointer-events`, so it cannot catch this.
 * These assert the structural property that makes the popover clickable instead: its content has
 * to live inside the dialog element.
 */
describe("adjust popover inside the dialog", () => {
  function openAdjustPopover() {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /New adjustment/ }))
    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/), {
      target: { value: "Juan" },
    })
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Juan Cruz"))
    fireEvent.click(screen.getByTitle("Increase basic pay"))
  }

  it("renders the popover inside the dialog, not on document.body", () => {
    openAdjustPopover()
    // By data-slot, not by role: the popover content is itself role="dialog", so matching on the
    // role finds both — which is the very nesting this asserts.
    const dialog = document.querySelector('[data-slot="dialog-content"]')!
    const apply = screen.getByRole("button", { name: "Apply" })
    expect(dialog.contains(apply)).toBe(true)
  })

  it("Apply reaches the form — the adjustment amount is filled from the nudge", () => {
    openAdjustPopover()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    // 10% of ₱50,000 basic.
    expect(screen.getByDisplayValue("5000")).toBeInTheDocument()
  })

  it("a decrease files as a deduction, not a bonus", () => {
    renderSection()
    fireEvent.click(screen.getByRole("button", { name: /New adjustment/ }))
    fireEvent.change(screen.getByPlaceholderText(/Search by name or email/), {
      target: { value: "Juan" },
    })
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Juan Cruz"))
    fireEvent.click(screen.getByTitle("Decrease basic pay"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(screen.getByDisplayValue("Deduction")).toBeInTheDocument()
  })
})

/**
 * The decision an adjustment waits on. It shows every part before asking, because the net alone
 * doesn't say what is being agreed to — "+₱2,200" could be a raise, or a raise and a clawback the
 * approver would have questioned.
 */
describe("approve / reject", () => {
  function openDecision(action: "Approve" | "Reject") {
    renderSection()
    fireEvent.click(within(firstRow()).getByTitle(action))
  }

  it("lists every part with the net underneath", () => {
    state.paged = {
      content: [
        adjustment({
          type: null,
          netAmount: 2200,
          reason: "Annual merit increase",
          lines: [
            { label: "Raise", type: "CORRECTION", earning: true, amount: 2500 },
            {
              label: "Equipment",
              type: "DEDUCTION",
              earning: false,
              amount: 300,
            },
          ],
        }),
      ],
      totalElements: 1,
      totalPages: 1,
    }
    openDecision("Approve")
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.getByText("Annual merit increase")).toBeInTheDocument()
    expect(dialog.getByText("Raise")).toBeInTheDocument()
    expect(dialog.getByText("+₱2,500.00")).toBeInTheDocument()
    expect(dialog.getByText("Equipment")).toBeInTheDocument()
    expect(dialog.getByText("−₱300.00")).toBeInTheDocument()
    expect(dialog.getByText("+₱2,200.00")).toBeInTheDocument()
  })

  it("approves with an optional note", () => {
    openDecision("Approve")
    expect(screen.getByRole("button", { name: "Approve" })).not.toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))
    expect(approveMutate).toHaveBeenCalledWith(
      { id: 3, note: null },
      expect.anything()
    )
  })

  /** "No" with no reason leaves the author nothing to act on. */
  it("will not reject without a note", () => {
    openDecision("Reject")
    const reject = screen.getByRole("button", { name: "Reject" })
    expect(reject).toBeDisabled()

    fireEvent.change(screen.getByPlaceholderText(/What would need to change/), {
      target: { value: "Budget not approved" },
    })
    expect(reject).not.toBeDisabled()
    fireEvent.click(reject)
    expect(rejectMutate).toHaveBeenCalledWith(
      { id: 3, note: "Budget not approved" },
      expect.anything()
    )
  })

  it("says what approving actually releases", () => {
    openDecision("Approve")
    expect(
      screen.getByText(/releases it to the next payroll run/)
    ).toBeInTheDocument()
  })

  it("warns that a rejection is final", () => {
    openDecision("Reject")
    expect(screen.getByText(/Rejecting is final/)).toBeInTheDocument()
  })
})
