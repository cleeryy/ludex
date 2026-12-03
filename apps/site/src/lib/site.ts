/**
 * Site-wide constants. Everything a visitor can click or read as a fact lives
 * here, so copy and links stay reviewable in one place.
 */

export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "/ludex").replace(/\/+$/, "");
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://cleeryy.github.io/ludex"
).replace(/\/+$/, "");
export const LUDEX_VERSION = process.env.NEXT_PUBLIC_LUDEX_VERSION ?? "0.5.3";

/** Shared by next-themes and the pre-paint script in `app/layout.tsx`. */
export const THEME_STORAGE_KEY = "ludex-theme";

export const GITHUB_REPO = "cleeryy/ludex";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
export const RELEASES_URL = `${GITHUB_URL}/releases`;
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`;
export const SECURITY_URL = `${GITHUB_URL}/blob/main/SECURITY.md`;
export const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;
export const CHANGELOG_URL = `${GITHUB_URL}/blob/main/CHANGELOG.md`;
export const DOCKER_IMAGE = `ghcr.io/${GITHUB_REPO}`;
export const DOCKER_IMAGE_VERSIONED = `${DOCKER_IMAGE}:v${LUDEX_VERSION}`;

/**
 * Release assets. Tauri names every bundle with the tag version, so those
 * cannot be linked through `/releases/latest/download/` without pinning a
 * version that goes stale between site builds. The download page links to
 * `/releases/latest` and prints the current names; only the installer scripts
 * have version-free names and are linked directly.
 */
export const INSTALLER_SCRIPTS = {
  linux: {
    label: "Linux · Steam Deck",
    url: `${RELEASES_URL}/latest/download/install.sh`,
    command: `curl -fsSL ${RELEASES_URL}/latest/download/install.sh | sh`,
  },
  windows: {
    label: "Windows · PowerShell",
    url: `${RELEASES_URL}/latest/download/install.ps1`,
    command: `irm ${RELEASES_URL}/latest/download/install.ps1 | iex`,
  },
} as const;

export const RELEASE_ASSETS = {
  windows: `Ludex_${LUDEX_VERSION}_x64-setup.exe`,
  appimage: `Ludex_${LUDEX_VERSION}_amd64.AppImage`,
  deb: `Ludex_${LUDEX_VERSION}_amd64.deb`,
  rpm: `Ludex-${LUDEX_VERSION}-1.x86_64.rpm`,
  macos: `Ludex_${LUDEX_VERSION}_universal.dmg`,
  server: `ludex-server-v${LUDEX_VERSION}-x86_64-unknown-linux-gnu.tar.gz`,
} as const;

export function withBase(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${BASE_PATH}${normalized}`;
}

export const NAV_LINKS = [
  { label: "Install", href: "/#install" },
  { label: "Surfaces", href: "/#surfaces" },
  { label: "Why Ludex", href: "/#why" },
  { label: "Docs", href: "/docs/" },
] as const;

export const FOOTER_GROUPS = [
  {
    title: "Product",
    links: [
      { label: "Install", href: "/#install" },
      { label: "Surfaces", href: "/#surfaces" },
      { label: "What's inside", href: "/#features" },
      { label: "Download", href: "/#download" },
    ],
  },
  {
    title: "Documentation",
    links: [
      { label: "Getting started", href: "/docs/getting-started/install/" },
      { label: "Deployment", href: "/docs/deployment/docker-and-proxy/" },
      { label: "Security model", href: "/docs/security/overview/" },
      { label: "All docs", href: "/docs/" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "GitHub", href: GITHUB_URL, external: true },
      { label: "Releases", href: RELEASES_URL, external: true },
      { label: "Changelog", href: CHANGELOG_URL, external: true },
      { label: "Security policy", href: SECURITY_URL, external: true },
      { label: "License", href: LICENSE_URL, external: true },
    ],
  },
] as const;

/**
 * The quick start is one copyable script. Rendered line by line in the
 * terminal, copied as a whole by the button.
 */
export const INSTALL_SCRIPT = `git clone ${GITHUB_URL}
cd ludex
mkdir -p games media data
sudo chown -R 1000:1000 games media data
LUDEX_IMAGE=${DOCKER_IMAGE_VERSIONED} \\
  docker compose up -d`;
