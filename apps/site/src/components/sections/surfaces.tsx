import { Plate } from "@/components/plate";
import { SectionLabel } from "@/components/section-label";
import { SHOTS } from "@/lib/media";

const SURFACES = [
  {
    index: "01",
    tag: "Browser + phone",
    title: "Any screen with a browser.",
    body: "The server serves the app; there is nothing to deploy. Browse, search and queue an install to a PC that is online. Install it as a PWA and the 390 px layout is a designed client, not a shrunken desktop.",
    meta: "PWA · remote installs · share links",
  },
  {
    index: "02",
    tag: "Desktop",
    title: "The machine that owns the files.",
    body: "The Tauri 2 app downloads and verifies archives, finds the executable, launches through Proton or Wine, and reports playtime back to the server. After a session it syncs saves. No server at home? Local library mode runs the same server on 127.0.0.1.",
    meta: "Windows · Linux · macOS",
  },
  {
    index: "03",
    tag: "TV",
    title: "A console built for a gamepad.",
    body: "The 10-foot shell has one focus ring, Stage and Wall compositions, and gamepad, keyboard or remote mapping. Publish it through Sunshine and the TV is another client on the same library. Opt-in per device.",
    meta: "Console 2.0 · opt-in",
  },
];

export function Surfaces() {
  return (
    <section id="surfaces" aria-labelledby="surfaces-title" className="scroll-mt-16">
      <div className="shell py-16 sm:py-20 lg:py-28">
        <SectionLabel
          index="02"
          label="Surfaces"
          meta="One UI · three shells"
        />
        <div className="mt-8 grid gap-5 lg:mt-12 lg:grid-cols-12 lg:items-end">
          <h2 id="surfaces-title" className="section-title text-ink lg:col-span-7">
            One library.
            <br />
            Three screens.
          </h2>
          <p className="max-w-[46ch] text-[15.5px] leading-[1.6] text-ink-muted lg:col-span-5 lg:pb-1">
            The screen decides the shell; the library stays on the server. Every
            view below is the same React app, captured from the demo library.
          </p>
        </div>

        <div className="mt-12 space-y-14 sm:mt-16 lg:space-y-20">
          {SURFACES.map((surface, index) => (
            <article
              key={surface.index}
              className="grid gap-6 border-t border-rule-strong pt-5 lg:grid-cols-12 lg:gap-10"
            >
              <div className="lg:col-span-4">
                <p className="label-mono text-ink">
                  <span className="text-signal-deep">{surface.index}</span>
                  <span className="mx-2 text-ink-faint" aria-hidden="true">
                    /
                  </span>
                  {surface.tag}
                </p>
                <h3 className="display-tight mt-3 max-w-[14ch] text-[1.75rem] text-ink sm:text-[2rem]">
                  {surface.title}
                </h3>
                <p className="mt-3 max-w-[46ch] text-[14.5px] leading-[1.6] text-ink-muted">
                  {surface.body}
                </p>
                <p className="label-mono mt-5 text-ink-faint">{surface.meta}</p>
              </div>

              <div className="min-w-0 lg:col-span-8">
                {index === 0 ? (
                  <>
                    <div className="hidden items-end gap-3 sm:flex">
                      <div className="min-w-0 flex-1">
                        <Plate
                          shot={SHOTS.homeDark}
                          index="PLATE 02"
                          context="BROWSER / DESKTOP"
                          className="w-full"
                        />
                      </div>
                      <div className="w-[118px] shrink-0 sm:w-[142px]">
                        <Plate
                          shot={SHOTS.libraryPhone}
                          index="03"
                          context="PHONE"
                          compact
                        />
                      </div>
                    </div>
                    <div className="sm:hidden">
                      <Plate
                        shot={SHOTS.libraryPhone}
                        index="PLATE 03"
                        context="LIBRARY / MOBILE"
                        aspect="2 / 3"
                      />
                    </div>
                  </>
                ) : null}

                {index === 1 ? (
                  <Plate
                    shot={SHOTS.downloads}
                    index="PLATE 04"
                    context="DESKTOP / INSTALL QUEUE"
                  />
                ) : null}

                {index === 2 ? (
                  <Plate shot={SHOTS.consoleStage} index="PLATE 05" context="TV / STAGE / 1080P" />
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
