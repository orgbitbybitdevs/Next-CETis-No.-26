import { doc, runTransaction, Timestamp } from 'firebase/firestore';
import { FirebaseError } from 'firebase/app';
import { ensureAnonymousUser, getFirebaseDb, initAppCheck } from '@/lib/firebase';
import { createReport } from '@/lib/reports';
import { prepareReportImage, uploadUnsignedComplaintImage } from '@/lib/cloudinary';
import { aiModerationSchema, reportCreateSchema } from '@/lib/schemas';

const form = document.querySelector<HTMLFormElement>('#report-form');
const errorBox = document.querySelector<HTMLElement>('#form-error');
const successBox = document.querySelector<HTMLElement>('#form-success');
const anonymous = document.querySelector<HTMLInputElement>('#anonymous');
const identifiedContact = document.querySelector<HTMLInputElement>('#identified-contact');
const isAnonymousInput = document.querySelector<HTMLInputElement>('#isAnonymous');
const contactFields = document.querySelector<HTMLElement>('#contact-fields');
const contactName = document.querySelector<HTMLInputElement>('#contactName');
const identityContactEmail = document.querySelector<HTMLInputElement>('#identityContactEmail');
const contactEmail = document.querySelector<HTMLInputElement>('#contactEmail');
const imageInput = document.querySelector<HTMLInputElement>('#image');
const imageDropzone = document.querySelector<HTMLElement>('#image-dropzone');
const imagePreview = document.querySelector<HTMLElement>('#image-preview');
const imagePreviewImg = document.querySelector<HTMLImageElement>('#image-preview-img');
const imagePreviewName = document.querySelector<HTMLElement>('#image-preview-name');
const imagePrivacyNote = document.querySelector<HTMLElement>('#image-privacy-note');

function setFieldError(field: string, message = '') {
  const box = document.querySelector<HTMLElement>(`[data-field-error="${field}"]`);
  if (!box) return;
  box.textContent = message;
  box.classList.toggle('hidden', !message);
}

function syncContactEmail() {
  if (!contactEmail) return;
  const shouldIncludeContact = Boolean(identifiedContact?.checked);
  contactEmail.value = shouldIncludeContact ? (identityContactEmail?.value ?? '') : '';
}

function show(box: HTMLElement | null, message: string) {
  if (!box) return;
  box.textContent = message;
  box.classList.remove('hidden');
}

function hide(box: HTMLElement | null) {
  box?.classList.add('hidden');
}

function submitErrorMessage(error: unknown) {
  if (!(error instanceof FirebaseError)) {
    return error instanceof Error ? error.message : 'No se pudo enviar el reporte.';
  }

  console.error('Firebase report submit failed:', error.code, error.message);

  const messages: Record<string, string> = {
    'auth/admin-restricted-operation': 'Firebase bloqueó el envío porque Anonymous Auth está deshabilitado o restringido. Activa Authentication > Sign-in method > Anonymous en el proyecto Firebase configurado.',
    'auth/operation-not-allowed': 'Anonymous Auth no está habilitado en Firebase Authentication para este proyecto.',
    'auth/invalid-api-key': 'La API key de Firebase no es válida o no corresponde a este proyecto.',
    'auth/network-request-failed': 'No se pudo conectar con Firebase Auth.'
  };

  return messages[error.code] ?? `Firebase Auth: ${error.code}`;
}

function todayId() {
  return new Date().toISOString().slice(0, 10);
}

function clearImageInput() {
  if (imageInput) imageInput.value = '';
  imagePreview?.classList.add('hidden');
  if (imagePreviewImg) imagePreviewImg.removeAttribute('src');
  if (imagePreviewName) imagePreviewName.textContent = '';
}

