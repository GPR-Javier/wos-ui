"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  payrollPayPackage,
  salaryAdjustmentApi,
  type AdjustmentStatus,
  type AdjustmentType,
  type CreateAdjustmentPayload,
  type UpdateAdjustmentPayload,
} from "@/lib/salary-adjustment-api"

/**
 * Shared with `use-salary-dispute`, which invalidates this key on approval — approving a dispute
 * creates an adjustment, so the list has to know.
 */
const KEY = ["salary-adjustments"] as const

export function useSalaryAdjustments(
  params: {
    status?: AdjustmentStatus
    type?: AdjustmentType
    userId?: number
    page?: number
    size?: number
  } = {}
) {
  return useQuery({
    queryKey: [...KEY, "list", params],
    queryFn: () => salaryAdjustmentApi.list(params),
  })
}

/** Stat-card figures, aggregated server-side so paging the table can't skew them. */
export function useAdjustmentSummary() {
  return useQuery({
    queryKey: [...KEY, "summary"],
    queryFn: () => salaryAdjustmentApi.summary(),
  })
}

export function useCreateSalaryAdjustment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateAdjustmentPayload) =>
      salaryAdjustmentApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateSalaryAdjustment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: UpdateAdjustmentPayload }) =>
      salaryAdjustmentApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useVoidSalaryAdjustment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => salaryAdjustmentApi.void(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/**
 * The employee's current pay as payroll resolves it. Keyed separately from the adjustments list
 * because it changes for a different reason — a contract or salary-grade edit, not an adjustment.
 */
export function usePayPackage(userId: number | null) {
  return useQuery({
    queryKey: ["pay-package", userId],
    queryFn: () => payrollPayPackage(userId as number),
    enabled: !!userId,
  })
}

/**
 * Agrees to an adjustment. Only after this will a payroll run carry it.
 *
 * <p>Invalidates the pay package too: an approved adjustment is money the employee is now owed,
 * and any screen showing their current pay beside it should refetch rather than go stale.
 */
export function useApproveSalaryAdjustment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string | null }) =>
      salaryAdjustmentApi.approve(id, note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ["pay-package"] })
    },
  })
}

/** Turns one down. The note is required — it is what tells the author what to change. */
export function useRejectSalaryAdjustment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) =>
      salaryAdjustmentApi.reject(id, note),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
