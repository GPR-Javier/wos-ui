import { describe, it, expect } from "vitest"
import {
  SAMPLE_FIGURES,
  figuresFromCandidate,
  figuresFromPayslip,
  peso,
} from "@/lib/payslip-figures"
import type { RunCandidate } from "@/lib/payroll-api"

const PERIOD = { from: "2026-08-01", to: "2026-08-15" }

function candidate(over: Partial<RunCandidate> = {}): RunCandidate {
  return {
    userId: 1,
    employeeId: "EMP-001",
    name: "Gene Paul Javier",
    position: "Software Engineer",
    monthlySalary: 100000,
    salarySource: "Contract (monthly)",
    basicSalary: 50000,
    allowances: 5499,
    allowanceLines: [],
    overtimePay: 0,
    overtimeLines: [],
    adjustmentLines: [],
    grossPay: 55499,
    absences: 0,
    statutoryDeductions: 0,
    statutoryLines: [],
    deductionLines: [],
    totalDeductions: 0,
    netPay: 55499,
    eligible: true,
    reason: null,
    ...over,
  }
}

describe("peso", () => {
  it("always shows two decimals", () => {
    expect(peso(50000)).toBe("₱50,000.00")
    expect(peso(1234.5)).toBe("₱1,234.50")
  })

  it("renders a dash for missing figures rather than ₱0.00", () => {
    // A figure payroll didn't compute is not the same as a figure that is zero.
    expect(peso(null)).toBe("—")
    expect(peso(undefined)).toBe("—")
  })
})

