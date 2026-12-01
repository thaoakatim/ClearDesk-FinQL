/** Copies text; falls back to a hidden textarea where the async Clipboard API is unavailable (plain HTTP). */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('[Clipboard] navigator.clipboard bị từ chối, thử cách dự phòng:', err);
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch (err) {
    console.warn('[Clipboard] Không sao chép được:', err);
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
