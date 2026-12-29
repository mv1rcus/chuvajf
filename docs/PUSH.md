# Aviso de chuva no celular (Web Push)

O ChuvaJF avisa no celular quando a chuva está chegando em Juiz de Fora. A
pessoa ativa uma vez, no bloco "O alerta chega antes da água" (o mesmo do
WhatsApp e do SMS da Defesa Civil), e passa a receber uma notificação do
ChuvaJF. Não é o alerta oficial da Defesa Civil e o próprio bloco diz isso.

## Como funciona

1. **Inscrição (navegador).** O botão "Ativar aviso de chuva" registra o
   service worker (`/sw.js`), pede permissão de notificação e cria uma
   inscrição Web Push com a chave VAPID pública do site. A inscrição
   (`endpoint`, `p256dh`, `auth`) é gravada em `public.push_inscricoes` pelo
   REST do Supabase com a chave publishable, que só tem permissão de INSERT.
2. **Envio (GitHub Actions).** O workflow `alertas-met.yml` roda a cada 5
   minutos; depois de coletar os sinais ele chama
   `robos/enviar_push.py`, que lê `alertas-v1.json` da branch `dados-alertas`,
   escolhe no máximo **um** evento novo e manda a notificação para todas as
   inscrições ativas usando `pywebpush` com a chave VAPID privada.
3. **Entrega.** O service worker recebe o `push` e mostra a notificação; o
   toque abre o site. Inscrições que o serviço de push devolve como 404/410
   são apagadas na hora.

## O que gera aviso

| Evento | Quando avisa |
| --- | --- |
| `chuva_aproximando` (radar, Cemaden, INPE/CPTEC) | quando o robô de sinais detecta chuva vindo para o centro; no máximo um a cada 30 min |
| `inmet` com cobertura `juiz_de_fora` | quando aparece um aviso novo que cobre JF (amarelo, laranja ou vermelho), sem esperar o cooldown |

Regras de segurança em `robos/enviar_push.py`:

- só evento `ativo: true`, dentro da validade, detectado nas últimas 90 min e
  com a fonte verificada nos últimos 40 min (o mesmo contrato do
  `alertas-v1.json`);
- aviso que só entra em vigor daqui a mais de 2 horas espera;
- cada ID é enviado uma vez só; o estado fica em `push-enviados.json` na branch
  `dados-alertas`, com 7 dias de histórico;
- se a leitura das inscrições falhar, nada é marcado como enviado.

## Banco

As tabelas e as políticas estão em [PUSH.sql](PUSH.sql). Resumo:

- `public.push_inscricoes` — RLS ligada. `anon` só pode inserir (uma linha por
  `endpoint`); não lê, não altera, não apaga. `service_role` faz tudo. Um
  gatilho limita a 400 inscrições por hora para conter abuso.
- `public.push_config` — chave VAPID (pública e privada) e o assunto do envio.
  Só `service_role` lê. A chave privada mora aqui para o workflow não precisar
  de um secret novo do GitHub; a pública também está no `site/index.html`.

## Desligar

- **Uma pessoa:** toca de novo em "Avisos ativos ✓" (desinscreve no navegador).
  A linha morta sai do banco no próximo envio (410).
- **Todo mundo:** apague o conteúdo de `public.push_config` ou remova os
  passos "Instalar pywebpush" e "Avisar no celular" do `alertas-met.yml`.

## Limites conhecidos

- **iPhone:** só funciona com o site na Tela de Início (iOS 16.4+). Em Safari
  normal o botão mostra o passo a passo em vez de tentar assinar.
- Sem aviso quando o aparelho está sem internet, com o modo de foco ligado ou
  com as notificações do ChuvaJF bloqueadas no sistema.
- A notificação é do ChuvaJF, best-effort: radar e pluviômetro podem errar.
  O canal oficial continua sendo a Defesa Civil (WhatsApp e SMS 40199).
