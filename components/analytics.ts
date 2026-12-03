type AnalyticsEvent = "book-click" | "form-start" | "form-submit" | "form-error"

declare global {
  interface Window {
    umami?: {track: (event: string, data?: Record<string, string>) => void}
  }
}

/** Sends a custom event to Umami; does nothing when the script is blocked, not loaded yet, or off the live domains. */
export function track(event: AnalyticsEvent, data: Record<string, string>) {
  try {
    window.umami?.track(event, data)
  } catch {}
}
