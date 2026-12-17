import { NextResponse } from 'next/server';
import { requireRoles } from '@/lib/server-auth';
import { mirrorCatalogToSheets } from '@/lib/google-sheets';

export const dynamic = 'force-dynamic';

export async function POST() {
    try {
        const sessionOrResponse = await requireRoles(['admin']);
        if (sessionOrResponse instanceof NextResponse) return sessionOrResponse;

        const result = await mirrorCatalogToSheets();
        return NextResponse.json(result);
    } catch (err: any) {
        console.error('[MirrorSheets Error]:', err);
        return NextResponse.json(
            { error: err.message || 'Erro ao espelhar catálogo no Google Sheets' },
            { status: 500 }
        );
    }
}
