import type { PropPlan } from '../types';
import { classifyPlanModality, parsePayoutSummary } from './payout';

export interface CommonRuleItem {
  title: string;
  kind: 'eliminacao' | 'aprovacao' | 'operacional';
  description: string;
}

export type PhaseStageKey = 'avaliacao' | 'simulador_remunerado' | 'conta_real';
export type PhaseVerificationStatus = 'confirmado' | 'parcial' | 'confirmar_termo';
export type DailyLossConsequence = 'nao_ha' | 'bloqueia_dia' | 'elimina' | 'termo_individual';

export interface FirmPhaseRule {
  stage: PhaseStageKey;
  name: string;
  environment: string;
  dailyLoss: string;
  dailyLossConsequence: DailyLossConsequence;
  maxLoss: string;
  contracts: string;
  consistency: string;
  minDaysAndCycle: string;
  payoutAndWithdraw: string;
  verification: PhaseVerificationStatus;
  sourceNote: string;
}

export interface FirmOfficialSource {
  label: string;
  url: string;
}

export interface FirmRuleProfile {
  firm: string;
  rulesUrl: string;
  auditedAt: string;
  dailyLossVariesByPhase: boolean;
  phaseSummaryHeadline: string;
  basePayout: string;
  payoutException: string;
  drawdownDefault: string;
  closeTime: string;
  platformRule: string;
  inactivityRule: string;
  activationDeadline: string;
  maxAccountsPerCpf: string;
  taxNote: string;
  prohibitions: string[];
  sources: FirmOfficialSource[];
  phases: FirmPhaseRule[];
  toApprove: string[];
  toEliminate: string[];
  keyTraps: string[];
}

export const COMMON_FIRM_RULES: CommonRuleItem[] = [
  {
    title: 'Estourar Drawdown / Stop Máx.',
    kind: 'eliminacao',
    description:
      'Atingir o limite máximo de perda (estático, EOD ou trailing) encerra a avaliação ou a conta financiada imediatamente.',
  },
  {
    title: 'Stop diário muda conforme a fase',
    kind: 'operacional',
    description:
      'Em várias mesas não há perda diária na Avaliação, mas ela passa a valer (20% a 25% do DD) no Simulador Remunerado ou na Conta Real.',
  },
  {
    title: 'Atraso ou não pagamento da plataforma',
    kind: 'eliminacao',
    description:
      'Não renovar a mensalidade do Profit/BlackArrow dentro do prazo suspende o acesso e pode cancelar a conta mesmo estando positivo.',
  },
  {
    title: 'Overnight / Swing proibido',
    kind: 'eliminacao',
    description:
      'Operações devem ser zeradas no mesmo pregão (entre 17h00 e 17h45, conforme a mesa). Dormir posicionado gera eliminação ou zeragem compulsória.',
  },
  {
    title: 'Conta pessoal e intransferível',
    kind: 'eliminacao',
    description:
      'Proibido operar conta de terceiros, compartilhar login ou usar copy trade / robôs não autorizados pelo regulamento.',
  },
  {
    title: 'Inatividade e janela de saque',
    kind: 'aprovacao',
    description:
      'Ficar de 5 a 30 dias sem operar pode cancelar a conta. Mesmo após bater a meta, há ciclos mínimos, consistência e datas fixas de saque.',
  },
];

export const ZERO7_CONTRACTS_BY_ID: Record<string, { total: number; win: number; wdo: number }> = {
  'zero7-trainee': { total: 8, win: 5, wdo: 3 },
  'zero7-junior': { total: 16, win: 10, wdo: 6 },
  'zero7-pleno': { total: 40, win: 25, wdo: 15 },
  'zero7-senior': { total: 80, win: 50, wdo: 30 },
  'zero7-expert': { total: 120, win: 75, wdo: 45 },
  'zero7-master': { total: 160, win: 100, wdo: 60 },
};

export function getPlanContractBreakdown(
  plan: Pick<PropPlan, 'id' | 'firm' | 'maxContracts'>,
): string {
  const z = ZERO7_CONTRACTS_BY_ID[plan.id];
  if (z) return `${z.total} ct (${z.win} WIN / ${z.wdo} WDO)`;
  return `${plan.maxContracts} ct`;
}

