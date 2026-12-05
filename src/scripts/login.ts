import { signInWithEmailAndPassword } from 'firebase/auth';
import { FirebaseError } from 'firebase/app';
import { getFirebaseAuth, initAppCheck } from '@/lib/firebase';
import { checkRole } from './roleClient';

const form = document.querySelector<HTMLFormElement>('#login-form');
const errorBox = document.querySelector<HTMLElement>('#login-error');
const emailInput = document.querySelector<HTMLInputElement>('#email');
const passwordInput = document.querySelector<HTMLInputElement>('#password');
const emailError = document.querySelector<HTMLElement>('#login-email-error');
const passwordError = document.querySelector<HTMLElement>('#login-password-error');

function showError(message: string) {
  if (!errorBox) return;
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
}

function setInlineError(box: HTMLElement | null, message = '') {
  if (!box) return;
  box.textContent = message;
  box.classList.toggle('hidden', !message);
}

function validateLogin() {
  let valid = true;
  setInlineError(emailError);
  setInlineError(passwordError);

  if (!emailInput?.value.trim()) {
    setInlineError(emailError, 'Ingresa tu correo institucional.');
    valid = false;
  }

  if (!passwordInput?.value) {
    setInlineError(passwordError, 'Ingresa tu contraseña.');
    valid = false;
  }

  return valid;
}

function loginErrorMessage(error: unknown) {
  if (!(error instanceof FirebaseError)) {
    return 'No se pudo iniciar sesion o verificar el rol.';
  }

  console.error('Firebase Auth login failed:', error.code, error.message);

  const messages: Record<string, string> = {
    'auth/invalid-credential': 'Firebase rechazó esas credenciales. La API key está llegando a Firebase; revisa que el usuario exista en Authentication del proyecto configurado, que Email/Password esté habilitado y que la contraseña sea la actual.',
    'auth/user-not-found': 'La cuenta no existe en Firebase Auth. Primero crea el usuario en Authentication.',
    'auth/wrong-password': 'La contraseña no coincide con esa cuenta.',
    'auth/invalid-email': 'El correo no tiene un formato válido.',
    'auth/operation-not-allowed': 'El proveedor Email/Password no está habilitado en Firebase Authentication.',
    'auth/invalid-api-key': 'La API key de Firebase no es válida o no corresponde a este proyecto.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e intenta de nuevo.',
    'auth/network-request-failed': 'No se pudo conectar con Firebase Auth.'
  };

  return messages[error.code] ?? `Firebase Auth: ${error.code}`;
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox?.classList.add('hidden');
  if (!validateLogin()) return;

  const data = new FormData(form);
  const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const submitText = submitButton?.querySelector('span');
  const submitLabel = submitButton?.dataset.submitLabel ?? submitText?.textContent ?? '';
  const loadingLabel = submitButton?.dataset.loadingLabel ?? 'Verificando...';
  submitButton?.setAttribute('disabled', 'true');
  if (submitText) submitText.textContent = loadingLabel;

  try {
    initAppCheck();
    const credential = await signInWithEmailAndPassword(
      getFirebaseAuth(),
      String(data.get('email') ?? ''),
      String(data.get('password') ?? '')
    );
    const role = await checkRole(credential.user);
    if (!role.isModerator) {
      showError('Tu cuenta no tiene rol de moderacion.');
      return;
    }
    window.location.href = '/dashboard';
  } catch (error) {
    showError(loginErrorMessage(error));
  } finally {
    submitButton?.removeAttribute('disabled');
    if (submitText) submitText.textContent = submitLabel;
  }
});
