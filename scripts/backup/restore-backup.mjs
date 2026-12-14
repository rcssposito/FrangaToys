/**
 * Decrypts and verifies (or extracts) an OpenSSL AES-256-CBC PBKDF2-SHA256 (.sql.gz.enc) backup
 * using only Node.js built-in modules, so Windows users don't need OpenSSL installed locally.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function parseArgs(argv) {
    const args = { file: '', out: '', key: '', verifyOnly: false };
    for (let i = 0; i < argv.length; i += 1) {
        const cur = argv[i];
        if (cur === '--file' && argv[i + 1]) {
            args.file = argv[++i];
        } else if (cur === '--out' && argv[i + 1]) {
            args.out = argv[++i];
        } else if (cur === '--key' && argv[i + 1]) {
            args.key = argv[++i];
        } else if (cur === '--verify-only') {
            args.verifyOnly = true;
        }
    }
    return args;
}

function decryptOpenSslAes256Pbkdf2(encryptedBuf, passphrase) {
    if (encryptedBuf.length < 32) {
        throw new Error('Encrypted file is too small to be a valid OpenSSL dump.');
    }

    const header = encryptedBuf.subarray(0, 8).toString('ascii');
    if (header !== 'Salted__') {
        throw new Error('Invalid OpenSSL header (expected Salted__).');
    }

    const salt = encryptedBuf.subarray(8, 16);
    const ciphertext = encryptedBuf.subarray(16);

    const keyAndIv = crypto.pbkdf2Sync(Buffer.from(passphrase, 'utf8'), salt, 100000, 48, 'sha256');
    const key = keyAndIv.subarray(0, 32);
    const iv = keyAndIv.subarray(32, 48);

    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function verifySqlDump(sqlText) {
    const hasHeader = sqlText.includes('PostgreSQL database dump');
    if (!hasHeader) {
        throw new Error('Decrypted SQL does not look like a pg_dump output (missing PostgreSQL database dump header).');
    }

    const createTableMatches = sqlText.match(/CREATE TABLE\s+/g) || [];
    const copyMatches = sqlText.match(/^COPY\s+/gm) || [];
    const sizeKb = (Buffer.byteLength(sqlText, 'utf8') / 1024).toFixed(1);

    return {
        sizeKb,
        createTableCount: createTableMatches.length,
        copyCount: copyMatches.length,
    };
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!args.file) {
        console.error('Usage: node scripts/backup/restore-backup.mjs --file <backup.sql.gz.enc> [--out <restore.sql>] [--verify-only]');
        process.exit(1);
    }

    const passphrase = args.key || process.env.BACKUP_ENCRYPTION_KEY || '';
    if (!passphrase) {
        console.error('Missing encryption key. Set BACKUP_ENCRYPTION_KEY env var or pass --key "<secret>".');
        process.exit(1);
    }

    const filePath = path.resolve(args.file);
    if (!fs.existsSync(filePath)) {
        console.error(`File not found: ${filePath}`);
        process.exit(1);
    }

    const encryptedBuf = fs.readFileSync(filePath);
    const gzippedBuf = decryptOpenSslAes256Pbkdf2(encryptedBuf, passphrase);
    const sqlBuf = zlib.gunzipSync(gzippedBuf);
    const sqlText = sqlBuf.toString('utf8');

    const stats = verifySqlDump(sqlText);
    console.log('Backup integrity OK!');
    console.log(`- SQL size: ${stats.sizeKb} KB`);
    console.log(`- CREATE TABLE statements: ${stats.createTableCount}`);
    console.log(`- COPY data blocks: ${stats.copyCount}`);

    if (!args.verifyOnly && args.out) {
        const outPath = path.resolve(args.out);
        fs.writeFileSync(outPath, sqlBuf);
        console.log(`\nDecrypted SQL written to: ${outPath}`);
        console.log(`To restore into Postgres/Supabase, run:\n  psql "$SUPABASE_DB_URL" -f "${outPath}"`);
    }
}

try {
    main();
} catch (err) {
    console.error(`Restore/Verify failed: ${err.message}`);
    process.exit(1);
}
