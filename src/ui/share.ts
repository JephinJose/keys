/** Embedded browsers often lack the clipboard API, so fall back to the old way. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    document.body.append(area);
    area.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

/**
 * iOS share sheet where available, otherwise a download. Resolves false if the
 * user closed the sheet, so nothing was kept.
 */
export async function exportText(text: string, name: string, type = 'text/plain'): Promise<boolean> {
  // Some browsers only share plain text files; the name still says .json.
  for (const t of new Set([type, 'text/plain'])) {
    const file = new File([text], name, { type: t });
    if (!navigator.canShare?.({ files: [file] })) continue;
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      break; // sharing is blocked here: fall back to a download
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
