import { useEffect, useState } from "react";
import { flagUrl } from "../lib/flags";

/** A country's flag (4:3), or its code in a box when the game has no flag for it. */
export function Flag({ code, name, height = 14, className = "" }: { code: string; name?: string; height?: number; className?: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    flagUrl(code).then((u) => live && setUrl(u)).catch(() => live && setUrl(null));
    return () => { live = false; };
  }, [code]);
  const box = { height, width: Math.round((height * 4) / 3) };
  if (url) return <img src={url} alt={name ?? code} title={name} style={box} className={`inline-block shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_rgba(0,0,0,0.35)] ${className}`} />;
  return (
    <span title={name} style={box} className={`inline-flex shrink-0 items-center justify-center rounded-[2px] bg-raised font-display text-[9px] font-bold text-muted ${className}`}>
      {url === null ? code : ""}
    </span>
  );
}
