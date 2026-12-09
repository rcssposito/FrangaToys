-- Financial ledger for operating expenses, taxes, inventory/equipment purchases, pro-labore, and extra revenue
CREATE TABLE IF NOT EXISTS public.financeiro_lancamentos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    descricao text NOT NULL,
    categoria text NOT NULL,
    tipo_contabil text NOT NULL DEFAULT 'despesa_operacional',
    valor numeric(12,2) NOT NULL CHECK (valor >= 0),
    data_competencia date NOT NULL,
    data_pagamento date,
    status text NOT NULL DEFAULT 'pago',
    recorrente boolean NOT NULL DEFAULT false,
    forma_pagamento text,
    observacao text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_lancamentos_competencia ON public.financeiro_lancamentos (data_competencia);
CREATE INDEX IF NOT EXISTS idx_fin_lancamentos_pagamento ON public.financeiro_lancamentos (data_pagamento);
CREATE INDEX IF NOT EXISTS idx_fin_lancamentos_tipo ON public.financeiro_lancamentos (tipo_contabil);
