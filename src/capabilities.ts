/* What this device can do. Features ask here at the moment of use instead of guessing from the platform name,
 * and hide or explain themselves when something is missing — they never throw. */
import { Platform } from "obsidian";

/** Everything a probe may look at, so tests can describe a device without a browser. */
export interface Env {
  File?: unknown;
  FileReader?: unknown;
  DOMParser?: unknown;
  navigator?: { clipboard?: { writeText?: unknown } };
  document?: { createElement?: unknown; execCommand?: unknown };
}

const live = (): Env => window;

/** Can the writer choose a file from the device (an `<input type="file">`)? */
export function canPickFile(env: Env = live()): boolean {
  return typeof env.File === "function" && typeof env.FileReader === "function" && typeof env.document?.createElement === "function";
}

/** Can text be copied to the clipboard (directly, or by the older document command)? */
export function canCopy(env: Env = live()): boolean {
  return typeof env.navigator?.clipboard?.writeText === "function" || typeof env.document?.execCommand === "function";
}

/** Can XML be read (`DOMParser`)? */
export function canParseXml(env: Env = live()): boolean {
  return typeof env.DOMParser === "function";
}

/** The device in plain words, for the settings page and for bug reports. */
export function deviceName(): string {
  const os = Platform.isIosApp ? "iOS" : Platform.isAndroidApp ? "Android" : Platform.isMacOS ? "macOS" : Platform.isWin ? "Windows" : Platform.isLinux ? "Linux" : "unknown system";
  const kind = Platform.isPhone ? "phone" : Platform.isTablet ? "tablet" : Platform.isMobile ? "mobile" : "desktop";
  return `${os}, ${kind}`;
}

/** One line per capability: "File picker: yes". */
export function capabilityLines(env: Env = live()): string[] {
  const yn = (b: boolean): string => (b ? "yes" : "no");
  return [`Device: ${deviceName()}`, `File picker: ${yn(canPickFile(env))}`, `Clipboard: ${yn(canCopy(env))}`, `XML reader: ${yn(canParseXml(env))}`];
}
