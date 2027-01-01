# Aviso INMET 56942 — projeto-fonte (modelo editorial Chuva JF)

Vídeo vertical de aviso do INMET no modelo "editorial" do @chuvajf.com.br: mapa em tela
cheia, municípios subindo em relevo, ícones de risco em hexágono, orientação oficial e fecho
com CTA — orientação e fecho sobre o radar do próprio dia, embaçado.
Este projeto gerou o aviso **56942** (tempestade, perigo potencial/amarelo, Juiz de Fora,
01/01/2027 00h00–23h59).

Master de referência: `referencia-envio-56942.mp4` (1080x1920, 60fps, 33,3s) e capa em
`capa-56942.png`. A pasta é autossuficiente: todos os assets estão em `assets/`, nada é
baixado na hora de renderizar.

## Como rodar do zero, em ambiente limpo

Precisa de: `python3` (3.8+), `ffmpeg`, `google-chrome` (ou `chromium`) no PATH e o pacote
`websocket-client` do Python.

```
# 1) dependência do Python (só essa)
pip install websocket-client
# se o binário do Chrome tiver outro nome, ajuste a lista em capture.py (procura google-chrome)

# 2) entrar na pasta do projeto (capture.py se orienta pelo próprio caminho)
cd piso-aviso/56942-tempestade-01jan

# 3) gerar o áudio (narração + cama sonora) -> mix.wav
python3 capture.py --mix

# 4) renderizar em 3 partes (60fps; o total é round(duração x 60) frames)
python3 capture.py --part 0 600          # capture-0.ivf     (0–10 s)
python3 capture.py --part 600 1200       # capture-600.ivf   (10–20 s)
python3 capture.py --part 1200 1998      # capture-1200.ivf  (20–33,3 s)

# 5) juntar com o áudio
ffmpeg -y -f concat -safe 0 -i list.txt -i mix.wav \
  -c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p -r 60 \
  -c:a aac -b:a 160k -movflags +faststart aviso.mp4

# 6) conferir (duração, resolução, fps)
ffprobe -v error -show_entries format=duration:stream=width,height,r_frame_rate \
  -of compact aviso.mp4
```

`list.txt` lista os três `.ivf` na ordem e precisa bater com a duração em `S.duration`:
se a duração mudar, o último `--part` vira `round(duração x 60)`.

Para publicar no Instagram/TikTok, uma segunda codificação menor (ex.: `-crf 26`, ~11 MB) é o
suficiente; o `-crf 17` é o master de arquivo.

Frames de prévia sem renderizar o vídeo inteiro (gravam `previa-<t>.jpg` na própria pasta):

```
python3 capture.py 12.4 19.6 31.5
```

Conferir sempre no arquivo final, não só no canvas:

```
ffmpeg -ss 12.4 -i aviso.mp4 -frames:v 1 -q:v 3 frame.jpg
```

## Onde trocar os dados de cada aviso

Tudo em `motion.js`:

- `const S = {...}` — tempos de cada bloco (`impacts`, `tip`, `hook`, `comment`, `like`,
  `link`, `duration`). Medir no WAV novo (ver abaixo).
- `names`, `ids`, `pops`, `locations`, `cityOnsets` — municípios citados na narração, código
  IBGE, população, coordenadas e o instante em que cada um sobe.
- `pill('INMET  /  AVISO AMARELO', ...)`, `word('AVISO INMET 56942', ...)`, `riskIcon(...)`,
  `orient(...)`, `outro(...)` — textos do aviso, riscos, orientação e fecho.
- Rodapé do mapa: `RADAR OBSERVADO · <data> · <janela>` + número do aviso + créditos.

Assets:

- `assets/voice.wav` — narração (Achird), 24 kHz mono.
- `assets/orient-tower.jpg`, `assets/orient-street.jpg`, `assets/outro-storm.jpg` — imagens
  geradas por IA que eram o fundo da orientação e do fecho até 31/12. **Não são mais usadas:**
  desde o fecho aprovado em 31/12, 23h01, o fundo da orientação e do fecho é o radar do próprio
  dia embaçado (`radarEnd(t)`). Os arquivos ficam só como histórico.