function syncImageAvailability() {
  if (!imageInput || !imageDropzone) return;
  const imageDisabled = Boolean(anonymous?.checked);
  imageInput.disabled = imageDisabled;
  imageDropzone.classList.toggle('cursor-pointer', !imageDisabled);
  imageDropzone.classList.toggle('cursor-not-allowed', imageDisabled);
  imageDropzone.classList.toggle('opacity-60', imageDisabled);
  imageDropzone.classList.toggle('hover:border-rosewood/50', !imageDisabled);
  imageDropzone.classList.toggle('hover:bg-rosewood/5', !imageDisabled);
  if (imagePrivacyNote) {
    imagePrivacyNote.hidden = !imageDisabled;
  }
  if (imageDisabled) {
    clearImageInput();
  }
}

function clearContactFields() {
  if (contactName) contactName.value = '';
  if (identityContactEmail) identityContactEmail.value = '';
}

function syncPrivacyMode() {
  const isAnonymous = Boolean(anonymous?.checked);
  if (isAnonymousInput) {
    isAnonymousInput.value = isAnonymous ? 'on' : '';
  }
  if (contactFields) {
    contactFields.hidden = isAnonymous;
  }
  if (isAnonymous) {
    clearContactFields();
  }
  syncContactEmail();
  syncImageAvailability();
}

anonymous?.addEventListener('change', syncPrivacyMode);
identifiedContact?.addEventListener('change', syncPrivacyMode);

identityContactEmail?.addEventListener('input', syncContactEmail);

imageInput?.addEventListener('change', () => {
  if (anonymous?.checked) {
    clearImageInput();
    setFieldError('image', 'Para adjuntar una imagen, envía la queja con tus datos.');
    return;
  }
  const file = imageInput.files?.[0];
  setFieldError('image');
  if (!file || !imagePreview || !imagePreviewImg || !imagePreviewName) {
    imagePreview?.classList.add('hidden');
    return;
  }
  if (!file.type.startsWith('image/')) {
    setFieldError('image', 'Selecciona una imagen válida.');
    imagePreview.classList.add('hidden');
    return;
  }
  imagePreviewImg.src = URL.createObjectURL(file);
  imagePreviewName.textContent = file.name;
  imagePreview.classList.remove('hidden');
});

imageDropzone?.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (anonymous?.checked) return;
  imageDropzone.classList.add('border-rosewood', 'bg-rosewood/5');
});

imageDropzone?.addEventListener('dragleave', () => {
  imageDropzone.classList.remove('border-rosewood', 'bg-rosewood/5');
});

imageDropzone?.addEventListener('drop', (event) => {
  event.preventDefault();
  imageDropzone.classList.remove('border-rosewood', 'bg-rosewood/5');
  if (anonymous?.checked) {
    setFieldError('image', 'Para adjuntar una imagen, envía la queja con tus datos.');
    return;
  }
  const file = event.dataTransfer?.files[0];
  if (!file || !imageInput) return;
  const files = new DataTransfer();
  files.items.add(file);
  imageInput.files = files.files;
  imageInput.dispatchEvent(new Event('change', { bubbles: true }));
});

