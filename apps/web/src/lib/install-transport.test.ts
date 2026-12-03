import { describe, expect, it } from "vitest";
import {
  canStream,
  normalizeArchiveFormat,
  resolveDownloadTransport,
  streamAvailability,
  transportForChoice,
  transportOverride,
} from "./install-transport";

describe("normalizeArchiveFormat", () => {
  it("lower-cases and strips the leading dot", () => {
    expect(normalizeArchiveFormat(".ZIP")).toBe("zip");
    expect(normalizeArchiveFormat(" 7z ")).toBe("7z");
  });

  it("returns null for missing or blank metadata", () => {
    expect(normalizeArchiveFormat(undefined)).toBeNull();
    expect(normalizeArchiveFormat(null)).toBeNull();
    expect(normalizeArchiveFormat("   ")).toBeNull();
  });
});

const zip = { archiveFormat: "zip" };
const sevenZip = { archiveFormat: "7z" };
const rar = { archiveFormat: "rar" };
const noMetadata = { archiveFormat: null, streamSupported: undefined };

describe("resolveDownloadTransport", () => {
  it("is automatic by default and unresolved until the server answers", () => {
    expect(resolveDownloadTransport(zip)).toBe("automatic");
    expect(resolveDownloadTransport(sevenZip, "automatic", true)).toBe("automatic");
  });

  it("uses the files when the extracted cache is ready, for every container", () => {
    expect(resolveDownloadTransport(zip, "automatic", true, true)).toBe("files");
    expect(resolveDownloadTransport(sevenZip, "automatic", true, true)).toBe("files");
    expect(resolveDownloadTransport(rar, "automatic", false, true)).toBe("files");
  });

  it("falls back to the stream for a ZIP when the manifest is unavailable", () => {
    expect(resolveDownloadTransport(zip, "automatic", true, false)).toBe("stream");
    expect(resolveDownloadTransport({ archiveFormat: ".ZIP" }, "automatic", true, false)).toBe(
      "stream",
    );
    expect(
      resolveDownloadTransport({ streamSupported: true, archiveFormat: "zip" }, "automatic", true, false),
    ).toBe("stream");
  });

  it("falls back to the archive for 7z, RAR and portable installers", () => {
    expect(resolveDownloadTransport(sevenZip, "automatic", true, false)).toBe("archive");
    expect(resolveDownloadTransport(rar, "automatic", true, false)).toBe("archive");
    expect(
      resolveDownloadTransport({ archiveFormat: "exe" }, "automatic", true, false),
    ).toBe("archive");
  });

  it("trusts an explicit streamSupported false even for a ZIP", () => {
    expect(
      resolveDownloadTransport({ streamSupported: false, archiveFormat: "zip" }, "automatic", true, false),
    ).toBe("archive");
    expect(canStream({ streamSupported: false, archiveFormat: "zip" })).toBe(false);
  });

  it("never streams when the stream installs switch is off", () => {
    expect(resolveDownloadTransport(zip, "automatic", false, false)).toBe("archive");
    expect(resolveDownloadTransport(zip, "stream", false, false)).toBe("archive");
    expect(resolveDownloadTransport(zip, "automatic", false, true)).toBe("files");
    expect(resolveDownloadTransport(noMetadata, "automatic", false, false)).toBe("unknown");
  });

  it("always archives under the classic policy", () => {
    expect(resolveDownloadTransport(zip, "classic", true, true)).toBe("archive");
    expect(resolveDownloadTransport(sevenZip, "classic", true, false)).toBe("archive");
  });

  it("streams under the stream policy only when the server can", () => {
    expect(resolveDownloadTransport(zip, "stream", true, true)).toBe("stream");
    expect(resolveDownloadTransport(sevenZip, "stream", true, true)).toBe("archive");
    expect(resolveDownloadTransport(rar, "stream", true, false)).toBe("archive");
  });

  it("is unknown without any format metadata", () => {
    expect(resolveDownloadTransport(noMetadata, "automatic", true, false)).toBe("unknown");
    expect(resolveDownloadTransport(noMetadata, "stream", true, false)).toBe("unknown");
  });
});

describe("streamAvailability", () => {
  it("allows a ZIP and trusts an explicit server yes", () => {
    expect(streamAvailability(zip)).toEqual({ available: true, reason: null, format: "zip" });
    expect(streamAvailability({ streamSupported: true, archiveFormat: "7z" })).toEqual({
      available: true,
      reason: null,
      format: "7z",
    });
  });

  it("reports the settings switch for a ZIP, the server veto, and the container", () => {
    expect(streamAvailability(zip, false)).toEqual({
      available: false,
      reason: "disabled-in-settings",
      format: "zip",
    });
    expect(streamAvailability({ streamSupported: false, archiveFormat: "zip" })).toEqual({
      available: false,
      reason: "server-unsupported",
      format: "zip",
    });
    expect(streamAvailability(sevenZip)).toEqual({
      available: false,
      reason: "not-zip",
      format: "7z",
    });
    expect(streamAvailability(noMetadata)).toEqual({
      available: false,
      reason: "unknown-format",
      format: null,
    });
  });

  it("keeps a blocker the user cannot fix ahead of the settings switch", () => {
    expect(streamAvailability(sevenZip, false).reason).toBe("not-zip");
    expect(streamAvailability({ streamSupported: false, archiveFormat: "zip" }, false).reason).toBe(
      "server-unsupported",
    );
    expect(streamAvailability({ streamSupported: true, archiveFormat: "7z" }, false).reason).toBe(
      "disabled-in-settings",
    );
  });
});

describe("transportOverride", () => {
  it("maps each choice to the per-install flag", () => {
    expect(transportOverride("automatic")).toBeUndefined();
    expect(transportOverride("stream")).toBe(true);
    expect(transportOverride("archive")).toBe(false);
  });
});

describe("transportForChoice", () => {
  it("follows the download settings for automatic", () => {
    expect(transportForChoice("automatic", zip)).toBe("automatic");
    expect(transportForChoice("automatic", zip, "classic")).toBe("archive");
    expect(transportForChoice("automatic", zip, "stream")).toBe("stream");
    expect(transportForChoice("automatic", sevenZip, "stream")).toBe("archive");
  });

  it("pins the explicit choices", () => {
    expect(transportForChoice("stream", zip)).toBe("stream");
    expect(transportForChoice("archive", zip)).toBe("archive");
  });

  it("never promises a stream the server cannot serve", () => {
    expect(transportForChoice("stream", sevenZip)).toBe("archive");
    expect(transportForChoice("stream", zip, "automatic", false)).toBe("archive");
    expect(transportForChoice("stream", { streamSupported: false, archiveFormat: "zip" })).toBe("archive");
  });
});
