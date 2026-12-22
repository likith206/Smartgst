export interface AlertButton {
  text?: string;
  onPress?: () => void | Promise<void>;
  style?: 'default' | 'cancel' | 'destructive';
}

export interface AlertRequest {
  title: string;
  message?: string;
  buttons: AlertButton[];
}

type AlertListener = (req: AlertRequest) => void;

let activeListener: AlertListener | null = null;

export function registerAlertListener(listener: AlertListener | null): void {
  activeListener = listener;
}

export function showAlert(
  title: string,
  message?: string,
  buttons?: AlertButton[]
): void {
  const normalizedButtons: AlertButton[] =
    buttons && buttons.length > 0 ? buttons : [{ text: 'OK', style: 'default' }];

  if (activeListener) {
    activeListener({ title, message, buttons: normalizedButtons });
    return;
  }

  if (typeof window !== 'undefined') {
    const body = message ? `${title}\n\n${message}` : title;
    const confirmBtn = normalizedButtons.find((b) => b.style !== 'cancel');
    const cancelBtn = normalizedButtons.find((b) => b.style === 'cancel');
    if (cancelBtn && confirmBtn && typeof window.confirm === 'function') {
      const ok = window.confirm(body);
      if (ok) {
        void confirmBtn.onPress?.();
      } else {
        void cancelBtn.onPress?.();
      }
      return;
    }
    if (typeof window.alert === 'function') {
      window.alert(body);
      void normalizedButtons[0]?.onPress?.();
    }
  }
}

export const WebAlert = {
  alert: showAlert,
};