describe("figuresFromCandidate", () => {
  it("itemises deductions into government, named, and leave groups", () => {
    const f = figuresFromCandidate(
      candidate({
        statutoryDeductions: 2560,
        statutoryLines: [
          { label: "SSS", amount: 675 },
          { label: "PhilHealth", amount: 312.5 },
          { label: "Pag-IBIG / HDMF", amount: 100 },
          { label: "Withholding tax (BIR)", amount: 1472.5 },
        ],
        deductionLines: [
          { label: "Salary Loan", amount: 500 },
          { label: "Cash Advance", amount: 1000 },
        ],
        absences: 1000,
        totalDeductions: 5060,
      }),
      PERIOD
    )
    expect(f.deductions.groups!.map((g) => g.label)).toEqual([
      "Government",
      "Loans & other",
      "Leave",
    ])
    expect(f.deductions.groups![1].rows).toEqual([
      { label: "Salary Loan", amount: "₱500.00" },
      { label: "Cash Advance", amount: "₱1,000.00" },
    ])
  })

  it("omits groups that have no lines", () => {
    const f = figuresFromCandidate(
      candidate({
        statutoryDeductions: 2560,
        statutoryLines: [{ label: "SSS", amount: 2560 }],
        totalDeductions: 2560,
      }),
      PERIOD
    )
    expect(f.deductions.groups!.map((g) => g.label)).toEqual(["Government"])
  })

  it("surfaces any amount the itemised lines don't account for", () => {
    // A breakdown that quietly disagrees with its own total is worse than an ugly extra row.
    const f = figuresFromCandidate(
      candidate({
        statutoryDeductions: 1000,
        statutoryLines: [{ label: "SSS", amount: 1000 }],
        deductionLines: [],
        absences: 0,
        totalDeductions: 1750,
      }),
      PERIOD
    )
    const other = f.deductions.groups!.find((g) => g.label === "Other")!
    expect(other.rows).toEqual([
      { label: "Other deductions", amount: "₱750.00" },
    ])
  })

  it("adds no 'other' row when the lines fully explain the total", () => {
    const f = figuresFromCandidate(
      candidate({
        statutoryDeductions: 1000,
        statutoryLines: [{ label: "SSS", amount: 1000 }],
        deductionLines: [{ label: "Salary Loan", amount: 500 }],
        absences: 250,
        totalDeductions: 1750,
      }),
      PERIOD
    )
    expect(f.deductions.groups!.map((g) => g.label)).not.toContain("Other")
  })

  it("itemises allowances and overtime rather than showing one total", () => {
    const f = figuresFromCandidate(
      candidate({
        allowances: 1000,
        allowanceLines: [
          { label: "Transportation", amount: 600 },
          { label: "Meal", amount: 400 },
        ],
        overtimePay: 1240,
        overtimeLines: [
          { overtimeType: "REGULAR", hours: 6, amount: 710 },
          {
            overtimeType: "REGULAR_HOLIDAY_REST_DAY_OT",
            hours: 4,
            amount: 530,
          },
        ],
      }),
      PERIOD
    )
    expect(f.allowances.rows).toEqual([
      { label: "Transportation", amount: "₱600.00" },
      { label: "Meal", amount: "₱400.00" },
    ])
    // Enum names must never reach an employee's payslip — and the wording matches the OT screens.
    expect(f.overtime.rows!.map((r) => r.label)).toEqual([
      "Regular OT · 6 hrs",
      "Reg. Holiday + RD OT · 4 hrs",
    ])
  })

  it("falls back to a summary row when payroll gave a total but no lines", () => {
    const f = figuresFromCandidate(
      candidate({ allowances: 5499, allowanceLines: [] }),
      PERIOD
    )
    expect(f.allowances.rows).toEqual([
      { label: "Allowances", amount: "₱5,499.00" },
    ])
  })

  it("marks zero sections empty so the renderer omits them", () => {
    // The screenshot case: no overtime, no deductions. Printing rows of ₱0.00 is noise.
    const f = figuresFromCandidate(candidate(), PERIOD)
    expect(f.overtime.empty).toBe(true)
    expect(f.deductions.empty).toBe(true)
    expect(f.allowances.empty).toBe(false)
  })

  it("keeps a section when it has any value", () => {
    const f = figuresFromCandidate(candidate({ overtimePay: 1240 }), PERIOD)
    expect(f.overtime.empty).toBe(false)
    expect(f.overtime.total).toBe("₱1,240.00")
  })

  it("shows the salary source next to basic pay", () => {
    // An unexpected basic figure is otherwise untraceable from the preview.
    const f = figuresFromCandidate(candidate(), PERIOD)
    expect(f.compensation.rows![0].label).toBe("Basic pay · Contract (monthly)")
  })

  it("falls back to the employee id when there is no name", () => {
    const f = figuresFromCandidate(candidate({ name: null }), PERIOD)
    expect(f.header[0]).toEqual({ label: "Employee", amount: "EMP-001" })
  })

  it("exposes real values for {{token}} interpolation", () => {
    const f = figuresFromCandidate(candidate(), PERIOD, "Acme Corp")
    expect(f.values).toMatchObject({
      companyName: "Acme Corp",
      employeeName: "Gene Paul Javier",
      periodStart: "2026-08-01",
      periodEnd: "2026-08-15",
      netPay: "₱55,499.00",
    })
  })

  it("survives an all-null candidate without throwing", () => {
    const f = figuresFromCandidate(
      candidate({
        basicSalary: null,
        allowances: null,
        overtimePay: null,
        grossPay: null,
        absences: null,
        statutoryDeductions: null,
        totalDeductions: null,
        netPay: null,
        position: null,
        salarySource: null,
      }),
      PERIOD
    )
    expect(f.netPay).toBe("—")
    expect(f.deductions.empty).toBe(true)
    expect(f.compensation.rows![0].label).toBe("Basic pay")
  })
})

describe("sample figures", () => {
  it("reconciles, because an admin checking the preview will add them up", () => {
    // 12,500 basic + 1,240 overtime + 1,000 allowances = 14,740 gross
    // 14,740 gross − 4,060 deductions = 10,680 net
    const num = (s: string) => Number(s.replace(/[₱,]/g, ""))
    const sum = (rows: { amount: string }[]) =>
      rows.reduce((t, r) => t + num(r.amount), 0)

    const basic = sum(SAMPLE_FIGURES.compensation.rows!)
    const ot = num(SAMPLE_FIGURES.overtime.total!)
    const allow = num(SAMPLE_FIGURES.allowances.total!)
    const gross = num(SAMPLE_FIGURES.grossPay)
    const ded = num(SAMPLE_FIGURES.deductions.total!)

    expect(basic + ot + allow).toBe(gross)
    expect(gross - ded).toBe(num(SAMPLE_FIGURES.netPay))
  })

  it("keeps each section's rows consistent with its total", () => {
    const num = (s: string) => Number(s.replace(/[₱,]/g, ""))
    const sum = (rows: { amount: string }[]) =>
      rows.reduce((t, r) => t + num(r.amount), 0)

    expect(sum(SAMPLE_FIGURES.overtime.rows!)).toBe(
      num(SAMPLE_FIGURES.overtime.total!)
    )
    expect(sum(SAMPLE_FIGURES.allowances.rows!)).toBe(
      num(SAMPLE_FIGURES.allowances.total!)
    )
    const dedRows = SAMPLE_FIGURES.deductions.groups!.flatMap((g) => g.rows)
    expect(sum(dedRows)).toBe(num(SAMPLE_FIGURES.deductions.total!))
  })
})

