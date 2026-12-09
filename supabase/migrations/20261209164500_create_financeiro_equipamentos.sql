-- Equipment registry for automatic monthly depreciation in DRE (non-cash expense)
CREATE TABLE IF NOT EXISTS public.financeiro_equipamentos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nome text NOT NULL,
    categoria text NOT NULL DEFAULT 'Impressora 3D',
    valor_aquisicao numeric(12,2) NOT NULL CHECK (valor_aquisicao >= 0),
    valor_residual numeric(12,2) NOT NULL DEFAULT 0 CHECK (valor_residual >= 0),
    vida_util_meses integer NOT NULL DEFAULT 36 CHECK (vida_util_meses > 0),
    data_aquisicao date NOT NULL,
    ativo boolean NOT NULL DEFAULT true,
    observacao text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_equipamentos_ativo ON public.financeiro_equipamentos (ativo);
