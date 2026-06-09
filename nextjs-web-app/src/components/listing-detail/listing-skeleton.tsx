const Bone = ({ className }: { className?: string }) => {
  return (
    <div className={`animate-pulse rounded bg-surface-raised ${className ?? ""}`} />
  );
}

export const ListingSkeleton = () => {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Bone className="h-6 w-48" />
        <Bone className="h-5 w-20 rounded-full" />
      </div>
      <Bone className="h-8 w-32" />
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div className="space-y-1" key={i}>
            <Bone className="h-3 w-16" />
            <Bone className="h-4 w-24" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <Bone className="h-3 w-full" />
        <Bone className="h-3 w-5/6" />
        <Bone className="h-3 w-4/6" />
      </div>
      <Bone className="h-32 w-full" />
    </div>
  );
}