function validateForm() {
  let valid = true;
  const title = form?.querySelector<HTMLInputElement>('#title');
  const description = form?.querySelector<HTMLTextAreaElement>('#description');
  syncContactEmail();

  setFieldError('title');
  setFieldError('description');
  setFieldError('contactEmail');
  setFieldError('image');

  if ((title?.value.trim().length ?? 0) < 8) {
    setFieldError('title', 'Escribe un título de al menos 8 caracteres.');
    valid = false;
  }

  if ((description?.value.trim().length ?? 0) < 30) {
    setFieldError('description', 'Describe la situación con al menos 30 caracteres.');
    valid = false;
  }

  const contactEmailRequired = Boolean(identifiedContact?.checked);

  if (contactEmailRequired && !identityContactEmail?.value.trim()) {
    setFieldError('contactEmail', 'Agrega un correo de contacto.');
    valid = false;
  }

  if (contactEmailRequired && identityContactEmail?.value && !identityContactEmail.validity.valid) {
    setFieldError('contactEmail', 'Ingresa un correo válido.');
    valid = false;
  }

  if (anonymous?.checked && imageInput?.files?.[0]) {
    setFieldError('image', 'Para adjuntar una imagen, envía la queja con tus datos.');
    valid = false;
  }

  if (imageInput?.files?.[0] && imageInput.files[0].size > 2_000_000) {
    setFieldError('image', 'La imagen no debe superar 2 MB.');
    valid = false;
  }

  return valid;
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  hide(errorBox);
  hide(successBox);
  if (!validateForm()) return;

  const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const submitText = submitButton?.querySelector('span');
  const submitLabel = submitButton?.dataset.submitLabel ?? submitText?.textContent ?? '';
  const loadingLabel = submitButton?.dataset.loadingLabel ?? 'Enviando...';
  submitButton?.setAttribute('disabled', 'true');
  if (submitText) submitText.textContent = loadingLabel;

  try {
    initAppCheck();
    const user = await ensureAnonymousUser();
    const formData = new FormData(form);
    const type = form.dataset.reportType === 'complaint' ? 'complaint' : 'suggestion';
    const isAnonymous = formData.get('isAnonymous') === 'on';
    const shouldIncludeContact = !isAnonymous;
    const imageFile = formData.get('image');
    let image;

    const limitRef = doc(getFirebaseDb(), 'rateLimits', `${user.uid}_${todayId()}_submit`);
    await runTransaction(getFirebaseDb(), async (transaction) => {
      const snapshot = await transaction.get(limitRef);
      const count = snapshot.exists() ? Number(snapshot.data().count ?? 0) : 0;
      if (count >= 5) {
        throw new Error('Llegaste al limite diario de envios.');
      }
      transaction.set(limitRef, {
        uid: user.uid,
        scope: 'reportSubmit',
        day: todayId(),
        count: count + 1,
        updatedAt: Timestamp.now()
      });
    });

    const preflightResponse = await fetch('/api/preflight-report', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type,
        title: String(formData.get('title') ?? ''),
        category: String(formData.get('category') ?? ''),
        description: String(formData.get('description') ?? ''),
        group: String(formData.get('group') ?? '')
      })
    });

    if (!preflightResponse.ok) {
      throw new Error('No se pudo completar la revisión automática.');
    }

    const aiModeration = aiModerationSchema.parse(await preflightResponse.json());

    if (type === 'complaint' && aiModeration.verdict !== 'rejected' && !isAnonymous && imageFile instanceof File && imageFile.size > 0) {
      const prepared = await prepareReportImage(imageFile);
      const uploaded = await uploadUnsignedComplaintImage({
        file: prepared,
        uid: user.uid,
        idToken: await user.getIdToken()
      });
      image = {
        publicId: uploaded.public_id,
        secureUrl: uploaded.secure_url,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
        format: uploaded.format as 'jpg' | 'jpeg' | 'png' | 'webp'
      };
    }

    const payload = reportCreateSchema.parse({
      type,
      title: String(formData.get('title') ?? ''),
      category: String(formData.get('category') ?? ''),
      description: String(formData.get('description') ?? ''),
      isAnonymous,
      contactName: shouldIncludeContact ? String(formData.get('contactName') ?? '') : '',
      contactEmail: shouldIncludeContact ? String(formData.get('contactEmail') ?? '') : '',
      group: String(formData.get('group') ?? ''),
      aiModeration,
      image
    });

    await createReport(payload, user.uid);
    form.reset();
    if (contactFields) contactFields.hidden = true;
    syncPrivacyMode();
    syncContactEmail();
    syncImageAvailability();
    show(successBox, 'Tu reporte fue enviado. Gracias por ayudar a mejorar el plantel.');
  } catch (error) {
    show(errorBox, submitErrorMessage(error));
  } finally {
    submitButton?.removeAttribute('disabled');
    if (submitText) submitText.textContent = submitLabel;
  }
});

syncPrivacyMode();
syncImageAvailability();
