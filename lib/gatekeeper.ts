import crypto from 'crypto';
import { supabaseAdmin } from './supabase';

export const VIP_COOKIE_NAME = 'franga_vip_token';

/**
 * Verifica se um token VIP é válido.
 * Aceita o segredo mestre ou um token ativo da tabela solicitacoes_acesso.
 */
export async function verifyVipToken(token?: string | null): Promise<{
    valid: boolean;
    nome?: string;
    id?: string;
    whatsapp?: string | null;
    instagram?: string | null;
    email?: string | null;
    token_vip?: string | null;
}> {
    if (!token || typeof token !== 'string') {
        return { valid: false };
    }

    const cleanToken = token.trim();
    const masterSecret = process.env.VIP_MASTER_SECRET || 'frangatoys2026';

    // 1. Chave mestre de contingência
    if (cleanToken === masterSecret) {
        return { valid: true, nome: 'Acesso Mestre', id: 'master' };
    }

    try {
        // 2. Consulta no Supabase
        const { data, error } = await supabaseAdmin
            .from('solicitacoes_acesso')
            .select('id, nome, whatsapp, instagram, email, token_vip, status, token_expira_em')
            .eq('token_vip', cleanToken)
            .eq('status', 'aprovado')
            .maybeSingle();

        if (error || !data) {
            return { valid: false };
        }

        // 3. Validação de expiração (se houver)
        if (data.token_expira_em) {
            const expiraEm = new Date(data.token_expira_em).getTime();
            if (Date.now() > expiraEm) {
                return { valid: false };
            }
        }

        return {
            valid: true,
            nome: data.nome,
            id: data.id,
            whatsapp: data.whatsapp || null,
            instagram: data.instagram || null,
            email: data.email || null,
            token_vip: data.token_vip || cleanToken
        };
    } catch (err) {
        console.error('Erro ao verificar VIP token:', err);
        return { valid: false };
    }
}

/**
 * Localiza ou cria um lead/cliente na tabela `clientes` a partir de um convite VIP aprovado,
 * permitindo que todas as navegações fiquem vinculadas ao nome real no Radar de Telemetria.
 */
export async function resolveOrCreateClienteFromVip(input: {
    nome?: string | null;
    whatsapp?: string | null;
    instagram?: string | null;
    email?: string | null;
}): Promise<{ id: string; nome: string; email?: string | null; telefone?: string | null } | null> {
    const cleanNome = (input.nome || '').trim();
    if (!cleanNome || cleanNome.toLowerCase() === 'acesso mestre') {
        return null;
    }

    const cleanPhone = (input.whatsapp || '').replace(/\D/g, '');
    const cleanInstagram = (input.instagram || '').trim().replace(/^@/, '');
    const cleanEmail = (input.email || '').trim().toLowerCase();

    try {
        let matched: {
            id: string;
            nome: string;
            email?: string | null;
            telefone?: string | null;
            instagram?: string | null;
        } | null = null;

        // 1. Tenta localizar pelo final do WhatsApp (8 últimos dígitos)
        if (cleanPhone.length >= 8) {
            const last8 = cleanPhone.slice(-8);
            const { data: clientsWithPhone } = await supabaseAdmin
                .from('clientes')
                .select('id, nome, email, telefone, instagram')
                .not('telefone', 'is', null);

            matched = (clientsWithPhone || []).find(c => {
                if (!c.telefone) return false;
                const cPhone = c.telefone.replace(/\D/g, '');
                if (cPhone.length < 8) return false;
                return cPhone.endsWith(last8) || cleanPhone.endsWith(cPhone.slice(-8));
            }) || null;
        }

        // 2. Fallback por e-mail
        if (!matched && cleanEmail && cleanEmail.includes('@')) {
            const { data: byEmail } = await supabaseAdmin
                .from('clientes')
                .select('id, nome, email, telefone, instagram')
                .ilike('email', cleanEmail)
                .limit(1)
                .maybeSingle();
            if (byEmail) matched = byEmail;
        }

        if (matched) {
            const patch: Record<string, any> = {};
            if (!matched.instagram && cleanInstagram) patch.instagram = cleanInstagram;
            if (!matched.email && cleanEmail) patch.email = cleanEmail;
            if (Object.keys(patch).length > 0) {
                await supabaseAdmin.from('clientes').update(patch).eq('id', matched.id);
            }
            return {
                id: matched.id,
                nome: matched.nome,
                email: matched.email || cleanEmail || null,
                telefone: matched.telefone || cleanPhone || null,
            };
        }

        // 3. Não encontrado: cria como lead de convite
        const newId = crypto.randomUUID();
        const { data: created, error: insertErr } = await supabaseAdmin
            .from('clientes')
            .insert({
                id: newId,
                nome: cleanNome,
                telefone: cleanPhone || null,
                instagram: cleanInstagram || null,
                email: cleanEmail || null,
                tags: ['Lead Convite'],
                data_cadastro: new Date().toISOString(),
            })
            .select('id, nome, email, telefone')
            .single();

        if (insertErr) {
            console.error('Erro ao criar lead de convite em clientes:', insertErr);
            return null;
        }

        return created;
    } catch (err) {
        console.error('Erro ao resolver/criar cliente VIP:', err);
        return null;
    }
}

