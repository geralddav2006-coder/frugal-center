/** Shown on every page while browsing the made-up demo town. */
export function DemoTownBanner({ town }: { town: string }) {
  return (
    <div className="bg-ink px-4 py-2 text-center text-[13px] text-white sm:text-sm">
      <span className="font-bold text-lime">Demo town.</span>{" "}
      <span className="text-white/80">{town} is made up for demonstrations. Its businesses and deals aren&apos;t real.</span>{" "}
      <a href="/demo?exit=1" className="font-semibold underline underline-offset-2">Leave demo</a>
    </div>
  );
}
