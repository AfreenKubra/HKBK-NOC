import { ViewTransition, type ReactNode } from "react";

/** A signed-in page: a blue band with the title, then the work on white. */
export function Page({ title, lead, aside, children }: { title: ReactNode; lead?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div>
        <div className="on-colour bg-pad text-white">
          <div className="wrap flex flex-wrap items-end justify-between gap-x-12 gap-y-6 pt-6 pb-9 sm:pt-10 sm:pb-12">
            <div className="max-w-2xl">
              <h1>{title}</h1>
              {lead && <p className="mt-3 text-pad-pale">{lead}</p>}
            </div>
            {aside}
          </div>
        </div>
        <div className="wrap space-y-10 py-8 sm:py-10">{children}</div>
      </div>
    </ViewTransition>
  );
}
