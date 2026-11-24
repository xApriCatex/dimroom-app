// Browser preview versions: the report opens in a print window, files download.
export async function sharePdf(html: string, _name: string, _allowed: () => boolean = () => true) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

export async function shareText(text: string, name: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function clearFiles() { /* the browser keeps no copies */ }
export function finishCleanup() {}

export async function pickText(): Promise<string | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => resolve(input.files?.[0] ? await input.files[0].text() : null);
    // QA M2: closing the picker without a file is a cancel, so the restore that is waiting on it ends.
    input.oncancel = () => resolve(null);
    input.click();
  });
}
