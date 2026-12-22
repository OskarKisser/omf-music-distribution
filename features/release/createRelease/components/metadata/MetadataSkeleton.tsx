export function MetadataSkeleton() {
  return (
    <div
      className="pointer-events-none flex flex-col gap-4"
      aria-busy
      aria-label="Загрузка данных релиза"
    >
      <div className="h-3 w-40 skeleton-shimmer-bg rounded-md" />
      <div className="space-y-2">
        <div className="h-2.5 w-16 skeleton-shimmer-bg rounded" />
        <div className="h-12 w-full skeleton-shimmer-bg rounded-[14px]" />
      </div>
      <div className="space-y-2">
        <div className="h-2.5 w-28 skeleton-shimmer-bg rounded" />
        <div className="h-12 w-full skeleton-shimmer-bg rounded-[14px]" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="h-14 skeleton-shimmer-bg rounded-[14px]" />
        <div className="h-14 skeleton-shimmer-bg rounded-[14px]" />
        <div className="h-14 skeleton-shimmer-bg rounded-[14px]" />
        <div className="h-14 skeleton-shimmer-bg rounded-[14px]" />
      </div>
      <div className="space-y-2">
        <div className="h-2.5 w-36 skeleton-shimmer-bg rounded" />
        <div className="h-12 w-full skeleton-shimmer-bg rounded-[14px]" />
      </div>
      <div className="h-14 skeleton-shimmer-bg rounded-[20px]" />
    </div>
  );
}
