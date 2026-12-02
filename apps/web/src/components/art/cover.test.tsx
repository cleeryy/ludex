// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArtPlate,
  GameBackdrop,
  GameCover,
  isLandscapeArt,
  portraitSource,
  resolveArtCandidates,
} from "./cover";

/* --------------------------------------------------------------------------
   Poster slots only take portrait art (#owner report, 2026-12).

   A 2:3 slot that renders a Steam `header.jpg` is showing the game's banner
   with both sides cut away: it reads as a broken asset, not as a poster. The
   component resolves Steam app images to the portrait capsule and measures any
   other bitmap on load, falling through to the generated plate when the source
   is landscape. Landscape slots (Stage, plate, wide cards) are unchanged.
   -------------------------------------------------------------------------- */

afterEach(cleanup);

/** jsdom never decodes an image: the natural size is the test's to supply. */
function loadWith(image: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(image, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(image, "naturalHeight", { configurable: true, value: height });
  fireEvent.load(image);
}

describe("resolveArtCandidates", () => {
  it("deduplicates real artwork URLs and skips empty or demo placeholders", () => {
    expect(
      resolveArtCandidates(null, ["demo://art/1", "/api/media/shot.jpg", "/api/media/shot.jpg", "/api/media/cover.jpg"]),
    ).toEqual(["/api/media/shot.jpg", "/api/media/cover.jpg"]);
  });

  it("keeps primary artwork first", () => {
    expect(resolveArtCandidates("/api/media/bg.jpg", ["/api/media/shot.jpg", "/api/media/cover.jpg"])).toEqual([
      "/api/media/bg.jpg",
      "/api/media/shot.jpg",
      "/api/media/cover.jpg",
    ]);
  });
});

describe("portrait source resolution", () => {
  it("swaps a Steam landscape asset for the portrait capsule", () => {
    const header = "https://cdn.akamai.steamstatic.com/steam/apps/2651280/header.jpg?t=1700000000";
    expect(portraitSource(header)).toBe(
      "https://cdn.akamai.steamstatic.com/steam/apps/2651280/library_600x900.jpg?t=1700000000",
    );
    expect(
      portraitSource("https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/library_hero.jpg"),
    ).toBe("https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/library_600x900.jpg");
    expect(
      portraitSource(
        "https://shared.steamstatic.com/store_item_assets/steam/apps/1091500/capsule_616x353.jpg",
      ),
    ).toContain("/steam/apps/1091500/library_600x900.jpg");
  });

  it("keeps a portrait capsule and leaves a non-Steam URL alone", () => {
    const capsule = "https://cdn.akamai.steamstatic.com/steam/apps/2651280/library_600x900.jpg";
    expect(portraitSource(capsule)).toBe(capsule);
    expect(portraitSource("https://img.igdb.com/covers/1234.png")).toBe("https://img.igdb.com/covers/1234.png");
  });

  it("flags landscape bitmaps and nothing else", () => {
    expect(isLandscapeArt(1920, 620)).toBe(true);
    expect(isLandscapeArt(616, 353)).toBe(true);
    expect(isLandscapeArt(600, 900)).toBe(false);
    expect(isLandscapeArt(900, 900)).toBe(false);
    expect(isLandscapeArt(0, 900)).toBe(false);
  });
});

describe("GameCover", () => {
  it("renders a portrait bitmap full-bleed with object-cover and no letterboxing", () => {
    const { container } = render(<GameCover title="Hades" coverUrl="/api/media/hades-portrait.jpg" />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).toBeTruthy();
    loadWith(img, 600, 900);
    expect(container.querySelectorAll("img").length).toBe(1);
    expect(container.querySelector('img[data-cover-fit="cover"]')).toBeTruthy();
    expect(container.querySelector('img[data-cover-fit="contain"]')).toBeNull();
  });

  it("rejects a landscape bitmap at load and draws the generated plate instead", () => {
    const { container } = render(<GameCover title="Hades" coverUrl="/api/media/hades-banner.jpg" />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).toBeTruthy();
    loadWith(img, 1920, 620);
    // No silhouette of the banner: the plate is what remains.
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.cover-motif")).toBeTruthy();
  });

  it("supports the wide 16:9 variant, where a landscape bitmap is correct", () => {
    const { container } = render(
      <GameCover
        title="Hades"
        variant="wide"
        coverUrl="/api/media/missing-hero.jpg"
        fallbackUrl="/api/media/hades-cover.jpg"
      />,
    );
    expect(container.querySelector(".cover.cover-wide")).toBeTruthy();
    const first = container.querySelector("img") as HTMLImageElement;
    expect(first?.getAttribute("src")).toBe("/api/media/missing-hero.jpg");
    loadWith(first, 1920, 620);
    expect(container.querySelector("img")).toBe(first);
    fireEvent.error(first);
    const second = container.querySelector("img") as HTMLImageElement;
    expect(second?.getAttribute("src")).toBe("/api/media/hades-cover.jpg");
  });

  it("falls back to the procedural motif when the cover image fails to load", () => {
    const { container } = render(<GameCover title="Broken" coverUrl="/api/media/missing.jpg" />);
    const img = container.querySelector("img") as HTMLImageElement;
    fireEvent.error(img);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.cover-motif")).toBeTruthy();
  });
});

describe("ArtPlate and GameBackdrop", () => {
  it("uses fallback artwork when backgroundUrl is missing and steps through broken URLs", () => {
    const { container } = render(
      <ArtPlate title="Hades" artUrl={null} fallbackUrls={["/api/media/shot.jpg", "/api/media/cover.jpg"]} />,
    );
    const first = container.querySelector("img") as HTMLImageElement;
    expect(first?.getAttribute("src")).toBe("/api/media/shot.jpg");

    fireEvent.error(first);
    const second = container.querySelector("img") as HTMLImageElement;
    expect(second?.getAttribute("src")).toBe("/api/media/cover.jpg");

    fireEvent.error(second);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("falls back on GameBackdrop when the primary background fails", () => {
    const { container } = render(
      <GameBackdrop title="Hades" backgroundUrl="/api/media/missing-bg.jpg" fallbackUrls={["/api/media/cover.jpg"]} />,
    );
    const first = container.querySelector("img") as HTMLImageElement;
    expect(first?.getAttribute("src")).toBe("/api/media/missing-bg.jpg");

    fireEvent.error(first);
    const fallback = container.querySelector("img") as HTMLImageElement;
    expect(fallback?.getAttribute("src")).toBe("/api/media/cover.jpg");
  });
});