export const FIRM_RULE_PROFILES: FirmRuleProfile[] = [
  {
    firm: 'Zero7',
    rulesUrl: 'https://zero7.com.br/regulamento',
    auditedAt: '2026-12-29',
    dailyLossVariesByPhase: true,
    phaseSummaryHeadline:
      'Avaliação e Incubadora têm perda diária fixa que bloqueia o dia (sem eliminar); na Conta Real o limite diário segue o termo individual e a margem construída.',
    basePayout: '100% em conta real (conforme linha)',
    payoutException: 'Profit/BlackArrow grátis 30d nas campanhas elegíveis — confirmar renovação',
    drawdownDefault: 'Estático (perda máxima do plano)',
    closeTime: '17:45',
    platformRule: 'Dados (CPF/e-mail) da Zero7 devem bater exatamente com os da plataforma (Profit / BlackArrow).',
    inactivityRule: 'Se o prazo do ciclo expirar sem bater a meta, há eliminação automática; na Incubadora exige mín. 10 pregões por ciclo de 30d.',
    activationDeadline: 'Até 90 dias após a compra para ativar na Área do Trader (confirmar se houver prazo promocional menor).',
    maxAccountsPerCpf: 'Máx. 3 contas ativas simultâneas por CPF',
    taxNote: 'Confirmar retenções/encargos da conta real no contrato individual antes da migração.',
    prohibitions: [
      'Ordens em leilão',
      'Compartilhar login ou conta gerida por terceiros',
      'Ultrapassar limite separado de WIN ou WDO',
      'Manter mais de 3 contas ativas no mesmo CPF',
    ],
    sources: [
      { label: 'Regulamento Zero7', url: 'https://zero7.com.br/regulamento' },
      { label: 'Site oficial Zero7', url: 'https://zero7.com.br' },
    ],
    phases: [
      {
        stage: 'avaliacao',
        name: 'Fase 1 · Avaliação / Desafio',
        environment: 'Simulado (BlackArrow / Profit)',
        dailyLoss: 'R$ 247 (Trainee) a R$ 4.997 (Master) — ~25% do DD. Bloqueia o dia; NÃO elimina.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Estática (R$ 997 a R$ 19.997). Atingir elimina automaticamente.',
        contracts: 'Separado por ativo — Trainee: 8 total (5 WIN / 3 WDO) até Master: 160 (100 WIN / 60 WDO).',
        consistency: 'Confirmar no edital vigente do plano se há regra de consistência já na Avaliação.',
        minDaysAndCycle: 'Ativação em até 90 dias corridos após a compra na Área do Trader.',
        payoutAndWithdraw: 'Sem saque nesta fase (etapa de aprovação e construção inicial).',
        verification: 'confirmado',
        sourceNote: 'Tabela de contratos, perda diária e bloqueio diário sem eliminação confirmados em zero7.com.br.',
      },
      {
        stage: 'simulador_remunerado',
        name: 'Fase 2 · Incubadora (ciclos de 30d)',
        environment: 'Simulado de transição (formação de margem)',
        dailyLoss: 'Mesma lógica da Avaliação: atingir bloqueia o pregão do dia; NÃO elimina automaticamente.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Estática (perda máxima do plano). Atingir elimina da Incubadora. Perda mensal carrega p/ o próximo ciclo.',
        contracts: 'Mantém limites do plano contratado (WIN/WDO separados).',
        consistency: 'Regra dos 50%: pregões com lucro ≥ 50% do resultado final do ciclo são desconsiderados.',
        minDaysAndCycle: 'Ciclos de 30 dias corridos · obrigatório operar mín. 10 pregões por ciclo.',
        payoutAndWithdraw: 'Ciclo positivo zera no próximo (não acumula como margem de segurança); ciclo negativo carrega prejuízo.',
        verification: 'confirmado',
        sourceNote: 'Ciclo de 30d, mín. 10 pregões, regra dos 50% e carregamento de perda confirmados em zero7.com.br.',
      },
      {
        stage: 'conta_real',
        name: 'Fase 3 · Conta Real',
        environment: 'Mercado real (estrutura da mesa)',
        dailyLoss: 'Definido conforme margem construída e termo individual do plano — pode diferir das fases simuladas.',
        dailyLossConsequence: 'termo_individual',
        maxLoss: 'Atrelada à margem construída para a conta real (ex.: R$ 997 Trainee a R$ 19.997 Master).',
        contracts: 'Conforme enquadramento e progressão do plano em conta real.',
        consistency: 'Confirmar no termo individual se permanece alguma trava de consistência ou escala.',
        minDaysAndCycle: 'Conforme termo vigente da conta real.',
        payoutAndWithdraw: 'Até 100% dos lucros. Solicitar no último dia útil do mês; pagamento até o 5º dia útil do mês seguinte.',
        verification: 'confirmar_termo',
        sourceNote: 'Janela de saque confirmada; valor exato da perda diária em conta real depende do termo individual.',
      },
    ],
    toApprove: [
      'Atingir a meta de aprovação respeitando limites separados de WIN e WDO.',
      'Na Incubadora, cumprir mín. 10 pregões por ciclo de 30 dias e a regra dos 50%.',
      'Ativar a conta em até 90 dias após a compra.',
    ],
    toEliminate: [
      'Atingir a perda máxima total (drawdown) na Avaliação ou na Incubadora.',
      'Deixar o prazo do ciclo expirar sem bater a meta exigida.',
      'Exceder o limite de 3 contas ativas por CPF ou operar em leilão / por terceiros.',
    ],
    keyTraps: [
      'Limite diário bloqueia o pregão sem eliminar na Avaliação/Incubadora — mas na Conta Real pode ser ajustado pelo termo individual.',
      'Contratos são separados entre WIN, WDO e total (ex.: Pleno = 40 total · 25 WIN / 15 WDO).',
      'Na Incubadora, ciclo positivo zera ao virar o mês, mas ciclo negativo carrega a perda para compensar no próximo.',
      'Saque em conta real só pode ser pedido no último dia útil do mês (pago até o 5º dia útil seguinte).',
    ],
  },
  {
    firm: 'LVL Trading',
    rulesUrl: 'https://lvltrading.com.br/regulamento/avaliacao',
    auditedAt: '2026-12-29',
    dailyLossVariesByPhase: true,
    phaseSummaryHeadline:
      'Sem perda diária na Avaliação → passa a 25% do DD no Simulador Remunerado → termo individual na Conta Real.',
    basePayout: '90% (regra padrão)',
    payoutException: 'Exceção promocional: 100% nos 3 primeiros meses',
    drawdownDefault: 'Estático (sem drawdown progressivo nas fases iniciais)',
    closeTime: '17:45',
    platformRule: 'Renovação mensal da plataforma obrigatória; atraso pode cancelar a conta mesmo positiva.',
    inactivityRule: '5 dias úteis consecutivos sem operações válidas podem cancelar o plano e a plataforma.',
    activationDeadline: 'Confirmar prazo pós-compra no regulamento vigente da modalidade.',
    maxAccountsPerCpf: 'Confirmar no regulamento oficial',
    taxNote: 'Confirmar retenções e emissão fiscal no Termo do Trader Aprovado.',
    prohibitions: [
      'Dormir posicionado (após 17:45)',
      'Inatividade por 5 dias úteis seguidos',
      'Violação da trava de consistência do Simulador Remunerado',
    ],
    sources: [
      { label: 'Regulamento Avaliação', url: 'https://lvltrading.com.br/regulamento/avaliacao' },
      { label: 'Regulamento FastTrack', url: 'https://lvltrading.com.br/regulamento/fasttrack' },
    ],
    phases: [
      {
        stage: 'avaliacao',
        name: 'Fase 1 · Avaliação (Tradicional)',
        environment: 'Simulado (Profit) — FastTrack pula esta etapa',
        dailyLoss: 'Não há limite de perda diária separado (apenas a perda máxima total do plano).',
        dailyLossConsequence: 'nao_ha',
        maxLoss: 'Fixa (sem drawdown dinâmico/progressivo nas fases iniciais). Atingir elimina.',
        contracts: 'Start 10 ct até Legend 150 ct (FastTrack Absolute 275 ct).',
        consistency: 'Sem trava de concentração de 20%/35% na Avaliação tradicional (confirmar exceções).',
        minDaysAndCycle: 'Sem prazo, 30 dias ou 60 dias (conforme plano). Inatividade máx.: 5 dias úteis.',
        payoutAndWithdraw: 'Sem saque nesta fase.',
        verification: 'confirmado',
        sourceNote: 'Ausência de perda diária na Avaliação e inatividade de 5 dias úteis confirmadas em lvltrading.com.br.',
      },
      {
        stage: 'simulador_remunerado',
        name: 'Fase 2 · Simulador Remunerado (3 meses)',
        environment: 'Simulado com cotações reais e repasse financeiro',
        dailyLoss: 'PASSA A VALER: 25% da perda máxima total (considera posição aberta/flutuante; bloqueia até o próximo pregão).',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Perda máxima do plano. Considera equity em tempo real; atingir elimina.',
        contracts: 'Mantém teto do plano contratado.',
        consistency: '35% nos planos com avaliação · 20% nos planos FastTrack (teto de lucro de um único dia no mês).',
        minDaysAndCycle: 'Duração inicial de 3 meses corridos · mín. 10 dias positivos válidos por ciclo.',
        payoutAndWithdraw: '100% nos 3 primeiros meses (exceção) · 90% padrão depois. Ciclos mensais.',
        verification: 'confirmado',
        sourceNote: 'Perda diária de 25%, consistência 35%/20% e 10 dias positivos confirmados em lvltrading.com.br.',
      },
      {
        stage: 'conta_real',
        name: 'Fase 3 · Conta em Mercado Real',
        environment: 'Mercado real (pós-análise institucional)',
        dailyLoss: 'Definido individualmente no Termo do Trader Aprovado.',
        dailyLossConsequence: 'termo_individual',
        maxLoss: 'Definido no Termo do Trader Aprovado.',
        contracts: 'Conforme aprovação institucional e termo individual.',
        consistency: 'Regras de concentração diária do simulador deixam de existir após aprovação institucional.',
        minDaysAndCycle: 'Conforme Termo do Trader Aprovado.',
        payoutAndWithdraw: '90% padrão (após os 3 meses iniciais de 100%).',
        verification: 'confirmar_termo',
        sourceNote: 'Limites exatos de perda diária em conta real ficam no Termo individual.',
      },
    ],
    toApprove: [
      'Atingir a meta do plano dentro do prazo da modalidade escolhida.',
      'No Simulador Remunerado (3 meses), cumprir mín. 10 dias positivos válidos/ciclo e consistência (35% ou 20% no FastTrack).',
    ],
    toEliminate: [
      'Atingir o drawdown / perda máxima total do plano.',
      'No FastTrack, não comprovar lucratividade dentro dos 3 meses iniciais.',
      'Ficar 5 dias úteis consecutivos sem operar ou atrasar a plataforma.',
    ],
    keyTraps: [
      'A perda diária muda drasticamente: zero na Avaliação → 25% do DD no Simulador Remunerado (conta lucro/prejuízo aberto!).',
      'FastTrack tem consistência mais rígida (20%/dia no mês) contra 35%/dia nos planos com avaliação.',
      '100% de repasse é exceção por 3 meses — o padrão real é 90%.',
    ],
  },
  {
    firm: 'MIDE',
    rulesUrl: 'https://grupomide.com.br/termo-active',
    auditedAt: '2026-12-29',
    dailyLossVariesByPhase: true,
    phaseSummaryHeadline:
      'Exame sem stop diário rígido → Simulador Remunerado e Mesa Real aplicam stop diário (~20% a 25% da margem) + desconto de 20% de IR desde o 1º mês.',
    basePayout: '~80% padrão fora do clube (após IR)',
    payoutException: 'WeClub pode elevar repasse até 95%–100% e habilitar saque diário',
    drawdownDefault: 'Estático (linhas Active/Exame/Black/Veloz)',
    closeTime: '17:30',
    platformRule: 'Profit One grátis nos 30 primeiros dias; inadimplência após vencimento bloqueia automaticamente o acesso.',
    inactivityRule: 'Confirmar janela de inatividade específica no termo da linha contratada (Active / Veloz / Black / Exame).',
    activationDeadline: 'Início em até 90 dias nos planos elegíveis (ex.: Active); confirmar por linha.',
    maxAccountsPerCpf: 'Confirmar no termo oficial da linha',
    taxNote: 'Desconto de 20% de IR sobre lucro líquido a partir do 1º mês de repasse (inclusive no simulador remunerado) + emissão de Nota Fiscal.',
    prohibitions: [
      'Overnight após 17:30',
      'Inadimplência na renovação da plataforma',
      'Exceder consistência de 50% (excedente é desconsiderado)',
    ],
    sources: [
      { label: 'Termo Active', url: 'https://grupomide.com.br/termo-active' },
      { label: 'Termo Exame', url: 'https://grupomide.com.br/termo-exame' },
      { label: 'Termo Veloz', url: 'https://grupomide.com.br/termo-veloz' },
      { label: 'Termo Black', url: 'https://grupomide.com.br/termo-black' },
    ],
    phases: [
      {
        stage: 'avaliacao',
        name: 'Fase 1 · Exame / Avaliação',
        environment: 'Simulado (Profit)',
        dailyLoss: 'Exame não possui stop diário rígido. Linhas diretas (Veloz / Black Plus) já trazem stop diário (20%–25% do DD).',
        dailyLossConsequence: 'nao_ha',
        maxLoss: 'Estática (drawdown máximo do plano). Atingir encerra o teste.',
        contracts: '4 ct (Active 2) até 70 ct (Exame Pro).',
        consistency: '50% por pregão (excedente acima de 50% da meta é desconsiderado).',
        minDaysAndCycle: '5 dias (Exame / Veloz) · 10 dias (Black). Prazo conforme linha (Sem Prazo / 30d).',
        payoutAndWithdraw: 'Sem saque nesta fase. Active tem taxa de adesão/ativação após aprovação (somada ao preço no app).',
        verification: 'parcial',
        sourceNote: 'Ausência de stop diário no Exame confirmada; linhas Veloz/Black têm stop diário próprio (20%–25%).',
      },
      {
        stage: 'simulador_remunerado',
        name: 'Fase 2 · Simulador Remunerado (TAKE)',
        environment: 'Simulado remunerado até atingir o TAKE',
        dailyLoss: 'STOP DIÁRIO RÍGIDO: ~25% (ou 1/5 = 20%) da margem. Zera a operação e bloqueia até o próximo pregão.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Estática (margem do plano). Atingir elimina.',
        contracts: 'Conforme plano contratado.',
        consistency: '50% (excedentes diários fora do limite podem ser desconsiderados para repasse).',
        minDaysAndCycle: 'Permanece até acumular o TAKE (meta de transição da fase).',
        payoutAndWithdraw: 'IR de 20% descontado sobre lucro líquido desde o 1º mês. Janelas mensais (ou WeClub).',
        verification: 'confirmado',
        sourceNote: 'Stop diário, meta TAKE e desconto de 20% de IR confirmados em grupomide.com.br.',
      },
      {
        stage: 'conta_real',
        name: 'Fase 3 · Mesa Real (execução espelhada)',
        environment: 'Ambiente simulado espelhado (segundo termos legais)',
        dailyLoss: 'Stop Loss Diário ativo (20%–25% conforme plano); excedente bloqueia o pregão.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Conforme margem da linha contratada.',
        contracts: 'Conforme plano e critérios de expansão (ex.: 30% da margem).',
        consistency: 'Manter enquadramento de risco e regras do termo vigente.',
        minDaysAndCycle: 'Saque diário (WeClub) proíbe pedidos na 1ª e última sexta-feira do mês; exige NF quinzenal.',
        payoutAndWithdraw: 'Fora do clube: ~80% líquido. Com WeClub: pode chegar a 95%–100%. Exige Nota Fiscal.',
        verification: 'parcial',
        sourceNote: 'Estrutura espelhada, IR 20% e regras de saque/NF confirmados nos termos oficiais; conferir % exato por linha.',
      },
    ],
    toApprove: [
      'Cumprir mínimo de dias operados (5 dias em Exame/Veloz; 10 dias em Black).',
      'Respeitar consistência de 50% por pregão.',
      'Nas linhas Active, pagar a taxa de ativação após aprovação (já somada ao preço total neste app).',
    ],
    toEliminate: [
      'Atingir o drawdown total ou violar prazo de 30/60 dias nas linhas com prazo.',
      'Inadimplência na renovação da plataforma após os 30 dias grátis.',
    ],
    keyTraps: [
      'Desconto de 20% de IR incide sobre o lucro líquido desde o 1º mês (inclusive no Simulador Remunerado).',
      'Repasse fora do WeClub costuma ficar em ~80% — anúncios de 95%–100% são condicionados ao clube.',
      'Mesmo a chamada "Mesa Real" opera estruturalmente em ambiente simulado espelhado segundo os termos.',
      'Linhas Active têm taxa de ativação após aprovação (R$ 199 a R$ 1.399).',
    ],
  },
  {
    firm: '5PI',
    rulesUrl: 'https://5pi.com.br/regulamento',
    auditedAt: '2026-12-29',
    dailyLossVariesByPhase: true,
    phaseSummaryHeadline:
      'Atenção à fase intermediária: existe "Conta Real Fase 1" (ainda simulada e SEM saque) antes da Conta Real Definitiva, com MDR ~20%.',
    basePayout: '90% (regra padrão)',
    payoutException: 'Cashback de R$ 250 + Profit One grátis no 1º mês (verificar vigência)',
    drawdownDefault: 'Estático',
    closeTime: '17:30',
    platformRule: 'Profit One grátis no 1º mês nos planos elegíveis; renovação obrigatória nos meses seguintes.',
    inactivityRule: 'Mais de 30 dias sem operar / movimentar sem justificativa pode cancelar a conta.',
    activationDeadline: 'Confirmar prazo pós-compra no PDF oficial da 5PI.',
    maxAccountsPerCpf: 'Confirmar no regulamento oficial',
    taxNote: 'Pagamentos via PIX sujeitos às retenções descritas no contrato vigente.',
    prohibitions: [
      'Copy Trade expressamente proibido (invalida resultados)',
      'Overnight (zeragem compulsória entre 17h00 e 17h30)',
      'Inatividade superior a 30 dias',
    ],
    sources: [
      { label: 'Regulamento 5PI', url: 'https://5pi.com.br/regulamento' },
      { label: 'Site oficial 5PI', url: 'https://5pi.com.br' },
    ],
    phases: [
      {
        stage: 'avaliacao',
        name: 'Fase 1 · Construção de Margem',
        environment: 'Simulado (Nelogica / Profit)',
        dailyLoss: 'Sem stop diário rígido nos Book menores; Book 25k+ têm trava diária de 20% do DD.',
        dailyLossConsequence: 'nao_ha',
        maxLoss: 'Estática (R$ 2.000 a R$ 75.000). Atingir elimina.',
        contracts: '20 ct (Book 2k) até 250 ct (Book 75k).',
        consistency: '50% — nenhum dia isolado pode responder por mais de 50% do lucro total exigido.',
        minDaysAndCycle: 'Mín. 10 dias operados (mesmo nos planos Sem Prazo). Migração solicitada às terças-feiras.',
        payoutAndWithdraw: 'Sem saque nesta fase.',
        verification: 'confirmado',
        sourceNote: 'Mín. 10 dias, consistência 50%, proibição de Copy Trade e pedidos às terças confirmados.',
      },
      {
        stage: 'simulador_remunerado',
        name: 'Fase 2 · Conta Real – Fase 1 (Intermediária)',
        environment: 'Ambiente simulado avançado — SEM SAQUE!',
        dailyLoss: 'MDR (Maximum Daily Risk): ~20% da margem construída / limite contratual.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Conforme margem construída no plano.',
        contracts: 'Conforme plano contratado.',
        consistency: 'Confirmar dias mínimos de validação no PDF oficial atualizado.',
        minDaysAndCycle: 'Etapa de adaptação e validação antes da liberação de repasses.',
        payoutAndWithdraw: 'ATENÇÃO: NÃO há repasse / saque em espécie durante esta fase intermediária.',
        verification: 'parcial',
        sourceNote: 'Ausência de saque na Fase 1 confirmada; conferir número exato de dias e MDR do plano no PDF.',
      },
      {
        stage: 'conta_real',
        name: 'Fase 3 · Conta Real Definitiva',
        environment: 'Mercado real / repasse ativo',
        dailyLoss: 'MDR ~20% da margem construída ou limite fixo estipulado em contrato.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Margem construída do plano.',
        contracts: 'Conforme faixa de capital do plano.',
        consistency: 'Confirmar no PDF se há trava de consistência remanescente no saque.',
        minDaysAndCycle: 'Ciclo mensal de apuração.',
        payoutAndWithdraw: '90% de repasse · pago via PIX até o 5º dia útil do mês subsequente.',
        verification: 'confirmado',
        sourceNote: 'Repasse de 90% e pagamento via PIX até o 5º dia útil confirmados.',
      },
    ],
    toApprove: [
      'Atingir a meta com mínimo de 10 dias operados (mesmo em Sem Prazo).',
      'Respeitar consistência de 50% na Construção de Margem.',
      'Solicitar análise de migração às terças-feiras e concluir a Fase 1 intermediária.',
    ],
    toEliminate: [
      'Atingir o drawdown total ou violar o MDR diário (20% em Book 25k+ e nas fases reais).',
      'Usar Copy Trade (expressamente proibido) ou manter posição overnight após 17h00–17h30.',
      'Inatividade superior a 30 dias sem justificativa.',
    ],
    keyTraps: [
      'A "Conta Real – Fase 1" ainda é simulada e NÃO paga saque — você só recebe na Conta Real Definitiva.',
      'Mínimo obrigatório de 10 dias operados mesmo nos planos Sem Prazo.',
      'Copy Trade é proibido e invalida os resultados obtidos.',
      'Pedidos de migração/análise só ocorrem às terças-feiras.',
    ],
  },
  {
    firm: 'Euroinvest',
    rulesUrl: 'https://euroinvest.com.br/regulamento/',
    auditedAt: '2026-12-29',
    dailyLossVariesByPhase: true,
    phaseSummaryHeadline:
      'Sem perda diária na Avaliação → passa a 25% do limite total no Simulador Remunerado e na Conta Patrocinada. Eliminação ocorre ao atingir 95% da perda total.',
    basePayout: '85% (regra padrão)',
    payoutException: 'Opcional até 95% mediante contratação de adicional pago',
    drawdownDefault: 'Estático (sem trailing drawdown; corte automático em 95%)',
    closeTime: '17:45',
    platformRule: 'Manter a plataforma ativa na conta patrocinada; Rocket/Profit One grátis em campanhas elegíveis.',
    inactivityRule: '5 pregões consecutivos sem operar cancelam a conta às 16h do 5º dia (reativação possível em até 7 dias corridos com taxa).',
    activationDeadline: 'Confirmar prazo pós-compra no regulamento oficial.',
    maxAccountsPerCpf: 'Confirmar no regulamento oficial',
    taxNote: 'Confirmar retenções contratuais e incidência de impostos no fechamento mensal.',
    prohibitions: [
      'Overnight após 17:45',
      'Inatividade de 5 pregões consecutivos (cancela às 16h do 5º dia)',
      'Atingir 95% do limite de perda total',
    ],
    sources: [
      { label: 'Regulamento Euroinvest', url: 'https://euroinvest.com.br/regulamento/' },
      { label: 'Site oficial Euroinvest', url: 'https://euroinvest.com.br' },
    ],
    phases: [
      {
        stage: 'avaliacao',
        name: 'Fase 1 · Avaliação (Tradicional)',
        environment: 'Simulado — Europass pula esta etapa',
        dailyLoss: 'Sem limite de perda diária na Avaliação (apenas o limite de perda total fixo).',
        dailyLossConsequence: 'nao_ha',
        maxLoss: 'Fixa (sem trailing). ATENÇÃO: corte automático e eliminação ocorrem ao atingir 95% do limite total.',
        contracts: '5 ct (Lite) até 95 ct (Premium).',
        consistency: 'Mín. 5 dias positivos (não consecutivos). Lucro > 50% da meta em 1 dia não elimina, mas o excedente é desconsiderado.',
        minDaysAndCycle: 'Prazo ilimitado na Avaliação. Inatividade máx.: 5 pregões consecutivos.',
        payoutAndWithdraw: 'Sem saque nesta fase.',
        verification: 'confirmado',
        sourceNote: 'Ausência de stop diário na avaliação, corte de 95% e inatividade de 5 pregões confirmados em euroinvest.com.br.',
      },
      {
        stage: 'simulador_remunerado',
        name: 'Fase 2 · Simulador Remunerado / Europass',
        environment: 'Simulado remunerado (transição ou entrada direta Europass)',
        dailyLoss: 'PASSA A VALER: 25% do limite de perda total. Atingiu, bloqueia no dia e libera no pregão seguinte.',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Fixa (corte automático em 95% do limite total).',
        contracts: 'Europass: 5 a 30 ct conforme plano.',
        consistency: 'Exige frequência mínima de pregões no mês para elegibilidade aos repasses.',
        minDaysAndCycle: 'Europass: prazo ilimitado, exige bater gatilho (R$ 1.500 a R$ 5.500) para liberar saque.',
        payoutAndWithdraw: 'Fechamento dia 10 · pagamentos entre os dias 11 e 17 do mesmo período.',
        verification: 'confirmado',
        sourceNote: 'Perda diária de 25%, bloqueio diário e calendário de pagamento (dias 11 a 17) confirmados em euroinvest.com.br.',
      },
      {
        stage: 'conta_real',
        name: 'Fase 3 · Conta Patrocinada (Real)',
        environment: 'Capital real da mesa',
        dailyLoss: '25% do limite de perda total do plano (bloqueia no dia e libera no seguinte).',
        dailyLossConsequence: 'bloqueia_dia',
        maxLoss: 'Fixa (corte automático em 95% do limite total).',
        contracts: 'Conforme plano contratado.',
        consistency: 'Manter frequência operacional mensal exigida em regulamento.',
        minDaysAndCycle: 'Ciclo mensal (fechamento dia 10).',
        payoutAndWithdraw: '85% padrão · até 95% com adicional pago. Pagamento entre os dias 11 e 17.',
        verification: 'confirmado',
        sourceNote: 'Perda diária de 25%, split 85% / 95% (adicional) e ciclo dia 10→11–17 confirmados.',
      },
    ],
    toApprove: [
      'Atingir a meta com mínimo de 5 dias positivos (não consecutivos) na Avaliação.',
      'No Europass (direto), atingir o gatilho de lucro (R$ 1.500 a R$ 5.500 conforme plano).',
    ],
    toEliminate: [
      'Atingir 95% do limite de perda total (bloqueio e rescisão sem reembolso e sem aviso prévio).',
      'Ficar 5 pregões consecutivos sem operar (cancela às 16h do 5º dia).',
      'Desrespeitar horário de zeragem (17:45).',
    ],
    keyTraps: [
      'Sem stop diário na Avaliação, mas passa a valer 25% do limite total no Simulador Remunerado e na Conta Patrocinada.',
      'A eliminação acontece em 95% do limite de perda total (margem real efetiva 5% menor que o anunciado).',
      'Inatividade de 5 pregões consecutivos cancela às 16h do 5º dia (reativação paga em até 7 dias corridos).',
      'Repasse padrão é 85% — 95% só com adicional pago.',
    ],
  },
];

