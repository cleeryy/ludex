import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useMotionPreference } from "@/lib/use-motion-preference";
import { EASE_OUT } from "@/components/big-picture/motion";

/* --------------------------------------------------------------------------
   One page change inside the desktop shell (M1.2).

   The brief asks for a 160 ms enter; the house scale has 120 (--dur-1) and
   180 (--dur-2), so the enter uses --dur-2 and the exit --dur-1. A shell page
   is mounted after the old one leaves (`mode="wait"` in the shell), which keeps
   the scroll restore and the in-flight queries of the outgoing screen intact
   until it has faded.

   `calm` keeps the fade and drops the 6 px travel; `off` renders the page
   directly (no wrapper, no transition). The Console never mounts this
   component: it has its own motion table.
   -------------------------------------------------------------------------- */

/** --dur-2, the enter budget. */
export const PAGE_ENTER_S = 0.18;
/** --dur-1, the exit budget and the calm fade. */
export const PAGE_EXIT_S = 0.12;

export function PageTransition({ children }: { children: ReactNode }) {
  const motionPref = useMotionPreference();
  if (motionPref.none) return <>{children}</>;

  return (
    <motion.div
      data-page-transition="true"
      initial={motionPref.reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: {
          duration: motionPref.reduce ? PAGE_EXIT_S : PAGE_ENTER_S,
          ease: [...EASE_OUT],
        },
      }}
      exit={{
        opacity: 0,
        transition: { duration: PAGE_EXIT_S, ease: [...EASE_OUT] },
      }}
    >
      {children}
    </motion.div>
  );
}
