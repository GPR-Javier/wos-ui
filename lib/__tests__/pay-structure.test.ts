import { describe, it, expect } from "vitest"
import {
  adjustAmount,
  fromDrafts,
  isFixedPricePeriod,
  lineValue,
  payTotals,
  peso,
  sumLines,
  toDrafts,
  toMonthly,
  type PayLineDraft,
  type PayStructure,
} from "@/lib/pay-structure"

const line = (over: Partial<PayLineDraft> = {}): PayLineDraft => ({
  name: "Transportation",
  amount: "3000",
  amountType: "FIXED",
  schedule: "EVERY_PAYROLL",
  ...over,
})

const structure = (over: Partial<PayStructure> = {}): PayStructure => ({
  basicAmount: "50000",
  period: "monthly",
  allowances: [],
  deductions: [],
  ...over,
})

describe("drafts", () => {
  it("fills the defaults the older position setups omitted", () => {
    // amountType and schedule postdate the first line items, so null has to mean the old behaviour.
    const [d] = toDrafts([{ name: "Food", amount: 1500 }])
    expect(d).toEqual({
      name: "Food",
      amount: "1500",
      amountType: "FIXED",
      schedule: "EVERY_PAYROLL",
    })
  })

  it("round-trips a complete line", () => {
    const original = [
      {
        name: "Loan",
        amount: 5,
        amountType: "PERCENTAGE" as const,
        schedule: "SECOND_PAYROLL" as const,
      },
    ]
    expect(fromDrafts(toDrafts(original))).toEqual(original)
  })

  /** A half-filled row is someone mid-thought, not a line worth sending to payroll. */
  it("drops rows with no name or no amount", () => {
    const drafts = [
      line(),
      line({ name: "   ", amount: "100" }),
      line({ name: "Meal", amount: "" }),
    ]
    expect(fromDrafts(drafts)).toHaveLength(1)
  })

  it("trims the name, since it becomes the payslip label", () => {
    expect(fromDrafts([line({ name: "  Rice  " })])[0].name).toBe("Rice")
  })

  it("treats an unparseable amount as zero rather than NaN", () => {
    expect(fromDrafts([line({ amount: "abc" })])[0].amount).toBe(0)
  })

  it("survives a null list", () => {
    expect(toDrafts(null)).toEqual([])
    expect(toDrafts(undefined)).toEqual([])
  })
})

describe("line values", () => {
  it("takes a fixed amount at face value", () => {
    expect(lineValue(line({ amount: "1500" }), 50000)).toBe(1500)
  })

  /** A percentage is meaningless without the basic it applies to — hence the second argument. */
  it("resolves a percentage against basic", () => {
    expect(
      lineValue(line({ amount: "10", amountType: "PERCENTAGE" }), 50000)
    ).toBe(5000)
  })

  it("sums a mixed list", () => {
    const lines = [
      line({ amount: "1500" }),
      line({ amount: "10", amountType: "PERCENTAGE" }),
    ]
    expect(sumLines(lines, 50000)).toBe(6500)
  })
})

describe("totals", () => {
  it("adds allowances into gross and takes deductions off after", () => {
    const t = payTotals(
      structure({
        allowances: [line({ amount: "1500" }), line({ amount: "3000" })],
        deductions: [line({ amount: "2000" })],
      })
    )
    expect(t.basic).toBe(50000)
    expect(t.allowances).toBe(4500)
    expect(t.gross).toBe(54500)
    expect(t.deductions).toBe(2000)
    expect(t.netBeforeStatutory).toBe(52500)
  })

  /**
   * netBeforeStatutory is deliberately not take-home: SSS, PhilHealth, Pag-IBIG and withholding
   * tax are payroll's to compute from the monthly basis. Guessing here would print a figure the
   * payslip then contradicts, which is the exact failure the shared component exists to prevent.
   */
  it("stops short of statutory deductions", () => {
    const t = payTotals(structure())
    expect(t.netBeforeStatutory).toBe(t.gross)
  })

  it("treats an empty basic as zero", () => {
    expect(payTotals(structure({ basicAmount: "" })).basic).toBe(0)
  })
})

describe("period conversion", () => {
  /** Mirrors SalaryResolver.toMonthly in wos-payroll — the table payroll actually pays by. */
  it.each([
    ["monthly", 50000, 50000],
    ["semi-monthly", 25000, 50000],
    ["weekly", 10000, 43330],
    ["daily", 2000, 44000],
    ["hourly", 300, 52800],
    ["yearly", 600000, 50000],
  ])("converts %s to monthly", (period, amount, expected) => {
    expect(toMonthly(amount, period)).toBeCloseTo(expected, 0)
  })

  it("takes an unrecognised period at face value, as payroll does", () => {
    expect(toMonthly(50000, "fortnightly")).toBe(50000)
  })

  it("recognises a fixed-price contract however it is spelled", () => {
    expect(isFixedPricePeriod("fixed-price")).toBe(true)
    expect(isFixedPricePeriod("Fixed Price")).toBe(true)
    expect(isFixedPricePeriod("monthly")).toBe(false)
    expect(isFixedPricePeriod(null)).toBe(false)
  })
})

describe("peso", () => {
  it("always shows two decimals", () => {
    expect(peso(50000)).toBe("₱50,000.00")
    expect(peso(1234.5)).toBe("₱1,234.50")
  })
})

describe("adjustAmount", () => {
  it("adds a flat amount", () => {
    expect(adjustAmount(50000, 5000, "AMOUNT", 1)).toBe(55000)
  })

  it("subtracts a flat amount", () => {
    expect(adjustAmount(50000, 5000, "AMOUNT", -1)).toBe(45000)
  })

  /** "A 10% raise" means 10% of what they earn now — not 10% of basic, nor 10 percentage points. */
  it("takes a percentage of the line's own current value", () => {
    expect(adjustAmount(50000, 10, "PERCENT", 1)).toBe(55000)
    expect(adjustAmount(3000, 10, "PERCENT", 1)).toBe(3300)
  })

  it("subtracts a percentage", () => {
    expect(adjustAmount(50000, 10, "PERCENT", -1)).toBe(45000)
  })

  /**
   * A negative pay line is a deduction wearing the wrong label — every total downstream would
   * invert, silently. Floor it instead.
   */
  it("floors at zero rather than going negative", () => {
    expect(adjustAmount(1000, 5000, "AMOUNT", -1)).toBe(0)
    expect(adjustAmount(1000, 150, "PERCENT", -1)).toBe(0)
  })

  it("rounds to centavos", () => {
    expect(adjustAmount(3333, 10, "PERCENT", 1)).toBe(3666.3)
  })

  /** Nothing to take a percentage of — a zero line can only be raised by an exact amount. */
  it("cannot grow a zero line by a percentage", () => {
    expect(adjustAmount(0, 50, "PERCENT", 1)).toBe(0)
    expect(adjustAmount(0, 500, "AMOUNT", 1)).toBe(500)
  })
})
