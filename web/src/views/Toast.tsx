import { useApp } from '../state/app';

export function Toast() {
  const { toastMessage } = useApp();
  return toastMessage ? <div className="toast">{toastMessage}</div> : null;
}
