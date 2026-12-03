import type { Metadata } from "next"
import { SalaryAdjustmentManagementSection } from "@/components/dashboard/admin/salary-adjustment-management"

export const metadata: Metadata = { title: "Salary Adjustments" }

export default function SalaryAdjustmentsPage() {
  return (
    <div className="animate-in p-6 duration-300 fade-in">
      <SalaryAdjustmentManagementSection />
    </div>
  )
}