export function getFirmRuleProfile(firmName: string): FirmRuleProfile | null {
  const target = firmName.trim().toLowerCase();
  return (
    FIRM_RULE_PROFILES.find((p) => {
      const key = p.firm.toLowerCase();
      return target === key || target.includes(key) || key.includes(target);
    }) ?? null
  );
}

export function getFirmPhaseRule(
  firmName: string,
  stage: PhaseStageKey,
): FirmPhaseRule | null {
  const profile = getFirmRuleProfile(firmName);
  return profile?.phases.find((ph) => ph.stage === stage) ?? null;
}

export function getPlanTraps(plan: PropPlan): string[] {
  const traps: string[] = [];
  const modality = classifyPlanModality(plan);
  const payout = parsePayoutSummary(plan);

  if (plan.firm.toLowerCase().includes('lvl') && modality === 'direto_remunerado') {
    traps.push('FastTrack: prazo de 3 meses para comprovar lucratividade (após isso a conta vence).');
  }
  if (payout.isPromoException && payout.exceptionNote) {
    traps.push(`Repasse real padrão ${payout.basePct}% (${payout.exceptionNote}).`);
  } else if (payout.isConditional && payout.exceptionNote) {
    traps.push(payout.exceptionNote);
  }
  if (plan.ddType === 'Trailing Intradiário') {
    traps.push('Drawdown Trailing Intradiário sobe com lucro aberto na operação.');
  } else if (plan.ddType === 'A Confirmar') {
    traps.push('Confirmar tipo de drawdown (estático, EOD ou trailing) no regulamento.');
  }
  if (plan.maxDays && plan.maxDays > 0 && !(plan.firm.toLowerCase().includes('lvl') && modality === 'direto_remunerado')) {
    traps.push(`Prazo máximo de ${plan.maxDays} dias corridos.`);
  }
  if (plan.minDays && plan.minDays > 0) {
    traps.push(`Mínimo obrigatório de ${plan.minDays} dias operados.`);
  }
  if (plan.dailyStop && plan.dailyStop > 0) {
    traps.push(`Stop diário rígido da mesa: R$ ${Math.round(plan.dailyStop).toLocaleString('pt-BR')}.`);
  }
  if (plan.consistencyRule && !/confirmar/i.test(plan.consistencyRule)) {
    traps.push(`Regra de consistência: ${plan.consistencyRule}.`);
  }
  if (plan.activationFee && plan.activationFee > 0) {
    traps.push(`Taxa de ativação após aprovação: R$ ${Math.round(plan.activationFee).toLocaleString('pt-BR')}.`);
  }

  for (const flag of plan.redFlags ?? []) {
    const clean = flag.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    const isDuplicate = traps.some(
      (t) =>
        t.toLowerCase() === lower ||
        (lower.includes('prazo máximo de') && t.toLowerCase().includes('prazo máximo de')) ||
        (lower.includes('mínimo de') && t.toLowerCase().includes('mínimo obrigatório de')) ||
        (lower.includes('confirmar tipo de drawdown') && t.toLowerCase().includes('confirmar tipo de drawdown')),
    );
    if (!isDuplicate) traps.push(clean);
  }

  return traps;
}

