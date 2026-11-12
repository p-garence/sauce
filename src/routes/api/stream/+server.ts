import { requireApiSession } from '$lib/server/auth';
import { client } from '$lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request }) => {
	const session = await requireApiSession(request);

	// Canal unique pour TOUT ce qui concerne cet utilisateur
	const channelName = `events_user_${session.user.id.replace(/-/g, '_')}`;

	let listenConnection: { unlisten: () => Promise<void> } | undefined;
	let keepAliveInterval: ReturnType<typeof setInterval> | undefined;
	let isClosed = false;

	const cleanup = () => {
		if (isClosed) return;
		isClosed = true;
		if (keepAliveInterval) {
			clearInterval(keepAliveInterval);
			keepAliveInterval = undefined;
		}
		if (listenConnection) {
			const conn = listenConnection;
			listenConnection = undefined;
			conn.unlisten().catch((err) => {
				console.error('Erreur lors du unlisten:', err);
			});
		}
	};

	const safeEnqueue = (controller: ReadableStreamDefaultController, chunk: string) => {
		if (isClosed) return;
		try {
			controller.enqueue(chunk);
		} catch {
			cleanup();
		}
	};

	const stream = new ReadableStream({
		async start(controller) {
			// Envoi immédiat d'un commentaire initial pour forcer Node/SvelteKit à flusher
			// les en-têtes HTTP 200 immédiatement (sinon EventSource reste en CONNECTING pendant 25s)
			safeEnqueue(controller, `: connected\n\n`);

			// 1. Abonnement à Postgres
			try {
				listenConnection = await client.listen(channelName, (payload) => {
					safeEnqueue(controller, `data: ${payload}\n\n`);
				});
				if (isClosed && listenConnection) {
					const conn = listenConnection;
					listenConnection = undefined;
					await conn.unlisten().catch(() => {});
					return;
				}
			} catch (err) {
				console.error('Erreur SSE (Postgres Listen):', err);
				cleanup();
				try {
					controller.error(err);
				} catch {
					// Ignorer si déjà fermé
				}
				return;
			}

			// 2. Heartbeat (Ping) toutes les 25 secondes
			keepAliveInterval = setInterval(() => {
				safeEnqueue(controller, `: ping\n\n`);
			}, 25000);

			// 3. Gestion propre de la déconnexion
			request.signal.addEventListener('abort', cleanup);
		},

		// 4. Annulation du flux par le runtime (fermeture d'onglet / navigation / refresh)
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
