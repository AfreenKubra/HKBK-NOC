import Link from "next/link";
import type { ReactNode } from "react";
import { Follow, Reveal } from "./motion";

/** A signed-in page: a large title with room around it, then the work. */
export function Page({
  title,
  lead,
  aside,
  back,
  children,
}: {
  title: ReactNode;
  lead?: ReactNode;
  aside?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="wrap pt-10 pb-20 sm:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-8">
        <Reveal className="max-w-3xl pb-1">
          {back && (
            <Link href={back.href} className="link mb-3 inline-flex min-h-11 items-center">
              {back.label}
            </Link>
          )}
          <h1>{title}</h1>
          {lead && <p className="mt-5 max-w-xl text-[1.0625rem] text-soft">{lead}</p>}
        </Reveal>
        {aside}
      </div>
      <Follow className="mt-12 space-y-14 sm:mt-16">{children}</Follow>
    </div>
  );
}