export type RegulationPriceBasis = 'current' | 'full';

export interface RegulationRangeFilter {
  minPrice: number | null;
  maxPrice: number | null;
  minTarget: number | null;
  maxTarget: number | null;
  minLeverage: number | null;
  priceBasis: RegulationPriceBasis;
}

export function getRegulationPlanPrice(
  plan: Pick<PropPlan, 'fee' | 'feeFull' | 'promoExpiresAt' | 'activationFee'>,
  priceBasis: RegulationPriceBasis,
  todayIso?: string,
): {
  effectivePrice: number | null;
  fullPrice: number | null;
  activationFee: number;
  hasPromo: boolean;
} {
  const activationFee =
    typeof plan.activationFee === 'number' &&
    Number.isFinite(plan.activationFee) &&
    plan.activationFee > 0
      ? plan.activationFee
      : 0;
  const currentFee =
    typeof plan.fee === 'number' && Number.isFinite(plan.fee) ? plan.fee : null;
  const baseFullPrice =
    typeof plan.feeFull === 'number' && Number.isFinite(plan.feeFull) && plan.feeFull > 0
      ? plan.feeFull
      : currentFee;
  const isPromoExpired = Boolean(
    todayIso && plan.promoExpiresAt && plan.promoExpiresAt.slice(0, 10) < todayIso.slice(0, 10),
  );
  const activeCurrentBase =
    isPromoExpired && baseFullPrice !== null ? baseFullPrice : (currentFee ?? baseFullPrice);
  const selectedBase = priceBasis === 'full' ? baseFullPrice : activeCurrentBase;
  const effectivePrice = selectedBase !== null ? selectedBase + activationFee : null;
  const fullPrice = baseFullPrice !== null ? baseFullPrice + activationFee : null;
  const hasPromo =
    !isPromoExpired &&
    currentFee !== null &&
    baseFullPrice !== null &&
    currentFee < baseFullPrice - 0.01;
  return { effectivePrice, fullPrice, activationFee, hasPromo };
}

