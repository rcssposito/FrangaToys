/**
 * Uploads an encrypted database backup to Google Drive via OAuth2 and enforces retention (default: 3 newest files).
 * Uses only Node.js built-in modules (Node 22+).
 */

import fs from 'node:fs';
import path from 'node:path';

function requireEnv(name) {
    const val = process.env[name]?.trim();
    if (!val) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return val;
}

async function getAccessToken({ clientId, clientSecret, refreshToken }) {
    const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });

    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error(`OAuth token exchange failed (${res.status}): ${data.error || 'unknown_error'}`);
    }
    return data.access_token;
}

async function uploadResumable({ accessToken, filePath, folderId }) {
    const fileName = path.basename(filePath);
    const fileBuffer = fs.readFileSync(filePath);
    const fileSize = fileBuffer.byteLength;

    const initRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,createdTime',
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': 'application/octet-stream',
                'X-Upload-Content-Length': String(fileSize),
            },
            body: JSON.stringify({
                name: fileName,
                parents: [folderId],
                appProperties: { app: 'frangatoys-backup' },
            }),
        }
    );

    if (!initRes.ok) {
        const text = await initRes.text();
        throw new Error(`Drive upload init failed (${initRes.status}): ${text.slice(0, 300)}`);
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
        throw new Error('Drive resumable upload did not return a Location header.');
    }

    const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(fileSize),
        },
        body: fileBuffer,
    });

    const uploaded = await putRes.json();
    if (!putRes.ok || !uploaded.id) {
        throw new Error(`Drive upload PUT failed (${putRes.status}): ${JSON.stringify(uploaded).slice(0, 300)}`);
    }

    return { uploaded, fileSize };
}

async function enforceRetention({ accessToken, folderId, retentionCount }) {
    const safeFolderId = folderId.replace(/'/g, "\\'");
    const q = `'${safeFolderId}' in parents and trashed = false and name contains 'frangatoys-backup-'`;
    const params = new URLSearchParams({
        q,
        orderBy: 'createdTime desc',
        pageSize: '100',
        fields: 'files(id,name,createdTime,size)',
    });

    const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    const listData = await listRes.json();
    if (!listRes.ok) {
        throw new Error(`Drive list files failed (${listRes.status}): ${JSON.stringify(listData).slice(0, 300)}`);
    }

    const files = listData.files || [];
    const toKeep = files.slice(0, retentionCount);
    const toDelete = files.slice(retentionCount);

    for (const file of toDelete) {
        const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!delRes.ok) {
            const text = await delRes.text();
            throw new Error(`Failed to delete old backup ${file.name} (${delRes.status}): ${text.slice(0, 200)}`);
        }
        console.log(`Deleted expired backup: ${file.name} (${file.id})`);
    }

    return { keptCount: toKeep.length, deletedCount: toDelete.length };
}

function writeGitHubOutputs(outputs) {
    const outPath = process.env.GITHUB_OUTPUT;
    if (!outPath) return;
    const lines = Object.entries(outputs).map(([k, v]) => `${k}=${String(v)}`);
    fs.appendFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
}

async function main() {
    const filePath = process.argv[2];
    if (!filePath) {
        throw new Error('Usage: node scripts/backup/upload-to-drive.mjs <encryptedFilePath>');
    }
    if (!fs.existsSync(filePath)) {
        throw new Error(`Backup file not found: ${filePath}`);
    }

    const clientId = requireEnv('GOOGLE_OAUTH_CLIENT_ID');
    const clientSecret = requireEnv('GOOGLE_OAUTH_CLIENT_SECRET');
    const refreshToken = requireEnv('GOOGLE_DRIVE_REFRESH_TOKEN');
    const folderId = requireEnv('GOOGLE_DRIVE_BACKUP_FOLDER_ID');
    const retentionRaw = Number.parseInt(process.env.BACKUP_RETENTION_COUNT || '3', 10);
    const retentionCount = Number.isFinite(retentionRaw) && retentionRaw > 0 ? retentionRaw : 3;

    const accessToken = await getAccessToken({ clientId, clientSecret, refreshToken });
    const { uploaded, fileSize } = await uploadResumable({ accessToken, filePath, folderId });
    const sizeMb = (fileSize / (1024 * 1024)).toFixed(2);
    console.log(`Uploaded backup: ${uploaded.name} (${sizeMb} MB, id=${uploaded.id})`);

    const { keptCount, deletedCount } = await enforceRetention({ accessToken, folderId, retentionCount });
    console.log(`Retention applied: kept=${keptCount}, deleted=${deletedCount}`);

    writeGitHubOutputs({
        file_id: uploaded.id,
        file_name: uploaded.name,
        size_mb: sizeMb,
        kept_count: keptCount,
        deleted_count: deletedCount,
    });
}

main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
});
