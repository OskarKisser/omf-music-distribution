/** Мгновенный отклик при открытии релиза: пока сервер отвечает, показываем каркас карточки. */
export default function ReleaseLoading() {
  return (
    <div className="relative isolate mx-auto w-full max-w-lg px-1 pb-40 pt-4" aria-busy="true">
      <div className="skeleton-shimmer-bg mx-auto mt-10 aspect-square w-[58%] max-w-[232px] rounded-[22px]" />
      <div className="skeleton-shimmer-bg mx-auto mt-5 h-7 w-1/2 rounded-full" />
      <div className="skeleton-shimmer-bg mx-auto mt-2 h-4 w-1/3 rounded-full" />
      <div className="mt-6 grid grid-cols-[52px_1fr] items-center gap-3.5">
        <div className="skeleton-shimmer-bg h-[52px] w-[52px] rounded-full" />
        <div className="space-y-2">
          <div className="skeleton-shimmer-bg h-4 w-2/5 rounded-full" />
          <div className="skeleton-shimmer-bg h-3.5 w-4/5 rounded-full" />
        </div>
      </div>
      <div className="skeleton-shimmer-bg mt-4 h-[52px] rounded-[16px]" />
    </div>
  );
}
