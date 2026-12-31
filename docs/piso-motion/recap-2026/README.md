# ChuvaJF — retrospectiva 2026 (fonte do vídeo no piso Motion)

Projeto que gerou o recap "2026 em números" (30/12/2026, 1080x1920, 60 fps, ~61 s).
É o recap mais recente no piso Motion do ChuvaJF. Não tem segredo nem credencial aqui.

## Arquivos
- `index.html` — o vídeo inteiro em HTML/CSS/JS/canvas. A função global `renderAt(t)` desenha o frame do segundo `t`; `window.TOTAL` (duração) e `window.FPS` ficam expostos no fim do arquivo.
- `cover.html` — a capa (frame estático 9:16), desenhada separada.
- `render.py` — captura os frames do `index.html` por Chrome headless via DevTools (CDP) e monta o MP4 com ffmpeg.
- `render_cover.py` — mesma coisa para a capa (`cover.html` → PNG/JPG).
- `build_audio.py` — monta a trilha: junta a narração (6 WAVs em `speech-*.wav`, com os tempos de entrada no topo do arquivo) com SFX sintetizados e exporta `audio.wav`.
- `fonts/Archivo.ttf` — a fonte usada no desenho.
- `capa-retro-2026.jpg` — a capa final que foi publicada.
- `speech-20261230-*.wav` — a narração, já gerada (voz TTS).

## Como renderizar
Pré-requisitos: Python 3 com `websocket-client`, `google-chrome` (ou Chromium) e `ffmpeg`.

1. Copie a pasta para `/tmp/retro` (os scripts têm esse caminho fixo; se usar outro, troque as duas ocorrências no topo de `render.py` e a linha do `wave.open` em `build_audio.py`).
2. Áudio: `cd /tmp/retro && python3 build_audio.py` → gera `audio.wav`.
3. Conferir frames: `python3 render.py test 0.5 9 21 34` → PNGs de teste.
4. Render completo: `python3 render.py render /tmp/retro/retro-2026.mp4 /tmp/retro/audio.wav`.
   Para renderizar em partes (mais rápido de retomar): `python3 render.py chunk /tmp/retro/part1.mp4 0 1200`, depois concatene com ffmpeg.
5. Capa: `python3 render_cover.py` → imagem da capa.

## Observações
- `render.py` abre o Chrome com `--user-data-dir=/tmp/retro/chrome-profile`; essa pasta é só cache do navegador e não vai no zip.
- O render é 1 frame por chamada de CDP, então roda a ~10-20 fps de render por segundo de vídeo em máquina de 1 núcleo; o arquivo final tem 60 fps.
- Textos, tempos de cena e a ordem dos blocos ficam todos no `index.html` (constante `SEG`).
