import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { roleWriteSchema } from '@/lib/schemas';
import { requireModerator, wireLogout } from './roleClient';

const form = document.querySelector<HTMLFormElement>('#role-form');
const list = document.querySelector<HTMLElement>('#roles-list');
const message = document.querySelector<HTMLElement>('#roles-message');

function setMessage(text: string, type: 'success' | 'error' = 'success') {
  if (!message) return;
  message.textContent = text;
  message.className = type === 'success'
    ? 'rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700'
    : 'rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700';
  message.classList.remove('hidden');
}

async function loadRoles() {
  if (!list) return;
  const snapshot = await getDocs(query(collection(getFirebaseDb(), 'roles'), orderBy('updatedAt', 'desc'), limit(20)));
  list.innerHTML = '';
  snapshot.docs.forEach((item) => {
    const data = item.data();
    const row = document.createElement('div');
    row.className = 'grid gap-2 border-b border-zinc-100 px-4 py-3 text-sm transition hover:bg-zinc-50/70 sm:grid-cols-4';
    row.innerHTML = `
      <span class="font-mono text-xs">${item.id}</span>
      <span>${data.displayName || 'Sin nombre'}</span>
      <span class="font-semibold">${data.role}</span>
      <span>${data.active === false ? 'Inactivo' : 'Activo'}</span>
    `;
    list.appendChild(row);
  });
}

await requireModerator(true);
wireLogout();
await loadRoles();

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const data = new FormData(form);
    let uid = String(data.get('uid') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');

    if (!uid && !password) {
      throw new Error('Escribe un UID existente o una contraseña para crear la cuenta.');
    }

    if (!uid && password) {
      const currentUser = getFirebaseAuth().currentUser;
      if (!currentUser) throw new Error('Inicia sesión de nuevo.');
      const response = await fetch('/api/admin-create-user', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await currentUser.getIdToken()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email, password })
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const created = (await response.json()) as { uid: string };
      uid = created.uid;
    }

    const parsed = roleWriteSchema.parse({
      uid,
      role: String(data.get('role') ?? ''),
      displayName: String(data.get('displayName') ?? ''),
      email,
      active: data.get('active') === 'on'
    });

    await setDoc(
      doc(getFirebaseDb(), 'roles', parsed.uid),
      {
        role: parsed.role,
        displayName: parsed.displayName ?? '',
        email: parsed.email ?? '',
        active: parsed.active,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    setMessage(password ? 'Cuenta creada y rol guardado.' : 'Rol guardado.');
    form.reset();
    await loadRoles();
  } catch (error) {
    setMessage(error instanceof Error ? error.message : 'No se pudo guardar el admin.', 'error');
  }
});
