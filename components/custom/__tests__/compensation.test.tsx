import { describe, it, expect, vi } from "vitest"
import React from "react"
import { render, screen, fireEvent } from "@testing-library/react"
import {
  CompensationBreakdown,
  CompensationForm,
} from "@/components/custom/compensation"
import type { PayStructure } from "@/lib/pay-structure"

function structure(over: Partial<PayStructure> = {}): PayStructure {
  return {
    basicAmount: "50000",
    period: "monthly",
    allowances: [],
    deductions: [],
    ...over,
  }
}

const allowance = (name: string, amount: string) => ({
  name,
  amount,
  amountType: "FIXED" as const,
  schedule: "EVERY_PAYROLL" as const,
})

describe("CompensationForm", () => {
  it("reports every edit through onChange rather than holding its own state", () => {
    // It is a controlled component on purpose: the contract form, the offer form and the
    // salary-change dialog each own their draft, and a second copy in here would drift from it.
    const onChange = vi.fn()
    render(<CompensationForm value={structure()} onChange={onChange} />)
    fireEvent.change(screen.getByPlaceholderText("0.00"), {
      target: { value: "55000" },
    })
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ basicAmount: "55000" })
    )
  })

  it("adds and removes allowance rows", () => {
    const onChange = vi.fn()
    render(<CompensationForm value={structure()} onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: /Add allowance/ }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        allowances: [expect.objectContaining({ name: "" })],
      })
    )

    onChange.mockClear()
    render(
      <CompensationForm
        value={structure({ allowances: [allowance("Food", "1500")] })}
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getAllByTitle("Remove allowance")[0])
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ allowances: [] })
    )
  })

  it("totals the package as it is typed", () => {
    render(
      <CompensationForm
        value={structure({
          allowances: [
            allowance("Food", "1500"),
            allowance("Transport", "3000"),
          ],
          deductions: [allowance("Loan", "2000")],
        })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText("₱54,500.00")).toBeInTheDocument() // gross
    expect(screen.getByText("−₱2,000.00")).toBeInTheDocument()
    expect(screen.getByText("₱52,500.00")).toBeInTheDocument() // before statutory
  })

  /**
   * The figure is labelled "before statutory", never "net" — payroll computes SSS, PhilHealth,
   * Pag-IBIG and tax from the monthly basis, and a "net" here would be contradicted by the payslip.
   */
  it("says plainly that statutory deductions are still to come", () => {
    render(
      <CompensationForm
        value={structure({ deductions: [allowance("Loan", "2000")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText(/Before statutory/)).toBeInTheDocument()
    expect(
      screen.getByText(/applied by payroll on top of this/)
    ).toBeInTheDocument()
  })

  it("warns that statutory items must not be entered as company deductions", () => {
    render(<CompensationForm value={structure()} onChange={vi.fn()} />)
    expect(screen.getByText(/must not be added here/)).toBeInTheDocument()
  })

  it("toggles a deduction between a fixed amount and a percentage of basic", () => {
    const onChange = vi.fn()
    render(
      <CompensationForm
        value={structure({ deductions: [allowance("Loan", "10")] })}
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByTitle(/switch to a percentage/))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        deductions: [expect.objectContaining({ amountType: "PERCENTAGE" })],
      })
    )
  })

  it("resolves a percentage line against basic so it can be read", () => {
    render(
      <CompensationForm
        value={structure({
          deductions: [
            { ...allowance("Loan", "10"), amountType: "PERCENTAGE" },
          ],
        })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText("= ₱5,000.00")).toBeInTheDocument()
  })

  it("shows the monthly equivalent when the period is not monthly", () => {
    render(
      <CompensationForm
        value={structure({ basicAmount: "25000", period: "semi-monthly" })}
        onChange={vi.fn()}
      />
    )
    expect(
      screen.getByText(/₱50,000.00 per month equivalent/)
    ).toBeInTheDocument()
  })

  /** Payroll will not run a project fee, and an offer that implies otherwise misleads. */
  it("warns that a fixed-price contract produces no payslips", () => {
    render(
      <CompensationForm
        value={structure({ period: "fixed-price" })}
        onChange={vi.fn()}
      />
    )
    expect(
      screen.getByText(/not paid through payroll runs/)
    ).toBeInTheDocument()
  })

  it("hides basic and deductions for a job posting, which advertises a range", () => {
    render(
      <CompensationForm
        hideBasic
        hideDeductions
        value={structure()}
        onChange={vi.fn()}
      />
    )
    expect(screen.queryByText("Basic pay")).toBeNull()
    expect(screen.queryByText("Deductions")).toBeNull()
    // Allowances appear twice when shown — the field label and the totals row.
    expect(screen.getAllByText("Allowances").length).toBeGreaterThan(0)
    expect(
      screen.getByRole("button", { name: /Add allowance/ })
    ).toBeInTheDocument()
  })
})

describe("CompensationBreakdown", () => {
  it("reads like a payslip: earnings, deductions, total", () => {
    render(
      <CompensationBreakdown
        value={structure({
          allowances: [allowance("Food", "1500")],
          deductions: [allowance("Loan", "2000")],
        })}
        source="EC-0012"
      />
    )
    expect(screen.getByText("Basic pay")).toBeInTheDocument()
    expect(screen.getByText("+₱1,500.00")).toBeInTheDocument()
    expect(screen.getByText("Gross pay")).toBeInTheDocument()
    expect(screen.getByText("−₱2,000.00")).toBeInTheDocument()
    expect(screen.getByText("EC-0012")).toBeInTheDocument()
  })

  it("omits the deductions section entirely when there are none", () => {
    render(<CompensationBreakdown value={structure()} />)
    expect(screen.queryByText("Deductions")).toBeNull()
  })

  /** A zero line is noise on a payslip, and payroll drops it too. */
  it("drops zero and unnamed lines", () => {
    render(
      <CompensationBreakdown
        value={structure({
          allowances: [allowance("Food", "0"), allowance("", "900")],
        })}
      />
    )
    expect(screen.queryByText("Food")).toBeNull()
    expect(screen.queryByText("+₱900.00")).toBeNull()
  })

  it("carries the same statutory caveat as the form", () => {
    render(<CompensationBreakdown value={structure()} />)
    expect(screen.getByText(/are applied by payroll/)).toBeInTheDocument()
  })
})

/**
 * The + / − pair with its popover input group. Two buttons rather than one signed field: raising
 * and cutting pay are different decisions, and a stray minus should not be able to turn one into
 * the other.
 */
describe("inline adjust", () => {
  function openIncrease(label = "basic pay") {
    fireEvent.click(screen.getByTitle(`Increase ${label}`))
  }

  it("shows no adjust buttons without a handler — a plain statement of fact", () => {
    render(<CompensationBreakdown value={structure()} />)
    expect(screen.queryByTitle("Increase basic pay")).toBeNull()
  })

  it("offers an increase and a decrease on every line", () => {
    render(
      <CompensationBreakdown
        value={structure({ allowances: [allowance("Food", "1500")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByTitle("Increase basic pay")).toBeInTheDocument()
    expect(screen.getByTitle("Decrease basic pay")).toBeInTheDocument()
    expect(screen.getByTitle("Increase Food")).toBeInTheDocument()
    expect(screen.getByTitle("Decrease Food")).toBeInTheDocument()
  })

  it("previews the result before it is applied", () => {
    render(<CompensationBreakdown value={structure()} onChange={vi.fn()} />)
    openIncrease()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    // Percent is the default unit, so 10 means 10% of ₱50,000.
    expect(screen.getByText("₱55,000.00")).toBeInTheDocument()
    expect(screen.getByText(/\+₱5,000.00/)).toBeInTheDocument()
  })

  it("switches the unit between percent and an exact amount", () => {
    render(<CompensationBreakdown value={structure()} onChange={vi.fn()} />)
    openIncrease()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByTitle("Exact amount"))
    // Now 10 means ten pesos, not ten percent.
    expect(screen.getByText("₱50,010.00")).toBeInTheDocument()
  })

  it("applies the new basic through onChange", () => {
    const onChange = vi.fn()
    render(<CompensationBreakdown value={structure()} onChange={onChange} />)
    openIncrease()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ basicAmount: "55000" })
    )
  })

  it("applies to the right line even when earlier lines are hidden", () => {
    // The rendered list is shorter than the stored one when an unnamed row is dropped, so the
    // stored index has to survive the filter or the edit lands on the wrong allowance.
    const onChange = vi.fn()
    render(
      <CompensationBreakdown
        value={structure({
          allowances: [allowance("", "999"), allowance("Food", "1000")],
        })}
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByTitle("Increase Food"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "500" },
    })
    fireEvent.click(screen.getByTitle("Exact amount"))
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        allowances: [
          expect.objectContaining({ name: "", amount: "999" }),
          expect.objectContaining({ name: "Food", amount: "1500" }),
        ],
      })
    )
  })

  it("decreases when the red button opened the popover", () => {
    const onChange = vi.fn()
    render(<CompensationBreakdown value={structure()} onChange={onChange} />)
    fireEvent.click(screen.getByTitle("Decrease basic pay"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ basicAmount: "45000" })
    )
  })

  it("will not apply an empty or zero input", () => {
    render(<CompensationBreakdown value={structure()} onChange={vi.fn()} />)
    openIncrease()
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "0" },
    })
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled()
  })

  it("warns when a decrease would zero the line out", () => {
    render(<CompensationBreakdown value={structure()} onChange={vi.fn()} />)
    fireEvent.click(screen.getByTitle("Decrease basic pay"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "200" },
    })
    expect(screen.getByText(/takes the line to zero/)).toBeInTheDocument()
  })

  /**
   * The other meaning of the same control: where a one-off adjustment is being decided, the line
   * must not move — the nudge only sizes the adjustment against real pay.
   */
  it("reports the delta instead of editing when onAdjust is given", () => {
    const onAdjust = vi.fn()
    const onChange = vi.fn()
    render(
      <CompensationBreakdown
        value={structure()}
        onAdjust={onAdjust}
        onChange={onChange}
      />
    )
    openIncrease()
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "10" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onAdjust).toHaveBeenCalledWith({
      label: "basic pay",
      current: 50000,
      next: 55000,
      delta: 5000,
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it("reports a negative delta for a decrease", () => {
    const onAdjust = vi.fn()
    render(<CompensationBreakdown value={structure()} onAdjust={onAdjust} />)
    fireEvent.click(screen.getByTitle("Decrease basic pay"))
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "5000" },
    })
    fireEvent.click(screen.getByTitle("Exact amount"))
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onAdjust).toHaveBeenCalledWith(
      expect.objectContaining({ delta: -5000 })
    )
  })

  /** Zeroing a line would hide its row, stranding the edit — editable mode keeps zeros visible. */
  it("keeps a zeroed line visible while editing", () => {
    render(
      <CompensationBreakdown
        value={structure({ allowances: [allowance("Food", "0")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText("Food")).toBeInTheDocument()
  })
})

/**
 * Statutory deductions are derived by payroll from the monthly basis — not a per-employee
 * decision, and an edit here would be overwritten by the next run. They show, but with nothing
 * to click.
 */
describe("statutory lines", () => {
  const statutory = [
    "SSS Contribution",
    "PhilHealth Contribution",
    "Pag-IBIG Contribution",
    "Withholding Tax",
    "sss",
    "BIR",
  ]

  it.each(statutory)("offers no adjust control on %s", (name) => {
    render(
      <CompensationBreakdown
        value={structure({ deductions: [allowance(name, "3500")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.queryByTitle(`Increase ${name}`)).toBeNull()
    expect(screen.queryByTitle(`Decrease ${name}`)).toBeNull()
  })

  it("says why the row has no control", () => {
    render(
      <CompensationBreakdown
        value={structure({
          deductions: [allowance("SSS Contribution", "3500")],
        })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText("computed by payroll")).toBeInTheDocument()
  })

  it("still shows the amount — hiding it would break the arithmetic", () => {
    render(
      <CompensationBreakdown
        value={structure({
          deductions: [allowance("SSS Contribution", "3500")],
        })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByText("−₱3,500.00")).toBeInTheDocument()
  })

  /** An "SSS Loan" is a real, separate deduction — only the contribution is system-computed. */
  it("keeps the control on a loan that merely shares the name", () => {
    render(
      <CompensationBreakdown
        value={structure({ deductions: [allowance("SSS Loan", "1200")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByTitle("Increase SSS Loan")).toBeInTheDocument()
  })

  it("leaves company deductions alone", () => {
    render(
      <CompensationBreakdown
        value={structure({ deductions: [allowance("Cash Advance", "2000")] })}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByTitle("Increase Cash Advance")).toBeInTheDocument()
  })
})

/**
 * A pay line can only carry one staged adjustment at a time. A second part against the same line
 * produces two identically labelled rows on the payslip, which reads as a mistake even when it
 * isn't — and the amount belongs in the part that already exists.
 */
describe("lines already adjusted", () => {
  it("removes both controls from a line that is spoken for", () => {
    render(
      <CompensationBreakdown
        value={structure({ allowances: [allowance("Food", "1500")] })}
        onAdjust={vi.fn()}
        adjustedLabels={new Set(["basic pay"])}
      />
    )
    // Gone, not greyed — a control that is visible but refuses is noise.
    expect(screen.queryByTitle("Increase basic pay")).toBeNull()
    expect(screen.queryByTitle("Decrease basic pay")).toBeNull()
    // Only that line — the others stay open.
    expect(screen.getByTitle("Increase Food")).toBeInTheDocument()
  })

  /** The same way a statutory row explains why it has nothing to click. */
  it("marks the row so the absence is explained", () => {
    render(
      <CompensationBreakdown
        value={structure()}
        onAdjust={vi.fn()}
        adjustedLabels={new Set(["basic pay"])}
      />
    )
    expect(screen.getByText("adjusted below")).toBeInTheDocument()
  })

  it("marks a closed deduction too, without claiming payroll computed it", () => {
    render(
      <CompensationBreakdown
        value={structure({ deductions: [allowance("Cash Advance", "2000")] })}
        onAdjust={vi.fn()}
        adjustedLabels={new Set(["Cash Advance"])}
      />
    )
    expect(screen.getByText("adjusted below")).toBeInTheDocument()
    expect(screen.queryByText("computed by payroll")).toBeNull()
    expect(screen.queryByTitle("Increase Cash Advance")).toBeNull()
  })

  it("still shows the line's amount — hiding it would break the arithmetic", () => {
    render(
      <CompensationBreakdown
        value={structure()}
        onAdjust={vi.fn()}
        adjustedLabels={new Set(["basic pay"])}
      />
    )
    expect(screen.getAllByText("₱50,000.00").length).toBeGreaterThan(0)
  })

  it("leaves every line open when nothing is staged", () => {
    render(<CompensationBreakdown value={structure()} onAdjust={vi.fn()} />)
    expect(screen.getByTitle("Increase basic pay")).toBeInTheDocument()
    expect(screen.getByTitle("Decrease basic pay")).toBeInTheDocument()
    expect(screen.queryByText("adjusted below")).toBeNull()
  })
})
