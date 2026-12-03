import { describe, it, expect, beforeEach, vi } from "vitest"
import React from "react"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

/**
 * Regression cover for the face-verification gate. wos-hr enforces the per-channel role policy
 * (DTR:REQUIRE_FACE_IN_APP); the client used to gate on BIOMETRICS:ENROLL_FACE instead, so a user
 * required to verify punched with no descriptor and the server rejected it with
 * 400 "A face scan is required to complete this action."
 */
const { state } = vi.hoisted(() => ({
  state: {
    authorities: [] as string[],
    faceStatus: undefined as { faceRequired: boolean } | undefined,
  },
}))

vi.mock("@/store/auth-store", () => ({
  useAuthStore: (selector: (s: { authorities: string[] }) => unknown) =>
    selector({ authorities: state.authorities }),
}))

vi.mock("@/hooks/use-face-enrollment", () => ({
  useMyFaceEnrollment: () => ({ data: state.faceStatus }),
}))

// The clock's other data sources are irrelevant here — stub them flat.
vi.mock("@/hooks/use-employee", () => ({
  useAttendance: () => ({ data: undefined }),
  useClockIn: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useClockOut: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useBreakStart: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useBreakEnd: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock("@/hooks/use-time-format", () => ({
  useTimeFormat: () => ({ formatTime: () => "09:00 AM" }),
}))

import { useAttendanceClock } from "@/hooks/use-attendance-clock"

function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  return renderHook(() => useAttendanceClock(), { wrapper })
}

beforeEach(() => {
  state.authorities = []
  state.faceStatus = undefined
})

describe("requiresFaceVerification", () => {
  it("follows the server's live answer when it has loaded", async () => {
    state.faceStatus = { faceRequired: true }
    const { result } = setup()
    await waitFor(() =>
      expect(result.current.requiresFaceVerification).toBe(true)
    )
  })

  it("lets the server turn the camera OFF even when the authority is held", async () => {
    // The inverse of the original bug: holding the flag in a stale token must not force a scan
    // the server does not want.
    state.authorities = ["DTR:REQUIRE_FACE_IN_APP"]
    state.faceStatus = { faceRequired: false }
    const { result } = setup()
    await waitFor(() =>
      expect(result.current.requiresFaceVerification).toBe(false)
    )
  })

  it("falls back to DTR:REQUIRE_FACE_IN_APP until the status query resolves", async () => {
    state.authorities = ["DTR:REQUIRE_FACE_IN_APP"]
    state.faceStatus = undefined
    const { result } = setup()
    await waitFor(() =>
      expect(result.current.requiresFaceVerification).toBe(true)
    )
  })

  it("does not demand a face from the enroll capability alone", async () => {
    // BIOMETRICS:ENROLL_FACE only permits enrolling — it is not an enforcement flag, and keying
    // the gate off it showed a camera to users the server never checks.
    state.authorities = ["BIOMETRICS:ENROLL_FACE"]
    state.faceStatus = undefined
    const { result } = setup()
    await waitFor(() =>
      expect(result.current.requiresFaceVerification).toBe(false)
    )
  })

  it("requires nothing for a user with neither flag", async () => {
    const { result } = setup()
    await waitFor(() =>
      expect(result.current.requiresFaceVerification).toBe(false)
    )
  })
})
