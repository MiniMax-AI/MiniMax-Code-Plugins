// One clean trip lasts TRIP_MS. After it the cleaned band stays empty for REGROW_HOLD_MS, then
// re-enters over REGROW_ENTER_MS with the same per-season motion as a season switch.
// REGROW_MS covers the hold, the stagger window and the slowest item animation (560ms), and
// keeps a small margin under the drift timer (REGROW_MS + 120).
export const TRIP_MS = 2800;
export const REGROW_HOLD_MS = 300;
export const REGROW_ENTER_MS = 1000;
export const REGROW_MS = 1860;
export const DOUBLE_CLICK_MS = 260;