/**
 * Retroativamente vincula sessões anônimas anteriores do mesmo visitor_id
 * (ou do mesmo IP real no mesmo dia) ao cliente recém-identificado.
 */
export async function backfillVisitorSessions(
    visitorId: string | null | undefined,
    ip: string | null | undefined,
    clienteId: string,
    email?: string | null
): Promise<void> {
    if (!clienteId) return;

    const patch: Record<string, any> = { cliente_id: clienteId };
    if (email) patch.email = email;

    try {
        if (visitorId && visitorId.trim()) {
            await supabaseAdmin
                .from('crm_acessos_beacon')
                .update(patch)
                .eq('visitor_id', visitorId.trim())
                .is('cliente_id', null);
        }

        const cleanIp = (ip || '').trim();
        if (
            cleanIp &&
            cleanIp !== 'local' &&
            cleanIp !== '127.0.0.1' &&
            cleanIp !== 'IP Desconhecido'
        ) {
            const todayStr = new Date().toISOString().split('T')[0];
            await supabaseAdmin
                .from('crm_acessos_beacon')
                .update(patch)
                .eq('ip', cleanIp)
                .eq('session_date', todayStr)
                .is('cliente_id', null);
        }
    } catch (err) {
        console.error('Erro no backfill de sessões do visitante:', err);
    }
}

/**
 * Verifica se um email possui acesso VIP aprovado.
 * Se o email for do proprietário / administrador, o acesso é liberado instantaneamente.
 */
export async function verifyVipByEmail(email?: string | null): Promise<{ valid: boolean; token?: string; nome?: string; id?: string }> {
    if (!email || typeof email !== 'string') return { valid: false };

    const masterSecret = process.env.VIP_MASTER_SECRET || 'frangatoys2026';

    try {
        // 1. Checa se é o e-mail do proprietário/administrador da Franga Toys
        const { data: adminUser } = await supabaseAdmin
            .from('usuarios')
            .select('id, nome, role, email')
            .ilike('email', email.trim())
            .maybeSingle();

        if (adminUser) {
            return {
                valid: true,
                token: masterSecret,
                nome: adminUser.nome || 'Proprietário Franga Toys',
                id: adminUser.id
            };
        }

        // 2. Checa se é um cliente com solicitação aprovada
        const { data, error } = await supabaseAdmin
            .from('solicitacoes_acesso')
            .select('id, nome, status, token_vip, token_expira_em')
            .ilike('email', email.trim())
            .eq('status', 'aprovado')
            .maybeSingle();

        if (error || !data) return { valid: false };

        if (data.token_expira_em) {
            const expiraEm = new Date(data.token_expira_em).getTime();
            if (Date.now() > expiraEm) return { valid: false };
        }

        return {
            valid: true,
            token: data.token_vip || undefined,
            nome: data.nome,
            id: data.id
        };
    } catch {
        return { valid: false };
    }
}

/**
 * Gera um token VIP criptograficamente aleatório.
 */
export function generateVipToken(): string {
    return 'vip_' + crypto.randomBytes(12).toString('hex');
}

/**
 * Gera assinatura HMAC segura para botões do Telegram (Aprovar / Recusar).
 */
export function generateDecisionSecret(id: string, action: string): string {
    const key = process.env.TELEGRAM_BOT_TOKEN || process.env.SUPABASE_SERVICE_ROLE_KEY || 'franga_gatekeeper_secret';
    return crypto.createHmac('sha256', key).update(`${id}:${action}`).digest('hex').substring(0, 16);
}

