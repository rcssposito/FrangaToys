import { supabaseAdmin as supabase } from './supabase';
import { sendTelegramAlert } from './telegram';

export async function enviarReciboAutomatico(checkoutId: string): Promise<{ success: boolean; message: string }> {
  try {
    // 1. Buscar vendas vinculadas ao checkout
    const { data: sales, error } = await supabase
      .from('vendas')
      .select(`
        id,
        valor_venda_final,
        valor_frete,
        cliente_nome,
        cliente_contato,
        quantidade,
        observacao,
        data_venda,
        metodo_entrega,
        access_token,
        figuras (
          nome,
          pronta_entrega
        )
      `)
      .eq('checkout_id', checkoutId);

    if (error || !sales || sales.length === 0) {
      return { success: false, message: 'Nenhuma venda encontrada para envio do recibo' };
    }

    const firstItem = sales[0];
    const totalFrete = Number(firstItem.valor_frete) || 0;
    const totalItens = sales.reduce((acc, s) => acc + (Number(s.valor_venda_final) || 0), 0);
    const totalGeral = totalItens + totalFrete;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://frangatoys.com.br';
    
    // Links do cliente (rastreio/pagamento e recibo)
    const cleanPhone = (firstItem.cliente_contato || '').replace(/\D/g, '');
    const waPhone = (cleanPhone.length === 10 || cleanPhone.length === 11) ? `55${cleanPhone}` : cleanPhone;
    const trackingIdentifier = firstItem.access_token || cleanPhone;
    const linkRastreio = `${siteUrl}/rastreio/${trackingIdentifier}`;
    const linkRecibo = `${siteUrl}/api/admin/kanban/os/${firstItem.id}`;

    // Previsão de entrega (24h úteis se todos os itens forem pronta entrega; +45 dias caso contrário)
    const isAllProntaEntrega = sales.every(s => {
      const fig = (Array.isArray(s.figuras) ? s.figuras[0] : s.figuras) as any;
      return Boolean(fig?.pronta_entrega);
    });

    let textoPrevisaoEntrega: string;
    let textoRodape: string;

    if (isAllProntaEntrega) {
      textoPrevisaoEntrega = firstItem.metodo_entrega === 'retirada'
        ? '*Previsão de entrega:* Pronta entrega — disponível para retirada em até 24h úteis após a confirmação do pagamento'
        : '*Previsão de entrega:* Pronta entrega — envio em até 24h úteis após a confirmação do pagamento';
      textoRodape = 'Sua peça já está pronta em nosso estoque. Agradecemos a preferência!';
    } else {
      const rawDateStr = firstItem.data_venda ? String(firstItem.data_venda).trim() : '';
      const midnightMatch = rawDateStr.match(/^(\d{4}-\d{2}-\d{2})[T ]00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?)?$/);
      const dataBase = midnightMatch
        ? new Date(`${midnightMatch[1]}T12:00:00Z`)
        : (rawDateStr ? new Date(rawDateStr) : new Date());
      const dataEntrega = new Date(dataBase);
      dataEntrega.setDate(dataEntrega.getDate() + 45);
      const dataEntregaFormatada = dataEntrega.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      textoPrevisaoEntrega = `*Previsão de entrega:* até ${dataEntregaFormatada} (prazo de até 45 dias)`;
      textoRodape = 'Seu pedido já entrou na nossa fila de produção. Agradecemos a preferência!';
    }
    
    // 2. Montar mensagem formatada para envio
    const itemSummary = sales.map(s => {
      const fig = (Array.isArray(s.figuras) ? s.figuras[0] : s.figuras) as any;
      return `• ${s.quantidade}x ${fig?.nome || 'Figura'}`;
    }).join('\n');
    
    const clientePrimeiroNome = firstItem.cliente_nome ? firstItem.cliente_nome.trim().split(' ')[0] : 'Cliente';
    const textoMensagem = `Olá, ${clientePrimeiroNome}! Seu pedido na Franga Toys foi recebido com sucesso! 🐥\n\n` +
      `*Resumo do Pedido #${firstItem.id}:*\n${itemSummary}\n\n` +
      `*Total:* R$ ${totalGeral.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
      `${textoPrevisaoEntrega}\n\n` +
      `Você pode acompanhar o status do seu pedido e o pagamento no seu painel:\n${linkRastreio}\n\n` +
      `Recibo oficial:\n${linkRecibo}\n\n` +
      textoRodape;

    // 3. Notificar o Admin no Telegram com a mensagem pronta para ele encaminhar no WhatsApp do cliente
    const whatsappLink = `https://wa.me/${waPhone}?text=${encodeURIComponent(textoMensagem)}`;
    
    await sendTelegramAlert(
      `📲 *[ENVIO DE RECIBO]*\n\n` +
      `Pedido *#${firstItem.id}* gerado!\n` +
      `Cliente: *${firstItem.cliente_nome}* (${firstItem.cliente_contato})\n\n` +
      `💬 *Mensagem para o cliente:*\n\`\`\`\n${textoMensagem}\n\`\`\`\n` +
      `🔗 [Clique aqui para enviar via WhatsApp](${whatsappLink})`
    );

    console.log(`[Notification Manager] Recibo preparado e notificado no Telegram para o checkout ${checkoutId}`);

    return { success: true, message: 'Recibo gerado e notificado no Telegram' };
  } catch (err: any) {
    console.error('enviarReciboAutomatico error:', err);
    return { success: false, message: err.message || 'Erro interno ao enviar recibo' };
  }
}

export { notificarMudancaStatusKanban } from './kanban-email';
