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
export async function exportFile(content: BlobPart, name: string, types: string[]): Promise<boolean> {
  for (const type of new Set(types)) {
    const file = new File([content], name, { type });
    if (!navigator.canShare?.({ files: [file] })) continue;
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      break; // sharing is blocked here: fall back to a download
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type: types[0] }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/** Some browsers only share plain text files; the name still says .json. */
export const exportText = (text: string, name: string, type = 'text/plain') => exportFile(text, name, [type, 'text/plain']);