describe("company name", () => {
  it("is omitted when unknown, so a resolved value isn't overridden by a blank", () => {
    // PayslipDocument resolves the company itself and merges underneath these values; a ""
    // here would win and print an empty company header.
    const f = figuresFromCandidate(candidate(), PERIOD)
    expect("companyName" in (f.values ?? {})).toBe(false)
  })

  it("is included when the caller supplies it", () => {
    const f = figuresFromCandidate(candidate(), PERIOD, "Acme Corp")
    expect(f.values!.companyName).toBe("Acme Corp")
  })
})

describe("figuresFromPayslip", () => {
  const payslip = {
    employeeName: "Gene Paul Javier",
    employeeId: "gpauljavier",
    position: "Software Engineer",
    periodStart: "2026-08-16",
    periodEnd: "2026-08-31",
    basicSalary: 50000,
    incentives: 5499,
    allowanceLines: [
      { label: "Food", amount: 1500 },
      { label: "Transportation", amount: 3000 },
      { label: "Attendance Xhit", amount: 999 },
    ],
    overtimePay: 0,
    overtimeBreakdown: [],
    grossPay: 55499,
    absences: 0,
    sss: 1350,
    philhealth: 1250,
    pagibig: 200,
    tax: 5966.75,
    deductionLines: [
      { label: "SSS Contribution", amount: 3500 },
      { label: "Withholding Tax", amount: 15000 },
    ],
    totalDeductions: 27266.75,
    netPay: 28232.25,
    status: "released",
  }

  it("shows named deductions, not just the statutory four", () => {
    // The employee view previously listed only SSS/PhilHealth/Pag-IBIG/tax under a total that
    // included the loans too, so the payslip could not be reconciled by the person paid.
    const f = figuresFromPayslip(payslip)
    const labels = f.deductions.groups!.flatMap((g) =>
      g.rows.map((r) => r.label)
    )
    expect(labels).toContain("SSS Contribution")
    expect(labels).toContain("Withholding Tax")
  })

  it("itemises allowances rather than a single total", () => {
    const f = figuresFromPayslip(payslip)
    expect(f.allowances.rows!.map((r) => r.label)).toEqual([
      "Food",
      "Transportation",
      "Attendance Xhit",
    ])
    expect(f.allowances.total).toBe("₱5,499.00")
  })

  it("lists deductions that sum to the stated total", () => {
    const f = figuresFromPayslip(payslip)
    const num = (s: string) => Number(s.replace(/[₱,]/g, ""))
    const sum = f.deductions
      .groups!.flatMap((g) => g.rows)
      .reduce((t, r) => t + num(r.amount), 0)
    expect(sum).toBeCloseTo(num(f.deductions.total!), 2)
  })

  it("surfaces an unexplained remainder instead of hiding it", () => {
    const f = figuresFromPayslip({ ...payslip, totalDeductions: 28266.75 })
    const other = f.deductions.groups!.find((g) => g.label === "Other")!
    expect(other.rows[0].amount).toBe("₱1,000.00")
  })

  it("agrees with the candidate projection on grouping", () => {
    // The employee's payslip and the admin's preview of the same person must read alike.
    const f = figuresFromPayslip(payslip)
    expect(f.deductions.groups!.map((g) => g.label)).toEqual([
      "Government",
      "Loans & other",
    ])
  })
})

/**
 * One-off adjustments ride inside the Allowances and Deductions sections rather than getting a
 * payslip block of their own: blocks are locked and seeded, so a company holding a customised
 * layout would never see a new one, and its gross would stop matching the sections above it.
 * These tests pin that placement, and pin that the figures still reconcile.
 */
