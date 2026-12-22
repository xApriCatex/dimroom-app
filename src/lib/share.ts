// Browser preview versions: the report opens in a print window, files download.
export async function sharePdf(html: string, _name: string, _allowed: () => boolean) {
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

export async function clearFiles() { return true; /* the browser keeps no copies */ }
export function oweCleanup(): boolean { return true; /* the browser keeps no copies */ }
export function settleCleanup() { /* the browser keeps no copies */ }
export async function finishCleanup() { return true; }

export async function pickText(current = () => true): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    // Re-read #7: a file that can't be read ends the restore with an error, so the next restore can start.
    input.onchange = () => { const f = input.files?.[0]; if (!f || !current()) resolve(null); else f.text().then(resolve, reject); };
    // QA M2: closing the picker without a file is a cancel, so the restore that is waiting on it ends.
    input.oncancel = () => resolve(null);
    input.click();
  });
}
