import type { APIRoute } from 'astro';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '@/lib/server/firebaseAuth';
import { assertSuperuser } from '@/lib/server/firestoreRest';

const adminUserCreateSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128)
});

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const env = (locals as any).runtime?.env ?? import.meta.env;
    const projectId = env.PUBLIC_FIREBASE_PROJECT_ID;
    const apiKey = env.PUBLIC_FIREBASE_API_KEY;
    const idToken = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const user = await verifyFirebaseIdToken(request, projectId);
    await assertSuperuser(projectId, idToken, user.uid);

    if (!apiKey) {
      return new Response('Firebase API key is not configured.', { status: 500 });
    }

    const body = adminUserCreateSchema.parse(await request.json());
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: body.email,
        password: body.password,
        returnSecureToken: false
      })
    });

    const data = (await response.json()) as { localId?: string; error?: { message?: string } };
    if (!response.ok || !data.localId) {
      const message = data.error?.message === 'EMAIL_EXISTS'
        ? 'Ese correo ya existe en Firebase Auth.'
        : 'No se pudo crear la cuenta.';
      return new Response(message, { status: response.status || 400 });
    }

    return Response.json({ uid: data.localId, email: body.email });
  } catch (error) {
    if (error instanceof Response) return error;
    return new Response('Unable to create admin user.', { status: 500 });
  }
};
