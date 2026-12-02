/**
 * Site-wide constants. Everything a visitor can click or read as a fact lives
 * here, so copy and links stay reviewable in one place.
 */

export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "/ludex").replace(/\/+$/, "");
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://cleeryy.github.io/ludex"
).replace(/\/+$/, "");
export const LUDEX_VERSION = process.env.NEXT_PUBLIC_LUDEX_VERSION ?? "0.5.3";

export const GITHUB_REPO = "cleeryy/ludex";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
export const RELEASES_URL = `${GITHUB_URL}/releases`;
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`;
export const SECURITY_URL = `${GITHUB_URL}/blob/main/SECURITY.md`;
export const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;
export const CHANGELOG_URL = `${GITHUB_URL}/blob/main/CHANGELOG.md`;
export const DOCKER_IMAGE = `ghcr.io/${GITHUB_REPO}`;
export const DOCKER_IMAGE_VERSIONED = `${DOCKER_IMAGE}:v${LUDEX_VERSION}`;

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