- `assets/radar.json` — rótulos do radar (data/hora da janela observada).
- `assets/wide-radar0..4.png` — frames do radar (RainViewer).
- `assets/terrain-full.jpg` — satélite (NASA GIBS / Landsat WELD).
- `assets/<código IBGE>.json` — malhas municipais (IBGE).

## Sincronizar as cenas pelo áudio

```
ffmpeg -i assets/voice.wav -af "silencedetect=noise=-30dB:d=0.18" -f null - 2>&1 | grep silence
```

Cada silência relevante é fim de frase. Com o texto da narração em mãos, dá para casar
frase → bloco e atualizar `S` e os cues. Depois refazer `--mix` e os três `--part`.

## Regras fixas deste modelo (não negociáveis)

1. Mapa em tela cheia em todas as cenas, sem faixa escura em cima, embaixo ou nas laterais.
2. Cada município citado sobe em relevo com contorno brilhante **no momento em que é falado**,
   com nome + população real (IBGE) e fonte.
3. Ícones desenhados no canvas em hexágono (`hexBase` / `glyph` / `pylonGlyph` / `boardGlyph`).
   Este é o padrão aprovado em 31/12 para os próximos avisos — não recortar ícone de vídeo antigo.
4. **Orientação sempre nova:** não repetir fundo, texto nem animação de avisos anteriores; a
   instrução vem do texto oficial do aviso do INMET. O fundo é o radar do próprio dia embaçado
   (`radarEnd(t)`: frame do mapa em t=9 s sem os textos, desfoque, zoom lento, bloom dos frames
   de radar por cima, vinheta), com movimento contínuo e entrada com easing. Nunca card chapado,
   ícone parado em fundo liso ou slide de texto sobre gradiente.
5. **Fecho sempre novo e sempre com os três itens:** gancho para comentar, chamada de like e
   link na bio — falados e escritos na tela, legíveis, sobre o radar embaçado, com um flash
   suave marcando as viradas.
   O bloco dos três itens (`closeBlock(t)`, aprovado em 31/12, 23h07: "Pode manter assim esse
   piso") é tipografia centralizada direto sobre o radar, sem cartão, sem medalhão de ícone e
   sem botão cheio: "Comenta de qual bairro você é" a 32 px, "Deixa o like pra mais gente" /
   "da região receber o aviso" logo abaixo, um fio fino amarelo que se abre do centro e
   "RADAR ATUALIZADO NO LINK DA BIO" em caixa alta amarela, com espaçamento entre letras e halo
   leve. Cada linha entra subindo 14 px com fade (0,52 s), na ordem comentário, like, link, e um
   escurecimento radial bem suave atrás da tipografia segura a leitura sem virar caixa.
   Reprovado antes disso: cartão de vidro com medalhões e pill cheio ("Ficou mt ruim", "N gostei",
   31/12, 23h04). Os três itens e as palavras não mudam.
   Etiquetas de município: fundo transparente, mesmo estilo da etiqueta de Juiz de Fora
   (nome 18 px + "X habitantes" 11 px, com sombra e o ponto marcador) — nada de caixa escura.
6. Créditos das fontes realmente usadas no rodapé; radar com a janela observada.
7. 1080x1920, 60fps. Instagram 9:16 tela cheia (reel fora da grade); TikTok sem música famosa
   (a trilha é gerada no próprio `mixFixed`).
8. Nada de legenda palavra a palavra e nada de mascote.

## Notas

- A pasta é autossuficiente: dá para copiar para qualquer lugar e rodar de novo.
  Não edite `assets/voice.wav` à mão: ele é a narração definitiva do aviso 56942.
- `capture.py` abre o Chrome headless com `--remote-debugging-port=0`, serve a pasta por HTTP
  e captura via `VideoEncoder` (VP8) em ritmo fixo de 1/60 s.
- `mixFixed()` monta o áudio: narração em 0,90 + cama de tensão sintetizada + chuva + whooshes
  e ticks nos cues. Sem samples externos.
- O fundo da orientação e do fecho é o radar real do dia (RainViewer) embaçado, então não há
  imagem ilustrativa no vídeo: não usar a frase "imagens ilustrativas" (ele vetou).
