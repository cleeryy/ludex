import { USING_MOCKS } from "@/lib/flags";
import { isNative, native } from "@/lib/native";
import { mockRecomp } from "@/lib/mock-recomp";
import { recompDumpExtensions } from "@/lib/recomp-setup";
import { t } from "@/lib/i18n";
import type {
  InstalledGame,
  RecompBuildResult,
  RecompCheckResult,
  RecompOutputEvent,
  RecompStartEvent,
  RecompToolStatus,
} from "@/lib/types";

/**
 * One surface for the native-port setup flow (#393). Tauri talks to the
 * `recomp_*` commands; with mocks on, the same calls drive the scripted demo
 * adapter so every state is reviewable in a browser.
 */
export const recompSetupAvailable = (): boolean => isNative() || USING_MOCKS;

export const recompBridge = {
  toolStatus(entryId: string): Promise<RecompToolStatus> {
    return USING_MOCKS ? mockRecomp.toolStatus(entryId) : native.recompToolStatus(entryId);
  },

  /** Persist the builder binary or folder, then let the caller re-probe. */
  saveToolPath(entryId: string, path: string): Promise<unknown> {
    return USING_MOCKS ? mockRecomp.saveToolPath(entryId, path) : native.saveRecompToolPath(entryId, path);
  },

  pickDump(platform: string): Promise<string | null> {
    return USING_MOCKS
      ? mockRecomp.pickDump(platform)
      : native.pickRecompDump(recompDumpExtensions(platform));
  },

  pickBuilder(): Promise<string | null> {
    return USING_MOCKS ? mockRecomp.pickBuilder() : native.pickRecompBuilder();
  },

  pickBuilderFolder(): Promise<string | null> {
    return USING_MOCKS
      ? mockRecomp.pickBuilderFolder()
      : native.pickFolder(t("Choose the builder folder"));
  },

  pickExecutable(outDir: string): Promise<string | null> {
    return USING_MOCKS ? mockRecomp.pickExecutable(outDir) : native.pickRecompExecutable(outDir);
  },

  check(entryId: string, dumpPath: string): Promise<RecompCheckResult> {
    return USING_MOCKS ? mockRecomp.check(entryId, dumpPath) : native.recompCheck(entryId, dumpPath);
  },

  build(entryId: string, dumpPath: string, outDir: string): Promise<RecompBuildResult> {
    return USING_MOCKS
      ? mockRecomp.build(entryId, dumpPath, outDir)
      : native.recompBuild(entryId, dumpPath, outDir);
  },

  cancel(entryId: string): Promise<boolean> {
    return USING_MOCKS ? Promise.resolve(mockRecomp.cancel(entryId)) : native.recompCancel(entryId);
  },

  register(gameId: number, outDir: string, executable: string): Promise<InstalledGame> {
    return USING_MOCKS
      ? mockRecomp.register(gameId, outDir, executable)
      : native.recompRegister(gameId, outDir, executable);
  },

  onStart(handler: (event: RecompStartEvent) => void): Promise<() => void> {
    return USING_MOCKS ? mockRecomp.onStart(handler) : native.onRecompStart(handler);
  },

  onOutput(handler: (event: RecompOutputEvent) => void): Promise<() => void> {
    return USING_MOCKS ? mockRecomp.onOutput(handler) : native.onRecompOutput(handler);
  },
};
