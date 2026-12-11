/**
 * Clipboard utility functions
 */

/**
 * Copy text to clipboard
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    } else {
      // Fallback for older browsers
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      textArea.style.top = '-999999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const result = document.execCommand('copy');
      textArea.remove();
      return result;
    }
  } catch (error) {
    console.error('Failed to copy text:', error);
    return false;
  }
}

/**
 * Read text from clipboard
 */
export async function readFromClipboard(): Promise<string | null> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      const text = await navigator.clipboard.readText();
      return text;
    } else {
      // Fallback: prompt user to paste
      return new Promise((resolve) => {
        const textArea = document.createElement('textarea');
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();

        // Show a prompt for the user to paste
        const text = prompt('请粘贴内容:');
        textArea.remove();

        resolve(text || null);
      });
    }
  } catch (error) {
    console.error('Failed to read clipboard:', error);
    return null;
  }
}

/**
 * Copy HTML to clipboard
 */
export async function copyHtmlToClipboard(html: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      const blob = new Blob([html], { type: 'text/html' });
      const clipboardItem = new ClipboardItem({ 'text/html': blob });
      await navigator.clipboard.write([clipboardItem]);
      return true;
    } else {
      // Fallback: copy as plain text
      return await copyToClipboard(html);
    }
  } catch (error) {
    console.error('Failed to copy HTML:', error);
    return false;
  }
}

/**
 * Copy image to clipboard
 */
export async function copyImageToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      const clipboardItem = new ClipboardItem({ [blob.type]: blob });
      await navigator.clipboard.write([clipboardItem]);
      return true;
    } else {
      console.error('Clipboard API not supported');
      return false;
    }
  } catch (error) {
    console.error('Failed to copy image:', error);
    return false;
  }
}

/**
 * Check if clipboard API is available
 */
export function isClipboardAvailable(): boolean {
  return !!(navigator.clipboard && window.isSecureContext);
}

/**
 * Copy with fallback and notification
 */
export async function copyWithNotification(
  text: string,
  onSuccess?: () => void,
  onError?: (error: Error) => void
): Promise<boolean> {
  const success = await copyToClipboard(text);

  if (success) {
    onSuccess?.();
  } else {
    onError?.(new Error('Failed to copy to clipboard'));
  }

  return success;
}

/**
 * Clear clipboard
 */
export async function clearClipboard(): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText('');
      return true;
    } else {
      // Fallback
      return await copyToClipboard('');
    }
  } catch (error) {
    console.error('Failed to clear clipboard:', error);
    return false;
  }
}

/**
 * Monitor clipboard changes (limited browser support)
 */
export function watchClipboard(
  callback: (text: string) => void,
  interval: number = 1000
): () => void {
  let lastText = '';

  const intervalId = setInterval(async () => {
    try {
      const text = await readFromClipboard();
      if (text && text !== lastText) {
        lastText = text;
        callback(text);
      }
    } catch (error) {
      console.error('Failed to read clipboard:', error);
    }
  }, interval);

  // Return cleanup function
  return () => clearInterval(intervalId);
}
