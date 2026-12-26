// Labels and formatting shared by the match screens, reports and emails.

export const AGE_GROUPS = ["U8", "U9", "U10", "U11", "U12", "U13", "U14", "U15", "U16", "U17", "U18", "U19", "Adult"];

export const RED_REASONS = [
  "Serious foul play",
  "Violent conduct",
  "Spitting",
  "DOGSO - foul",
  "DOGSO - handball",
  "Offensive/abusive/insulting language",
  "Second caution",
  "Other",
];

export const PERIODS = ["1", "2", "et1", "et2", "penalties"];

// For on-screen tags and pickers
export const PERIOD_SHORT_LABELS: Record<string, string> = {
  "1": "1st Half", "2": "2nd Half", "et1": "ET 1st", "et2": "ET 2nd", "penalties": "Penalties",
};

// For reports and emails
export const PERIOD_LABELS: Record<string, string> = {
  "1": "First Half",
  "2": "Second Half",
  "et1": "Extra Time – First Half",
  "et2": "Extra Time – Second Half",
  "penalties": "Penalty Shootout",
};

export const EVENT_EMOJI: Record<string, string> = {
  goal: "⚽", yellow_card: "🟨", red_card: "🟥", substitution: "🔄", injury: "🏥", note: "📝",
};

export function minuteLabel(e: { minute: number; stoppageTime: number | null }) {
  return e.stoppageTime ? `${e.minute}+${e.stoppageTime}'` : `${e.minute}'`;
}
