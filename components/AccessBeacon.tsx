'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';

function BeaconLogic() {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const startTimeRef = useRef<number>(Date.now());
    const lastSentPathRef = useRef<string>('');
    const lastSentTimeRef = useRef<number>(0);

    useEffect(() => {
        // Ignora rotas do painel administrativo e APIs
        if (!pathname || pathname.startsWith('/admin') || pathname.startsWith('/api')) {
            return;
        }

        // Ignora ambiente local (localhost / 127.0.0.1) - não poluir radar de acessos
        if (typeof window !== 'undefined') {
            const h = window.location.hostname;
            if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local') || window.location.port === '3000') {
                return;
            }
        }

        // Ignora se for navegador do administrador (cookie de sessão, flag persistente ou parâmetro restrito)
        if (typeof window !== 'undefined') {
            if (
                localStorage.getItem('franga_is_admin') === 'true' ||
                document.cookie.includes('admin_session=') ||
                document.cookie.includes('franga_is_admin=true')
            ) {
                return;
            }

            if (searchParams?.get('incluirNaoVendaveis') === 'true') {
                try {
                    localStorage.setItem('franga_is_admin', 'true');
                    document.cookie = 'franga_is_admin=true; path=/; max-age=31536000';
                } catch {}
                return;
            }
        }

        // Ignora robôs, scrapers, headless e automações (Puppeteer, Selenium, Playwright, etc.)
        if (typeof navigator !== 'undefined') {
            if (navigator.webdriver) {
                return;
            }
            const ua = navigator.userAgent || '';
            if (/bot|googlebot|crawler|spider|robot|crawling|facebookexternalhit|bingbot|slurp|semrush|ahrefs|lighthouse|headlesschrome|phantomjs|selenium|playwright|puppeteer|inspect|postman|python|curl|wget/i.test(ua)) {
                return;
            }
        }

        const now = Date.now();
        // Evita double-firing do React StrictMode no mesmo segundo
        if (lastSentPathRef.current === pathname && (now - lastSentTimeRef.current) < 2000) {
            return;
        }

        lastSentPathRef.current = pathname;
        lastSentTimeRef.current = now;
        startTimeRef.current = now;

        // 1. Obter ou gerar Visitor ID anônimo persistente
        let visitorId = '';
        try {
            visitorId = localStorage.getItem('franga_visitor_id') || '';
            if (!visitorId) {
                visitorId = 'vis_' + Math.random().toString(36).substring(2, 10);
                localStorage.setItem('franga_visitor_id', visitorId);
            }
        } catch {
            visitorId = 'vis_' + Math.random().toString(36).substring(2, 8);
        }

        // 2. Identificação do Cliente e Chave VIP (via query param, cookie ou localStorage)
        const crmFromUrl = searchParams.get('crm_c') || searchParams.get('c_ref') || searchParams.get('cliente_id');
        let clienteId = crmFromUrl || '';
        let vipToken = searchParams.get('vip') || '';

        try {
            if (crmFromUrl) {
                localStorage.setItem('franga_cliente_id', crmFromUrl);
            } else {
                clienteId = localStorage.getItem('franga_cliente_id') || '';
            }

            if (vipToken) {
                localStorage.setItem('franga_vip_token', vipToken);
            } else {
                const cookieMatch = document.cookie.match(/(?:^|; )franga_vip_token=([^;]+)/);
                vipToken = cookieMatch ? decodeURIComponent(cookieMatch[1]) : (localStorage.getItem('franga_vip_token') || '');
            }
        } catch {
            // Silencioso
        }

        // 3. Capturar parâmetros de campanha
        const utm_source = searchParams.get('utm_source') || '';
        const utm_medium = searchParams.get('utm_medium') || '';
        const utm_campaign = searchParams.get('utm_campaign') || '';
        const cadenciaId = searchParams.get('crm_cadencia') || searchParams.get('cadencia_id') || (utm_source === 'crm_cadencia' ? utm_campaign : null);

        // 4. Capturar cupom promocional da URL (?cupom=XYZ ou ?c=XYZ)
        const cupomFromUrl = searchParams.get('cupom') || searchParams.get('c');
        if (cupomFromUrl) {
            const upperCupom = cupomFromUrl.trim().toUpperCase();
            try {
                const prev = localStorage.getItem('franga_cupom_pendente');
                if (prev !== upperCupom) {
                    localStorage.setItem('franga_cupom_pendente', upperCupom);
                    toast.success(`🎁 Cupom ${upperCupom} ativado! Desconto garantido na sua compra.`, {
                        duration: 6000
                    });
                }
            } catch {
                // Silencioso
            }
        }

        // Se estiver em página de figura (ex: /figura/123)
        const figuraMatch = pathname.match(/\/figura\/([0-9]+)/);
        const figuraId = figuraMatch ? Number(figuraMatch[1]) : null;

        const basePayload = {
            visitorId,
            clienteId: clienteId || null,
            vipToken: vipToken || null,
            pathname,
            referrer: typeof document !== 'undefined' ? document.referrer : '',
            utm_source,
            utm_medium,
            utm_campaign,
            cadenciaId,
            figuraId,
            duracaoSegundos: 0,
            metadados: cupomFromUrl ? { cupom: cupomFromUrl.trim().toUpperCase() } : {}
        };

        const sendBeacon = (data: any) => {
            const bodyStr = JSON.stringify(data);
            if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
                const blob = new Blob([bodyStr], { type: 'application/json' });
                const success = navigator.sendBeacon('/api/analytics/beacon', blob);
                if (success) return;
            }

            fetch('/api/analytics/beacon', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: bodyStr,
                keepalive: true
            }).catch(() => {});
        };

        // Enviar beacon de entrada / transição de rota
        sendBeacon(basePayload);

        // Ao sair ou trocar de página, enviar beacon com duração acumulada
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                const duracao = Math.round((Date.now() - startTimeRef.current) / 1000);
                if (duracao >= 3) {
                    sendBeacon({
                        ...basePayload,
                        duracaoSegundos: duracao
                    });
                }
            }
        };

        const handleVipVerified = (evt: Event) => {
            const detail = (evt as CustomEvent<{ clienteId?: string | null; vipToken?: string | null }>).detail || {};
            if (detail.clienteId) {
                try {
                    localStorage.setItem('franga_cliente_id', detail.clienteId);
                } catch {}
            }
            if (detail.vipToken) {
                try {
                    localStorage.setItem('franga_vip_token', detail.vipToken);
                } catch {}
            }
            if (detail.clienteId || detail.vipToken) {
                sendBeacon({
                    ...basePayload,
                    clienteId: detail.clienteId || basePayload.clienteId,
                    vipToken: detail.vipToken || basePayload.vipToken,
                });
            }
        };

        window.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', handleVisibilityChange);
        window.addEventListener('franga-vip-verified', handleVipVerified);

        return () => {
            window.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handleVisibilityChange);
            window.removeEventListener('franga-vip-verified', handleVipVerified);
        };
    }, [pathname, searchParams]);

    return null;
}

export default function AccessBeacon() {
    return (
        <Suspense fallback={null}>
            <BeaconLogic />
        </Suspense>
    );
}
