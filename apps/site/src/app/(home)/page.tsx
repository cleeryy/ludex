import { Differences } from "@/components/sections/differences";
import { Downloads } from "@/components/sections/downloads";
import { Features } from "@/components/sections/features";
import { Hero } from "@/components/sections/hero";
import { Install } from "@/components/sections/install";
import { Surfaces } from "@/components/sections/surfaces";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Install />
      <Surfaces />
      <Differences />
      <Features />
      <Downloads />
    </>
  );
}
