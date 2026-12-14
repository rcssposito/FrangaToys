/**
 * One-time local helper to generate a Google OAuth2 refresh token with `drive.file` scope
 * for automated backup uploads. Never writes credentials to disk.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 53682;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

function loadEnvFallback() {
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.resolve(scriptDir, '..', '..', '.env');
    if (!fs.existsSync(envPath)) return {};

    const parsed = {};
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let value = line.slice(eqIdx + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        parsed[key] = value;
    }
    return parsed;
}

async function exchangeCode({ code, clientId, clientSecret }) {
    const body = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(`Token exchange failed (${res.status}): ${JSON.stringify(data)}`);
    }
    return data;
}

function main() {
    const envFallback = loadEnvFallback();
    const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || envFallback.GOOGLE_OAUTH_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET || envFallback.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();

    if (!clientId || !clientSecret) {
        console.error('Missing GOOGLE_OAUTH_CLIENT_ID or GOOGLE_OAUTH_CLIENT_SECRET (check environment or web/.env).');
        process.exit(1);
    }

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', SCOPE);
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');

    const server = http.createServer(async (req, res) => {
        try {
            const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
            if (reqUrl.pathname !== '/callback') {
                res.writeHead(404);
                res.end('Not found');
                return;
            }

            const error = reqUrl.searchParams.get('error');
            const code = reqUrl.searchParams.get('code');
            if (error || !code) {
                res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end(`Authorization failed: ${error || 'missing code'}`);
                console.error(`Authorization failed: ${error || 'missing code'}`);
                server.close();
                return;
            }

            const tokens = await exchangeCode({ code, clientId, clientSecret });
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h2>Autorização concluída!</h2><p>Você já pode fechar esta aba e copiar o refresh token no terminal.</p>');

            console.log('\n=== GOOGLE_DRIVE_REFRESH_TOKEN ===');
            if (tokens.refresh_token) {
                console.log(tokens.refresh_token);
            } else {
                console.log('(No refresh_token returned. Revoke app access at myaccount.google.com/permissions and retry.)');
            }

            if (tokens.refresh_token_expires_in) {
                const days = Math.round(Number(tokens.refresh_token_expires_in) / 86400);
                console.warn(`\nAVISO: Este refresh_token expira em ~${days} dias porque o app OAuth no Google Cloud ainda está em modo "Testing".`);
                console.warn('Para nunca expirar, clique em "PUBLISH APP" (Publicar aplicativo) na Tela de consentimento OAuth do Google Cloud Console.\n');
            }

            server.close();
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Error: ${err.message}`);
            console.error(err);
            server.close();
        }
    });

    server.listen(PORT, '127.0.0.1', () => {
        console.log(`\n1. No Google Cloud Console (Credenciais -> OAuth Client), garanta que esta URI esteja autorizada:\n   ${REDIRECT_URI}\n`);
        console.log('2. Abra a URL abaixo no navegador e autorize o acesso à pasta/arquivos criados pelo app:\n');
        console.log(authUrl.toString());
        console.log('\nAguardando callback em http://127.0.0.1:53682/callback ...');
    });
}

main();
