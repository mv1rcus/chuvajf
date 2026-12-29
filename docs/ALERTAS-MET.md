# Sinais meteorológicos do ChuvaJF

A Action roda no branch principal a cada 5 minutos. Também aceita disparo manual no branch principal. O GitHub pode atrasar execuções agendadas. Não exige serviço pago, segredos novos, e-mail ou WhatsApp. O site, o robô da Defesa Civil e a varredura não mudam. Além do arquivo de dados, o workflow também envia o aviso no celular de quem ativou o Web Push no site ([PUSH.md](PUSH.md)).

## Fontes

- **Chuva prevista em Juiz de Fora:** mesmo sinal e limiar de 0,2 mm para a próxima hora do portão de chuva. A estimativa Open-Meteo não é chuva medida nem aviso oficial. O resultado geral do portão (que inclui Cemaden e chuva modelada passada) não gera aviso. O RainViewer mostra radar no site, mas não é a fonte da previsão.
- **INMET:** o [índice oficial](https://apiprevmet3.inmet.gov.br/avisos/ativos) aponta para os registros em [RSS/CAP](https://apiprevmet3.inmet.gov.br/avisos/rss). A confirmação usa o último CAP público, seu período de validade e os códigos IBGE de municípios oficialmente listados. Separa Juiz de Fora (3136702), a [Região Geográfica Imediata de Juiz de Fora](https://servicodados.ibge.gov.br/api/v1/localidades/regioes-imediatas/310027/municipios) e o resto de Minas (só laranja/vermelho). Um aviso que atinge alguns municípios de MG nunca deve ser descrito como alerta para todo o estado. `quantidade_municipios_mg` é a quantidade no CAP, não a cobertura total do estado.

## Contrato para quem consome

Ler `alertas-v1.json` na branch `dados-alertas` a cada 10 minutos. A branch só nasce após a primeira coleta bem-sucedida do workflow. O arquivo tem `versao: 1`, `fontes` (`chuva` e `inmet`, com `estado` e `verificado_em` UTC), `eventos` e `controle_chuva` (estado interno). Tratar arquivo ausente, versão desconhecida ou leitura inválida como indisponível, nunca como ausência de risco. O GitHub guarda a última publicação se o job falhar.

Para agir, usar somente entradas `ativo: true` com `expira_em` posterior ao horário atual e fonte verificada há no máximo 40 minutos. `estado: indisponivel` suspende só a fonte afetada. `parcial` no INMET significa que houve CAPs não confirmados; os eventos ativos presentes foram confirmados e podem ser usados. `inicio_em` no futuro quer dizer **aviso oficial já publicado, ainda não em vigor**. Levar validade e link oficial para qualquer comunicação. Não interpretar ausência de entrada como boletim de "tempo seguro".

Cada evento tem `id`, `tipo`, `origem`, `cobertura`, `titulo`, `detectado_em`, `inicio_em`, `expira_em`, `fonte_url` e `ativo`. Campos para decisão:

| `tipo` | Campos | Identidade |
| --- | --- | --- |
| `chuva_prevista` | `mm_proxima_hora`, `cobertura: juiz_de_fora` | `chuva-jf:<hora da primeira detecção>`. Só abre outro episódio após leituras válidas abaixo do limiar separadas por pelo menos 30 minutos. Dado indisponível nunca encerra o episódio. |
| `inmet` | `nivel`, `severidade_cap`, `publicado_em`, `cap_url`, `codigo_cap`, `municipios_regiao`, `quantidade_municipios_mg` | `inmet:<identificador CAP sem número da revisão>`. Revisões mantêm o mesmo ID; o registro mostra a versão vigente. Avisos retirados ou expirados ficam inativos por até 7 dias além da validade. |

O leitor deve persistir os IDs processados e marcar um ID só após a ação concluída. O arquivo é uma visão de dados, não um comprovante de envio. Na migração do leitor, manter a deduplicação dos sinais de chuva que ele já processou. Desativar apenas a leitura antiga da `ChuvaJF-previsao-v1` após validar a nova; manter o canal da Defesa Civil independente. Para avisos do INMET, priorizar `juiz_de_fora`, depois `regiao_imediata`; `mg_fora_da_regiao` é candidato a avaliação editorial, não ordem para publicar.

### Prévia ilustrativa (não é um aviso real)

- `chuva_prevista` · Juiz de Fora · 0,58 mm estimados para a próxima hora (Open-Meteo).
- `inmet` · Juiz de Fora · `laranja` · Tempestade · início/fim no fuso informado pelo CAP e link do aviso oficial.

Nenhum desses registros envia mensagem ou publica vídeo sozinho. A exceção é o aviso no celular do ChuvaJF (Web Push), que o mesmo workflow manda para quem ativou o botão no site — ver [Aviso de chuva no celular](PUSH.md).

## Sinais de aproximação e calibração

Os eventos adicionais de aproximação, as fontes Cemaden e INPE/CPTEC, a deduplicação entre sensores e o placar por pluviômetro estão em [Sinais de aproximação e placar de chuva](CHUVA-SENTINELAS.md).
