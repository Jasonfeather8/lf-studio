const pendingKey = 'lf_studio_password_recovery_pending';
const requestKey = 'lf_studio_password_recovery_requested';

const searchParams = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
const hashParams = typeof window === 'undefined'
  ? new URLSearchParams()
  : new URLSearchParams(window.location.hash.replace(/^#/, ''));
let capturedCode = searchParams.get('code');
let pending = false;

if (typeof window !== 'undefined') {
  const isRecoveryLink = hashParams.get('type') === 'recovery' || searchParams.get('type') === 'recovery';
  const isRequestedPkceLink = Boolean(capturedCode) && window.sessionStorage.getItem(requestKey) === 'true';
  pending = window.sessionStorage.getItem(pendingKey) === 'true' || isRecoveryLink || isRequestedPkceLink;

  if (pending) {
    window.sessionStorage.setItem(pendingKey, 'true');
  }
}

export function isPasswordRecoveryPending(): boolean {
  return pending;
}

export function getPendingRecoveryCode(): string | null {
  return pending ? capturedCode : null;
}

export function clearPasswordRecovery(): void {
  pending = false;
  capturedCode = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(pendingKey);
    window.sessionStorage.removeItem(requestKey);
  }
}

export function rememberPasswordRecoveryRequest(): void {
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(requestKey, 'true');
  }
}
