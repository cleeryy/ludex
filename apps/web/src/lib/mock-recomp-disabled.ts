import type { mockRecomp as RealMockRecomp } from "@/lib/mock-recomp";

/**
 * Production stand-in for the browser recomp flow (#393). `vite.config.ts`
 * aliases `@/lib/mock-recomp` here when the build is not a mock/demo build;
 * every call site sits behind `USING_MOCKS` or `isNative()`, so none of these
 * methods is reachable. The proxy only keeps the module shape type-safe.
 */
type MockRecomp = typeof RealMockRecomp;

const unavailable = () =>
  Promise.reject(new Error("The mock recomp flow is not part of a production build."));

export const mockRecomp = new Proxy({} as MockRecomp, {
  get: () => unavailable,
});
