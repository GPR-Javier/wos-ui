"use client"

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  salaryDisputeApi,
  type ApproveDisputePayload,
  type DisputeStatus,
  type CreateDisputePayload,
  type UpdateDisputePayload,
} from "@/lib/salary-dispute-api"

const KEY = ["salary-disputes"] as const

export function useMySalaryDisputes(
  params: { status?: DisputeStatus; page?: number; size?: number } = {}
) {
  return useQuery({
    queryKey: [...KEY, "me", params],
    queryFn: () => salaryDisputeApi.listMine(params),
  })
}

/**
 * Totals for the stat cards, aggregated server-side. Separate from the table query so paging or
 * filtering the table never changes the figures.
 */
export function useMyDisputeSummary() {
  return useQuery({
    queryKey: [...KEY, "me", "summary"],
    queryFn: () => salaryDisputeApi.mySummary(),
  })
}

export function useDisputeSummary() {
  return useQuery({
    queryKey: [...KEY, "summary"],
    queryFn: () => salaryDisputeApi.summary(),
  })
}

export function useAllSalaryDisputes(
  params: {
    status?: DisputeStatus
    search?: string
    page?: number
    size?: number
  } = {}
) {
  return useQuery({
    queryKey: [...KEY, "all", params],
    queryFn: () => salaryDisputeApi.listAll(params),
  })
}

export function useCreateSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateDisputePayload) =>
      salaryDisputeApi.createMine(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: UpdateDisputePayload }) =>
      salaryDisputeApi.updateMine(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useSubmitSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => salaryDisputeApi.submitMine(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useResubmitSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, message }: { id: number; message?: string | null }) =>
      salaryDisputeApi.resubmitMine(id, message),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useCancelSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => salaryDisputeApi.cancelMine(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUploadDisputeAttachments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, files }: { id: number; files: File[] }) =>
      salaryDisputeApi.uploadAttachments(id, files),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useDeleteDisputeAttachment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, attachmentId }: { id: number; attachmentId: number }) =>
      salaryDisputeApi.deleteAttachment(id, attachmentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useMarkDisputeUnderReview() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      resolutionNotes,
    }: {
      id: number
      resolutionNotes?: string | null
    }) => salaryDisputeApi.markUnderReview(id, resolutionNotes),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useRequestDisputeDocuments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      resolutionNotes,
    }: {
      id: number
      resolutionNotes: string
    }) => salaryDisputeApi.requestDocuments(id, resolutionNotes),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/**
 * Approving also creates the pay adjustment, so this invalidates the adjustments list too — the
 * Salary Adjustments screen gains a row the moment a dispute is approved.
 */
export function useApproveSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number } & ApproveDisputePayload) =>
      salaryDisputeApi.approve(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ["salary-adjustments"] })
    },
  })
}

export function useRejectSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      resolutionNotes,
    }: {
      id: number
      resolutionNotes?: string | null
    }) => salaryDisputeApi.reject(id, resolutionNotes),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useCloseSalaryDispute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      resolutionNotes,
    }: {
      id: number
      resolutionNotes?: string | null
    }) => salaryDisputeApi.close(id, resolutionNotes),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
