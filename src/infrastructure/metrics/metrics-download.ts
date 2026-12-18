/**
 * Download seam for the explicit Export metrics action. The payload is
 * the same text copied to the clipboard; nothing leaves the device
 * except through this user-clicked download.
 */

/** Injectable so export logic is testable without DOM. */
export type MetricsDownloadSink = (filename: string, contents: string) => void;

const REVOKE_DELAY_MS = 1000;

export const downloadMetricsText: MetricsDownloadSink = (filename, contents) => {
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/plain' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
};
