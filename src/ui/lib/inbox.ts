/** How each kind of inbox message is labelled on screen. */
import type { InboxKind } from "../../engine/inbox";

export const KIND_LABEL: Record<InboxKind, { text: string; tone: string }> = {
  injury: { text: "Medical", tone: "bg-neg/20 text-neg" },
  fit: { text: "Medical", tone: "bg-pos/15 text-pos" },
  request: { text: "Transfer request", tone: "bg-neg/20 text-neg" },
  unhappy: { text: "Player", tone: "bg-warn/20 text-warn" },
  offer: { text: "Bid", tone: "bg-accent-soft text-accent" },
  "loan-offer": { text: "Loan request", tone: "bg-accent-soft text-accent" },
  arrival: { text: "Signing", tone: "bg-pos/15 text-pos" },
  departure: { text: "Departure", tone: "bg-line-strong text-text" },
  contracts: { text: "Contracts", tone: "bg-warn/20 text-warn" },
  club: { text: "Club", tone: "bg-[#4c8bf0]/20 text-[#8fb4f5]" },
  board: { text: "Board", tone: "bg-[#4c8bf0]/20 text-[#8fb4f5]" },
  season: { text: "Season review", tone: "bg-accent text-bg" },
  international: { text: "International", tone: "bg-pos/15 text-pos" },
  training: { text: "Training", tone: "bg-pos/15 text-pos" },
};
