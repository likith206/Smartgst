export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  throw new Error('Base64 decoding requires browser atob support.');
}

export function downloadBlobFile(
  filename: string,
  content: Uint8Array | string,
  mimeType: string
): void {
  if (typeof document === 'undefined') {
    throw new Error('File downloads are only supported in a web browser.');
  }
  const part: BlobPart =
    typeof content === 'string'
      ? content
      : new Uint8Array(content).buffer;
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function printHtmlDocument(html: string): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Printing is only supported in a web browser.');
  }

  return new Promise<void>((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      setTimeout(() => {
        iframe.remove();
        resolve();
      }, 300);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup();
          return;
        }
        win.onafterprint = cleanup;
        win.focus();
        win.print();
        // Fallback cleanup if browser does not fire onafterprint
        setTimeout(cleanup, 1200);
      } catch {
        cleanup();
      }
    };

    document.body.appendChild(iframe);
    iframe.srcdoc = html;
  });
}

export function pickImageAsDataUri(options?: {
  maxDimension?: number;
  quality?: number;
  preserveTransparency?: boolean;
}): Promise<string | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const maxDimension = options?.maxDimension ?? 720;
  const quality = options?.quality ?? 0.82;
  const preserveTransparency = options?.preserveTransparency ?? true;

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp';
    input.style.display = 'none';

    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(val);
    };

    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => finish(null);
      reader.onload = () => {
        const rawDataUrl = typeof reader.result === 'string' ? reader.result : null;
        if (!rawDataUrl) {
          finish(null);
          return;
        }

        const img = new Image();
        img.onerror = () => finish(rawDataUrl);
        img.onload = () => {
          const scale = Math.min(
            1,
            maxDimension / Math.max(img.width || 1, img.height || 1)
          );
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const outputMime =
            preserveTransparency && file.type === 'image/png'
              ? 'image/png'
              : 'image/jpeg';
          try {
            finish(canvas.toDataURL(outputMime, quality));
          } catch {
            finish(rawDataUrl);
          }
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    };

    const onFocusBack = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 400);
    };
    window.addEventListener('focus', onFocusBack, { once: true });

    document.body.appendChild(input);
    input.click();
  });
}

export function pickJsonFileText(maxBytes = 10 * 1024 * 1024): Promise<string | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';

    let settled = false;
    const finish = (val: string | null, err?: Error) => {
      if (settled) return;
      settled = true;
      input.remove();
      if (err) reject(err);
      else resolve(val);
    };

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      if (file.size > maxBytes) {
        finish(null, new Error('Backup file exceeds the 10 MB limit.'));
        return;
      }
      try {
        const text = await file.text();
        finish(text);
      } catch {
        finish(null, new Error('Could not read the selected backup file.'));
      }
    };

    const onFocusBack = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 400);
    };
    window.addEventListener('focus', onFocusBack, { once: true });

    document.body.appendChild(input);
    input.click();
  });
}
