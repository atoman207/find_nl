/** A user's uploaded picture, or the first letter of their name. */
export function Avatar({
  name,
  src,
  size = 30,
  className = "",
}: {
  name: string;
  src: string | null;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src) {
    return <img src={src} alt="" width={size} height={size} style={style} className={`user-avatar avatar-image ${className}`} />;
  }
  return (
    <span className={`user-avatar ${className}`} style={style} aria-hidden="true">
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
