# Sinais de aproximação e placar de chuva

O coletor de sinais escreve em `alertas-v1.json` na branch `dados-alertas`. Não exige credencial nova, banco de dados, serviço pago, nem mudança no site. A publicação de um sinal nesse arquivo **não** confirma que o receptor enviou uma mensagem ou post.

## Sinais

- **Cemaden:** cruzamos os IDs das leituras da [tabela pública de MG](https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=MG) com as coordenadas das 24 estações de Juiz de Fora do [mapa do Cemaden](https://mapainterativo.cemaden.gov.br/), fonte `https://resources.cemaden.gov.br/dados/311_24.json`. Só entram pluviômetros ativos de Juiz de Fora (IBGE 3136702). Para emitir um sinal, uma estação a 3–25 km do centro, até 60° para cada lado da direção estimada de chegada, deve registrar pelo menos 0,4 mm na última leitura, feita nos últimos 25 min. É preciso ter pelo menos uma leitura contemporânea e seca a até 3 km do centro e nenhuma leitura central recente de chuva ≥ 0,2 mm. Isso é chuva **medida no bairro**, não chuva confirmada no centro. Os bairros são selecionados a cada rodada, não só no oeste. A direção do eco recente do RainViewer tem prioridade quando disponível; depois o movimento da célula elétrica do INPE e, na falta dos dois, o vento estimado a 10 m do [Open-Meteo](https://open-meteo.com/), se ≥ 5 km/h. Vento é só uma pista, não é previsão da trajetória do temporal.
- **INPE/CPTEC:** o [feed de células elétricas](https://granizo1.cptec.inpe.br/nowcasting/RAIOS) fornece polígonos a cada 5 min. O gatilho exige dois quadros consecutivos e recentes, com um par de células vizinhas cada uma com ao menos duas descargas. A célula mais nova deve estar a 5–40 km do centro e ficar pelo menos 1,25 km mais próxima; projetar seu movimento observado deve passar a até 7 km do centro. Célula parada, afastando ou cruzando de lado não abre aviso. A aproximação de raios não prova chuva no solo. Esse sinal funciona sem pluviômetro, mas não chama de aproximação uma chuva que um pluviômetro já confirmou no centro.

Os dois saem como `tipo: chuva_aproximando`, `cobertura: juiz_de_fora`, com os campos básicos de [sinais meteorológicos](ALERTAS-MET.md). Para `origem: Cemaden`, ler a saúde da fonte em `fontes.cemaden` e usar `bairro`, `mm_medido`, `observado_em`, `direcao_origem`, `fonte_direcao`. Para `origem: INPE/CPTEC`, usar `fontes.inpe_raios`, `descargas`, `observado_em`, `distancia_km`, `direcao_origem` e `direcao_movimento`. O receptor não deve apresentar esses sinais como alerta oficial ou repetir as publicações pelo mesmo ID. Não inventar ETA ou intensidade de chuva para esses dois tipos de evidência. Um ponto fora da cobertura, leitura inválida ou falta de dados nunca prova que está seco.

## Mesmo episódio entre sensores

O primeiro gatilho fica no agregado com ID próprio e metadados imutáveis. Gatilhos dos outros sensores dentro do mesmo episódio não abrem outro ID; registram evidência e origem em `controle_aproximacao.episodio`. Só pode abrir outro episódio quando a nova evidência for mais de 45 minutos posterior à última evidência do episódio anterior. Eventos têm validade própria e vencem mesmo que o serviço deixe de responder. O histórico de eventos vencidos fica até 7 dias após a validade.

Um produtor separado que grave candidatos de RainViewer deve chamar `chuva_sentinelas.publicar_aproximacao(estado, evento, agora)` antes de salvar o agregado. A função também guarda a direção do radar para a escolha dos bairros, mesmo se já houver um ID de outra fonte. Todos os escritores de `dados-alertas` precisam serializar a leitura, a atualização e o push ou reprocessar o estado mais novo em caso de conflito. Nunca sobrescrever o agregado com `push --force`.

## Placar

`placar_chuva.por_evento` guarda, pelo ID do agregado, a origem, hora de emissão, fim da janela de 60 minutos e resultado. O placar não mede entrega e não mistura previsão Open-Meteo nem avisos oficiais do INMET com o novo sinal de aproximação.

- `chuva_medida`: um pluviômetro de JF registrou ≥ 0,2 mm depois do aviso e dentro dos 60 min. Ignora o próprio gatilho e leituras que podem misturar chuva de antes da emissão. Guarda estação, horário, mm e se foi na região central.
- `sem_chuva_medida`: só com leituras explícitas de zero cobrindo a janela em pelo menos seis estações, incluindo uma central e três setores fora do centro, sem intervalo maior que 10 min por estação. Não equivale a dizer que não choveu em nenhum ponto da cidade.
- `inconclusivo`: faltaram leituras para confirmar chuva ou ausência de medição. A avaliação espera até 45 min após a janela para tolerar atrasos da fonte. Esses casos ficam separados dos erros aparentes do sinal.

São 90 dias de histórico no JSON, com totais por resultado. Os limiares são iniciais e conservadores; o placar serve para recalibrá-los, não é uma promessa de antecedência ou precisão.