export function getRegulationPlanLeverage(
  plan: Pick<PropPlan, 'drawdown' | 'fee' | 'feeFull' | 'promoExpiresAt' | 'activationFee'>,
  priceBasis: RegulationPriceBasis,
  todayIso?: string,
): number | null {
  const { effectivePrice } = getRegulationPlanPrice(plan, priceBasis, todayIso);
  if (effectivePrice === null || effectivePrice <= 0 || !Number.isFinite(plan.drawdown)) {
    return null;
  }
  return plan.drawdown / effectivePrice;
}

export function matchesRegulationRange(
  plan: Pick<PropPlan, 'fee' | 'feeFull' | 'promoExpiresAt' | 'target' | 'drawdown' | 'activationFee'>,
  range: RegulationRangeFilter,
  todayIso?: string,
): boolean {
  let { minPrice, maxPrice, minTarget, maxTarget } = range;
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }
  if (minTarget !== null && maxTarget !== null && minTarget > maxTarget) {
    [minTarget, maxTarget] = [maxTarget, minTarget];
  }

  if (minTarget !== null && plan.target < minTarget - 0.01) return false;
  if (maxTarget !== null && plan.target > maxTarget + 0.01) return false;

  if (minPrice !== null || maxPrice !== null) {
    const { effectivePrice } = getRegulationPlanPrice(plan, range.priceBasis, todayIso);
    if (effectivePrice === null) return false;
    if (minPrice !== null && effectivePrice < minPrice - 0.01) return false;
    if (maxPrice !== null && effectivePrice > maxPrice + 0.01) return false;
  }

  if (range.minLeverage !== null) {
    const lev = getRegulationPlanLeverage(plan, range.priceBasis, todayIso);
    if (lev === null || lev < range.minLeverage - 0.001) return false;
  }

  return true;
}

