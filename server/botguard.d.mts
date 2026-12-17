import type { IncomingMessage, ServerResponse } from 'node:http';

export function badRequest(req: IncomingMessage): string | null;
export function createBotGuard(opts?: { enabled?: boolean; key?: Buffer | string; log?: (msg: string) => void }): (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
