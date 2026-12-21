import {
  Cast,
  CircleHelp,
  CloudUpload,
  Download,
  Gamepad2,
  HardDrive,
  Cpu,
  Languages,
  Lock,
  MonitorPlay,
  Palette,
  Plug,
  RefreshCw,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { SettingsIconName } from "@/lib/settings-sections";

/** Same contract as the navigation icons: names in the registry, JSX here. */
const ICONS: Record<SettingsIconName, LucideIcon> = {
  account: UserRound,
  "app-lock": Lock,
  appearance: Palette,
  language: Languages,
  storage: HardDrive,
  downloads: Download,
  saves: CloudUpload,
  streaming: Cast,
  console: MonitorPlay,
  compatibility: Wrench,
  host: Cpu,
  integrations: Plug,
  profiles: Gamepad2,
  updates: RefreshCw,
  help: CircleHelp,
};

export function SettingsIcon({
  name,
  className = "size-4",
}: {
  name: SettingsIconName;
  className?: string;
}) {
  const Icon = ICONS[name];
  return <Icon className={className} aria-hidden="true" />;
}
