/**
 * Console system menu (M2.5): the only global navigation.
 *
 * A non-modal side panel opened by Menu/Guide (keyboard M): the running game
 * first, then the fixed destinations. B restores the focus the menu covered.
 */
export { CommandMenu as SystemMenu } from "@/components/big-picture/overlays";
export { systemMenuItems } from "@/components/big-picture/system-menu";
export type { SystemMenuItem, CommandId } from "@/components/big-picture/system-menu";