const DEFAULT_FIRM_ENTRY_IDS = [
  'lvl-start',
  'mide-active-2',
  '5pi-book-2k-sp',
  'euroinvest-lite',
  'zero7-trainee',
];

export function pickDistinctFirmPlanIds(
  plans: PropPlan[],
  modality: 'all' | 'sem_prazo' | 'prazo_fixo' | 'direto_remunerado',
  maxCount = 5,
): string[] {
  const pool =
    modality === 'all' ? plans : plans.filter((p) => classifyPlanModality(p) === modality);
  if (pool.length === 0) return [];

  const picks: string[] = [];
  const usedFirms = new Set<string>();

  for (const id of DEFAULT_FIRM_ENTRY_IDS) {
    const found = pool.find((p) => p.id === id);
    if (found && !usedFirms.has(found.firm)) {
      picks.push(found.id);
      usedFirms.add(found.firm);
    }
    if (picks.length >= maxCount) return picks;
  }

  // Fill remaining slots with 1 plan per distinct firm (lowest target first)
  const sorted = [...pool].sort((a, b) => {
    const targetDiff = a.target - b.target;
    if (targetDiff !== 0) return targetDiff;
    return (a.fee ?? Number.POSITIVE_INFINITY) - (b.fee ?? Number.POSITIVE_INFINITY);
  });

  for (const p of sorted) {
    if (!usedFirms.has(p.firm)) {
      picks.push(p.id);
      usedFirms.add(p.firm);
    }
    if (picks.length >= maxCount) return picks;
  }

  // If fewer distinct firms match the filter, fill up to maxCount with distinct plans
  if (picks.length < Math.min(maxCount, sorted.length)) {
    for (const p of sorted) {
      if (!picks.includes(p.id)) picks.push(p.id);
      if (picks.length >= maxCount) break;
    }
  }

  return picks;
}
