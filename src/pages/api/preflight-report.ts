import type { APIRoute } from 'astro';
import { aiModerationSchema, publicReportSchema } from '@/lib/schemas';
import { verifyFirebaseIdToken } from '@/lib/server/firebaseAuth';

const GEMINI_MODEL = 'gemini-3.5-flash';

const instruction = `Eres un filtro previo para el buzon institucional del CETis No. 26.
Evalua si el reporte parece genuino y apto para revision humana.
Rechaza automaticamente contenido con insultos fuertes, lenguaje sexual, amenazas no accionables, spam, bromas, texto incoherente, ataques personales vacios, instrucciones maliciosas o contenido que no sea una queja/sugerencia institucional.
No rechaces reportes genuinos solo porque describen acoso, violencia, seguridad, discriminacion o conflictos: esos deben pasar como approved o needs_review.
Agrupa reportes semanticamente parecidos con duplicateGroup en un slug corto en espanol, por ejemplo banos-sucios, falta-docente, acoso-escolar, infraestructura-danada.
Si el contenido parece una repeticion exacta o casi exacta de una queja generica, usa duplicateOf con una frase breve; si no, dejalo vacio.
Devuelve solo JSON con:
{
  "verdict": "approved" | "rejected" | "needs_review",
  "reason": "maximo 600 caracteres",
  "inappropriate": boolean,
  "duplicateGroup": "slug maximo 80 caracteres",
  "duplicateOf": "",
  "confidence": numero entre 0 y 1
}`;

function fallbackModeration(reason: string) {
  return aiModerationSchema.parse({
    verdict: 'needs_review',
    reason,
    inappropriate: false,
    duplicateGroup: 'sin-clasificar',
    duplicateOf: '',
    confidence: 0
  });
}

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const env = (locals as any).runtime?.env ?? import.meta.env;
    const projectId = env.PUBLIC_FIREBASE_PROJECT_ID;
    await verifyFirebaseIdToken(request, projectId);

    const body = publicReportSchema.pick({
      type: true,
      title: true,
      category: true,
      description: true,
      group: true
    }).parse(await request.json());

    if (!env.GEMINI_API_KEY) {
      return Response.json(fallbackModeration('Gemini no esta configurado; requiere revision humana.'));
    }

    const prompt = `${instruction}

Tipo: ${body.type}
Categoria: ${body.category}
Grupo o area: ${body.group ?? ''}
Titulo: ${body.title}
Descripcion: ${body.description}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1
          }
        })
      }
    );

    if (!response.ok) {
      return Response.json(fallbackModeration('Gemini no respondio; requiere revision humana.'));
    }

    const data = (await response.json()) as any;
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const parsed = aiModerationSchema.parse(JSON.parse(text));
    return Response.json(parsed);
  } catch (error) {
    if (error instanceof Response) return error;
    return new Response('Unable to preflight report.', { status: 500 });
  }
};
