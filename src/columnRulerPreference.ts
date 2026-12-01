const COLUMN_RULER_STORAGE_KEY = "textora.columnRulerVisible";

export function readStoredColumnRulerPreference(): boolean {
  try {
    return window.localStorage.getItem(COLUMN_RULER_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function persistColumnRulerPreference(visible: boolean): void {
  try {
    window.localStorage.setItem(COLUMN_RULER_STORAGE_KEY, String(visible));
  } catch {
    // The running editor and menu keep the chosen value if persistence fails.
  }
}
