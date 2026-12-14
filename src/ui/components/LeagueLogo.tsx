import { useEffect, useState, type ReactNode } from "react";

/** A league's logo from FotMob (the version for dark backgrounds first), or `fallback` when it has none. */
export function LeagueLogo({ id, name, className = "h-20 w-20", fallback = null }: { id?: number; name: string; className?: string; fallback?: ReactNode }) {
  const [step, setStep] = useState(0);
  useEffect(() => setStep(0), [id]);
  const urls = id ? [`https://images.fotmob.com/image_resources/logo/leaguelogo/dark/${id}.png`, `https://images.fotmob.com/image_resources/logo/leaguelogo/${id}.png`] : [];
  if (step >= urls.length) return <>{fallback}</>;
  return <img src={urls[step]} alt={name} title={name} className={`object-contain ${className}`} onError={() => setStep((s) => s + 1)} />;
}