describe("adjustments", () => {
  const num = (s: string) => Number(s.replace(/[₱,−]/g, ""))

  it("groups an earning adjustment alongside the allowances and renames the section", () => {
    const f = figuresFromCandidate(
      candidate({
        allowances: 1000,
        allowanceLines: [{ label: "Transportation", amount: 1000 }],
        adjustmentLines: [{ label: "Salary dispute May 1-15", amount: 2500 }],
        grossPay: 53500,
      }),
      PERIOD
    )
    expect(f.allowances.groups!.map((g) => g.label)).toEqual([
      "Allowances",
      "Adjustments",
    ])
    // The heading override is what stops a dispute payout reading as an allowance.
    expect(f.allowances.heading).toBe("Allowances & adjustments")
    // Total covers both, because gross pay does.
    expect(f.allowances.total).toBe("₱3,500.00")
  })

  it("keeps the plain allowances section when there are no adjustments", () => {
    const f = figuresFromCandidate(
      candidate({
        allowances: 1000,
        allowanceLines: [{ label: "Transportation", amount: 1000 }],
      }),
      PERIOD
    )
    expect(f.allowances.groups).toBeUndefined()
    expect(f.allowances.heading).toBeUndefined()
    expect(f.allowances.total).toBe("₱1,000.00")
  })

  it("prints a deduction-side adjustment unsigned in its own group", () => {
    const f = figuresFromCandidate(
      candidate({
        adjustmentLines: [{ label: "Overpayment recovery", amount: -1500 }],
        totalDeductions: 1500,
      }),
      PERIOD
    )
    const group = f.deductions.groups!.find((g) => g.label === "Adjustments")!
    // The section it sits under already says the money went out, so no minus sign.
    expect(group.rows).toEqual([
      { label: "Overpayment recovery", amount: "₱1,500.00" },
    ])
    // An earning-only section stays empty rather than printing a zero total.
    expect(f.allowances.groups).toBeUndefined()
  })

  it("does not double-report a recovery as an unexplained remainder", () => {
    // The "Other" bucket exists for figures nothing accounts for. A recovery is accounted for, so
    // counting it there as well would show the same deduction twice.
    const f = figuresFromCandidate(
      candidate({
        adjustmentLines: [{ label: "Overpayment recovery", amount: -1500 }],
        totalDeductions: 1500,
      }),
      PERIOD
    )
    expect(f.deductions.groups!.map((g) => g.label)).toEqual(["Adjustments"])
    const sum = f.deductions
      .groups!.flatMap((g) => g.rows)
      .reduce((t, r) => t + num(r.amount), 0)
    expect(sum).toBeCloseTo(num(f.deductions.total!), 2)
  })

  it("splits a mixed set across both sides", () => {
    const f = figuresFromPayslip({
      incentives: 0,
      allowanceLines: [],
      adjustmentLines: [
        { label: "Dispute correction", amount: 2500 },
        { label: "Equipment", amount: -400 },
      ],
      totalDeductions: 400,
      grossPay: 2500,
    })
    expect(f.allowances.groups!.map((g) => g.label)).toEqual(["Adjustments"])
    expect(f.allowances.total).toBe("₱2,500.00")
    expect(
      f.deductions.groups!.find((g) => g.label === "Adjustments")!.rows
    ).toEqual([{ label: "Equipment", amount: "₱400.00" }])
  })

  it("ignores zero-amount lines on both sides", () => {
    const f = figuresFromPayslip({
      incentives: 500,
      allowanceLines: [{ label: "Meal", amount: 500 }],
      adjustmentLines: [{ label: "Written off", amount: 0 }],
      totalDeductions: 0,
    })
    expect(f.allowances.groups).toBeUndefined()
    expect(f.deductions.groups!.some((g) => g.label === "Adjustments")).toBe(
      false
    )
  })

  it("agrees between the preview and the payslip for the same figures", () => {
    // A preview that disagrees with the document it previews is worse than none.
    const lines = [{ label: "Dispute correction", amount: 2500 }]
    const fromCandidate = figuresFromCandidate(
      candidate({ allowances: 0, adjustmentLines: lines }),
      PERIOD
    )
    const fromPayslip = figuresFromPayslip({
      incentives: 0,
      adjustmentLines: lines,
    })
    expect(fromPayslip.allowances).toEqual(fromCandidate.allowances)
  })
})
