import { google } from 'googleapis';
import { supabaseAdmin as supabase } from '@/lib/supabase';

const SPREADSHEET_ID = process.env.GOOGLE_SPREADSHEET_ID || '10HlBpX_9yz85V0zxnItQ61G2kdEAYECP65GwbnEwwew';
const VALID_TABS = ['Anime', 'Games', 'Marvel', 'DC', 'Random'];

/**
 * Cria o cliente autenticado do Google Sheets usando a Service Account
 */
export function getGoogleSheetsClient() {
    const serviceEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!serviceEmail || !privateKey) {
        throw new Error('Credenciais da Service Account do Google não configuradas (GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_PRIVATE_KEY)');
    }

    const auth = new google.auth.JWT({
        email: serviceEmail,
        key: privateKey,
        scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });

    return google.sheets({ version: 'v4', auth });
}

export interface DeleteSheetRowParams {
    id?: number | string | null;
    nome?: string | null;
    codigo?: string | null;
    categoria?: string | null;
}

export interface DeleteSheetRowResult {
    deleted: boolean;
    sheet?: string;
    row?: number;
    error?: string;
}

function normalizeStr(str: string | null | undefined): string {
    return (str || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

/**
 * Remove a linha correspondente a uma figura da planilha Google Sheets.
 * Prioriza a busca infalível pelo 'id' da figura (Coluna D da planilha),
 * com fallback inteligente para 'Figure' / 'Nome' e 'Código'.
 */
export async function deleteFigureRowFromSheets({
    id,
    nome,
    codigo,
    categoria
}: DeleteSheetRowParams): Promise<DeleteSheetRowResult> {
    try {
        const targetId = id !== undefined && id !== null ? String(id).replace(/['"`\s]/g, '') : '';
        const cleanName = normalizeStr(nome);
        const cleanCode = normalizeStr(codigo);

        if (!targetId && !cleanName && !cleanCode) {
            return { deleted: false, error: 'ID, Nome ou Código da figura não informados' };
        }

        const sheets = getGoogleSheetsClient();

        // 1. Obter metadados da planilha para mapear o sheetId numérico de cada aba
        const metaRes = await sheets.spreadsheets.get({
            spreadsheetId: SPREADSHEET_ID,
        });

        const sheetTabs = metaRes.data.sheets || [];
        const tabMap = new Map<string, number>();
        sheetTabs.forEach(s => {
            if (s.properties?.title && typeof s.properties?.sheetId === 'number') {
                tabMap.set(s.properties.title, s.properties.sheetId);
            }
        });

        // 2. Determinar abas para busca (prioriza a categoria da figura)
        let tabsToSearch: string[] = [];
        if (categoria) {
            const matchedTab = VALID_TABS.find(t => t.toLowerCase() === categoria.toLowerCase().trim());
            if (matchedTab && tabMap.has(matchedTab)) {
                tabsToSearch.push(matchedTab);
            }
        }
        // Fallback: busca nas demais abas
        VALID_TABS.forEach(t => {
            if (!tabsToSearch.includes(t) && tabMap.has(t)) {
                tabsToSearch.push(t);
            }
        });

        console.log(`[GoogleSheets] Buscando linha para exclusão. ID: "${targetId}", Nome: "${nome}", Categoria: "${categoria || 'N/A'}" nas abas:`, tabsToSearch);

        // 3. Buscar linha da figura nas abas
        for (const tab of tabsToSearch) {
            const sheetNumericId = tabMap.get(tab);
            if (sheetNumericId === undefined) continue;

            const res = await sheets.spreadsheets.values.get({
                spreadsheetId: SPREADSHEET_ID,
                range: `${tab}!A1:Z`,
            });

            const rows = res.data.values || [];
            if (rows.length <= 1) continue;

            const rawHeaders = (rows[0] || []).map((h: any) => String(h || '').trim());
            const headersLower = rawHeaders.map(h => h.toLowerCase());

            // 3.1 Identificar coluna de ID (prioridade máxima)
            let idColIdx = headersLower.findIndex(h => h === 'id' || h === 'id figura' || h.endsWith(' id'));
            // Na planilha padrão da Franga Toys / Lojinha3D, o ID fica na coluna D (índice 3)
            if (idColIdx === -1 && rawHeaders.length > 3 && headersLower[3] === 'id') {
                idColIdx = 3;
            }

            // 3.2 Identificar coluna de Nome ('Figure' ou 'Nome', padrão coluna B / índice 1)
            let nameColIdx = headersLower.findIndex(h => h === 'figure' || h === 'nome' || h === 'figura');
            if (nameColIdx === -1 && rawHeaders.length > 1) nameColIdx = 1;

            // 3.3 Identificar coluna de Código
            let codeColIdx = headersLower.findIndex(h => h.includes('código') || h.includes('codigo'));

            // 3.4 Percorrer as linhas procurando match
            for (let i = 1; i < rows.length; i++) {
                const row = rows[i] || [];
                const rowIdRaw = idColIdx !== -1 ? String(row[idColIdx] ?? '').replace(/['"`\s]/g, '') : '';
                const rowNameRaw = nameColIdx !== -1 ? normalizeStr(String(row[nameColIdx] ?? '')) : '';
                const rowCodeRaw = codeColIdx !== -1 ? normalizeStr(String(row[codeColIdx] ?? '')) : '';

                // Match 1: Por ID (prioridade absoluta, exato e numérico)
                const isIdMatch = Boolean(targetId && rowIdRaw && rowIdRaw === targetId);

                // Match 2: Por Nome normalizado
                const isNameMatch = Boolean(cleanName && rowNameRaw && rowNameRaw === cleanName);

                // Match 3: Por Código
                const isCodeMatch = Boolean(cleanCode && rowCodeRaw && rowCodeRaw === cleanCode);

                if (isIdMatch || isNameMatch || isCodeMatch) {
                    const rowNumber = i + 1; // 1-indexed para humanos
                    const matchReason = isIdMatch ? `ID (${targetId})` : isNameMatch ? `Nome (${nome})` : `Código (${codigo})`;

                    console.log(`[GoogleSheets] Linha encontrada pelo ${matchReason} na aba "${tab}", Linha ${rowNumber}. Executando exclusão...`);

                    // 4. Executa a exclusão da linha via batchUpdate (deleteDimension)
                    await sheets.spreadsheets.batchUpdate({
                        spreadsheetId: SPREADSHEET_ID,
                        requestBody: {
                            requests: [
                                {
                                    deleteDimension: {
                                        range: {
                                            sheetId: sheetNumericId,
                                            dimension: 'ROWS',
                                            startIndex: i,     // 0-indexed inclusivo
                                            endIndex: i + 1,   // 0-indexed exclusivo
                                        }
                                    }
                                }
                            ]
                        }
                    });

                    console.log(`[GoogleSheets] ✅ Linha ${rowNumber} excluída com sucesso na aba "${tab}"!`);
                    return {
                        deleted: true,
                        sheet: tab,
                        row: rowNumber,
                    };
                }
            }
        }

        console.warn(`[GoogleSheets] ⚠️ Nenhuma linha encontrada para ID: "${targetId}", Nome: "${nome}" em nenhuma aba.`);
        return {
            deleted: false,
            error: 'Figura não encontrada no Google Sheets',
        };
    } catch (err: any) {
        console.error('[GoogleSheets] Falha na exclusão da linha:', err);
        return {
            deleted: false,
            error: err.message || 'Erro de comunicação com o Google Sheets',
        };
    }
}

export interface MirrorCatalogResult {
    success: boolean;
    totalFigures: number;
    byTab: Record<string, number>;
    deletedEmptyTab: boolean;
    unmergedCount: number;
    durationMs: number;
}

/**
 * Espelho unidirecional Supabase -> Google Sheets (Lojinha3D).
 * Mantém a planilha higienizada (sem merges em Series, com formatação condicional suave
 * e dropdown oficial de Studios) para servir como guia visual de consulta.
 */
export async function mirrorCatalogToSheets(): Promise<MirrorCatalogResult> {
    const startMs = Date.now();
    const sheets = getGoogleSheetsClient();

    // 1. Buscar todas as figuras (id > 0) paginadas + estúdios oficiais
    const allFigures: any[] = [];
    let from = 0;
    const step = 1000;
    while (true) {
        const { data, error } = await supabase
            .from('figuras')
            .select(`
                id,
                nome,
                imagem_url,
                series (
                    nome,
                    categorias ( nome )
                ),
                studios ( nome )
            `)
            .gt('id', 0)
            .order('id', { ascending: true })
            .range(from, from + step - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;
        allFigures.push(...data);
        if (data.length < step) break;
        from += step;
    }

    const { data: studiosRows, error: studiosErr } = await supabase
        .from('studios')
        .select('nome')
        .neq('id', 0)
        .not('nome', 'is', null)
        .order('nome', { ascending: true });

    if (studiosErr) throw studiosErr;

    const officialStudios = Array.from(
        new Set(
            (studiosRows || [])
                .map((s: any) => String(s.nome || '').trim())
                .filter(Boolean)
        )
    ).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

    // 2. Agrupar linhas por aba válida
    const rowsByTab: Record<string, Array<[string, string, string, number, string]>> = {
        Anime: [],
        Games: [],
        Marvel: [],
        DC: [],
        Random: [],
    };

    for (const fig of allFigures) {
        const serieObj = Array.isArray(fig.series) ? fig.series[0] : fig.series;
        const catObj = Array.isArray(serieObj?.categorias) ? serieObj.categorias[0] : serieObj?.categorias;
        const studioObj = Array.isArray(fig.studios) ? fig.studios[0] : fig.studios;

        const rawCat = String(catObj?.nome || 'Random').trim();
        const targetTab = VALID_TABS.find((t) => t.toLowerCase() === rawCat.toLowerCase()) || 'Random';

        const serieName = String(serieObj?.nome || '').trim();
        const figureName = String(fig.nome || '').trim();
        const imageUrl = String(fig.imagem_url || '').trim();
        const studioName = String(studioObj?.nome || '').trim();

        if (!figureName) continue;
        rowsByTab[targetTab].push([serieName, figureName, imageUrl, Number(fig.id), studioName]);
    }

    for (const tab of VALID_TABS) {
        rowsByTab[tab].sort((a, b) => {
            const cmpSerie = a[0].toLowerCase().localeCompare(b[0].toLowerCase());
            if (cmpSerie !== 0) return cmpSerie;
            return a[1].toLowerCase().localeCompare(b[1].toLowerCase());
        });
    }

    // 3. Ler metadados estruturais da planilha
    const metaRes = await sheets.spreadsheets.get({
        spreadsheetId: SPREADSHEET_ID,
        includeGridData: false,
    });

    const sheetList = metaRes.data.sheets || [];
    const prepRequests: any[] = [];
    const postRequests: any[] = [];
    let deletedEmptyTab = false;
    let unmergedCount = 0;

    // Remover aba vazia legada se existir
    const emptyCatalogTab = sheetList.find(
        (s) => (s.properties?.title || '').trim() === 'Catálogo de Figures 3D'
    );
    if (emptyCatalogTab && typeof emptyCatalogTab.properties?.sheetId === 'number') {
        prepRequests.push({
            deleteSheet: { sheetId: emptyCatalogTab.properties.sheetId },
        });
        deletedEmptyTab = true;
    }

    for (const tab of VALID_TABS) {
        const sheetObj = sheetList.find((s) => s.properties?.title === tab);
        const sheetId = sheetObj?.properties?.sheetId;
        if (typeof sheetId !== 'number') continue;

        const targetRowCount = Math.max(rowsByTab[tab].length + 1, 2);
        const currentRowCount = sheetObj?.properties?.gridProperties?.rowCount || 1000;
        const merges = sheetObj?.merges || [];

        if (merges.length > 0) {
            unmergedCount += merges.length;
            prepRequests.push({
                unmergeCells: {
                    range: {
                        sheetId,
                        startRowIndex: 0,
                        endRowIndex: Math.max(currentRowCount, targetRowCount),
                        startColumnIndex: 0,
                        endColumnIndex: 5,
                    },
                },
            });
        }

        const existingCondFormats = sheetObj?.conditionalFormats || [];
        for (let idx = existingCondFormats.length - 1; idx >= 0; idx--) {
            prepRequests.push({
                deleteConditionalFormatRule: {
                    sheetId,
                    index: idx,
                },
            });
        }

        prepRequests.push({
            updateSheetProperties: {
                properties: {
                    sheetId,
                    gridProperties: {
                        rowCount: targetRowCount,
                        columnCount: 5,
                        frozenRowCount: 1,
                    },
                },
                fields: 'gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount',
            },
        });

        // Formatação condicional suave para Series repetidas em linhas consecutivas
        postRequests.push({
            addConditionalFormatRule: {
                rule: {
                    ranges: [
                        {
                            sheetId,
                            startRowIndex: 1,
                            endRowIndex: targetRowCount,
                            startColumnIndex: 0,
                            endColumnIndex: 1,
                        },
                    ],
                    booleanRule: {
                        condition: {
                            type: 'CUSTOM_FORMULA',
                            values: [{ userEnteredValue: '=(A2=A1)*(A2<>"")>0' }],
                        },
                        format: {
                            textFormat: {
                                foregroundColor: { red: 0.62, green: 0.64, blue: 0.69 },
                            },
                        },
                    },
                },
                index: 0,
            },
        });

        if (officialStudios.length > 0) {
            postRequests.push({
                setDataValidation: {
                    range: {
                        sheetId,
                        startRowIndex: 1,
                        endRowIndex: targetRowCount,
                        startColumnIndex: 4,
                        endColumnIndex: 5,
                    },
                    rule: {
                        condition: {
                            type: 'ONE_OF_LIST',
                            values: officialStudios.map((name) => ({ userEnteredValue: name })),
                        },
                        showCustomUi: true,
                        strict: false,
                    },
                },
            });
        }
    }

    // 4. Executar preparação estrutural (unmerge, limpar regras antigas, ajustar dimensões)
    if (prepRequests.length > 0) {
        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: SPREADSHEET_ID,
            requestBody: { requests: prepRequests },
        });
    }

    // 5. Limpar valores anteriores e gravar todas as 5 abas em 1 batchUpdate
    await sheets.spreadsheets.values.batchClear({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
            ranges: VALID_TABS.map((t) => `${t}!A1:E`),
        },
    });

    await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
            valueInputOption: 'RAW',
            data: VALID_TABS.map((tab) => ({
                range: `${tab}!A1:E${rowsByTab[tab].length + 1}`,
                values: [
                    ['Series', 'Figure', 'Imagem', 'id', 'Studio'],
                    ...rowsByTab[tab],
                ],
            })),
        },
    });

    // 6. Aplicar formatação condicional suave e dropdown de estúdios
    if (postRequests.length > 0) {
        await sheets.spreadsheets.batchUpdate({
            spreadsheetId: SPREADSHEET_ID,
            requestBody: { requests: postRequests },
        });
    }

    const byTab: Record<string, number> = {};
    let totalFigures = 0;
    for (const tab of VALID_TABS) {
        byTab[tab] = rowsByTab[tab].length;
        totalFigures += rowsByTab[tab].length;
    }

    return {
        success: true,
        totalFigures,
        byTab,
        deletedEmptyTab,
        unmergedCount,
        durationMs: Date.now() - startMs,
    };
}
